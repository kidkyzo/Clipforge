import json
import math
import subprocess
from pathlib import Path
from typing import Any

from app.services.transcriber import build_viral_ass

OUT_W = 1080
OUT_H = 1920

ASPECT_DIMENSIONS: dict[str, tuple[int, int]] = {
    "9:16": (1080, 1920),
    "16:9": (1920, 1080),
    "1:1": (1080, 1080),
    "4:5": (1080, 1350),
}


def _resolve_output_dims(reframe: dict[str, Any]) -> tuple[int, int]:
    ratio = str(reframe.get("aspect_ratio") or "9:16")
    return ASPECT_DIMENSIONS.get(ratio, (OUT_W, OUT_H))


def _build_piecewise_kf_expr(points: list[tuple[float, float, str]], t_var: str = "it") -> str:
    """Build a nested FFmpeg if() expression interpolating (time, value, easing) keyframes."""
    if not points:
        return "1.0"
    if len(points) == 1:
        return f"{points[0][1]:.4f}"

    # Build from last segment backwards: after last keyframe, hold last value
    expr = f"{points[-1][1]:.4f}"
    for i in range(len(points) - 2, -1, -1):
        t0, v0, _ = points[i]
        t1, v1, ease = points[i + 1]
        dt = max(0.01, t1 - t0)
        if abs(v1 - v0) < 0.0005:
            seg_expr = f"{v0:.4f}"
        else:
            # Normalized progress u in [0, 1]
            u = f"min(1\\,max(0\\,({t_var}-{t0:.3f})/{dt:.3f}))"
            if ease == "ease_in_out":
                # Smoothstep: u*u*(3 - 2*u)
                seg_expr = f"({v0:.4f}+({v1 - v0:.4f})*({u})*({u})*(3-2*({u})))"
            else:
                seg_expr = f"({v0:.4f}+({v1 - v0:.4f})*({u}))"
        expr = f"if(lt({t_var}\\,{t1:.3f})\\,{seg_expr}\\,{expr})"

    # Before first keyframe, hold first value
    t_first, v_first, _ = points[0]
    if t_first > 0.005:
        expr = f"if(lt({t_var}\\,{t_first:.3f})\\,{v_first:.4f}\\,{expr})"
    return expr

COLOR_PRESET_OFFSETS: dict[str, dict[str, float]] = {
    "none": {"b": 0.0, "c": 1.0, "s": 1.0},
    "vivid": {"b": 0.03, "c": 1.14, "s": 1.38},
    "cinematic": {"b": -0.02, "c": 1.18, "s": 0.88},
    "warm": {"b": 0.02, "c": 1.06, "s": 1.18},
    "bw": {"b": 0.0, "c": 1.22, "s": 0.0},
}

ENHANCE_PRESET_FILTERS: dict[str, str] = {
    "none": "",
    "viral_punch": "eq=brightness=0.02:contrast=1.12:saturation=1.22,unsharp=5:5:0.45:5:5:0.0",
    "gaming_hdr": "eq=brightness=0.02:contrast=1.16:saturation=1.32,unsharp=5:5:0.60:5:5:0.0",
    "aesthetic_warm": "eq=brightness=0.02:contrast=1.06:saturation=1.12,colorbalance=rs=0.05:gs=0.02:bs=-0.05",
    "dark_moody": "eq=brightness=-0.04:contrast=1.22:saturation=0.92,colorbalance=rs=-0.02:gs=0.00:bs=0.05",
}


def _build_frame_border_ops(frame_border: str, mode: str) -> list[str]:
    if not frame_border or frame_border == "none":
        return []
    if frame_border == "neon_lime":
        return [
            "drawbox=x=0:y=0:w=iw:h=ih:color=0xB8FF00@0.90:t=12",
            "drawbox=x=12:y=12:w=iw-24:h=ih-24:color=0xB8FF00@0.32:t=8",
        ]
    if frame_border == "neon_cyan":
        return [
            "drawbox=x=0:y=0:w=iw:h=ih:color=0x00E5FF@0.90:t=12",
            "drawbox=x=12:y=12:w=iw-24:h=ih-24:color=0x00E5FF@0.32:t=8",
        ]
    if frame_border == "gold_glow":
        return [
            "drawbox=x=0:y=0:w=iw:h=ih:color=0xFFD54F@0.90:t=12",
            "drawbox=x=12:y=12:w=iw-24:h=ih-24:color=0xFFD54F@0.32:t=8",
        ]
    if frame_border == "white_clean":
        return ["drawbox=x=0:y=0:w=iw:h=ih:color=white@0.92:t=14"]
    if frame_border == "polaroid" and mode != "talking_head":
        return [
            "drawbox=x=0:y=0:w=iw:h=ih:color=0xFAF8F5@0.96:t=24",
            "drawbox=x=0:y=ih-96:w=iw:h=96:color=0xFAF8F5@0.96:t=fill",
        ]
    return []


def _escape_ffmpeg_filter_path(p: Path) -> str:
    """Escape Windows path for FFmpeg libass filter: C\\:/foo/bar.ass"""
    s = p.resolve().as_posix()
    s = s.replace(":", "\\:").replace("'", "\\'")
    return s


def _clamp_box(box: dict[str, float], src_w: int, src_h: int) -> tuple[int, int, int, int]:
    x = max(0, min(src_w - 16, int(round(box.get("x", 0.0) * src_w))))
    y = max(0, min(src_h - 16, int(round(box.get("y", 0.0) * src_h))))
    w = max(16, min(src_w - x, int(round(box.get("w", 0.5) * src_w))))
    h = max(16, min(src_h - y, int(round(box.get("h", 0.5) * src_h))))
    w = w - (w % 2)
    h = h - (h % 2)
    return max(16, w), max(16, h), x, y


def _build_reframe_for_input(
    input_idx: int,
    reframe: dict[str, Any],
    src_w: int,
    src_h: int,
    out_label: str,
    out_w: int = OUT_W,
    out_h: int = OUT_H,
    zoom: float = 1.0,
    speed: float = 1.0,
    pan_x: float = 0.0,
    pan_y: float = 0.0,
    opacity: float = 1.0,
    keyframes: list[dict[str, Any]] | None = None,
) -> str:
    """Build multi-aspect reframe + optional static or keyframe-animated zoom/pan/opacity + speed filter chain."""
    mode = reframe.get("mode", "split_screen")
    pfx = f"s{input_idx}"
    px = max(-2.0, min(2.0, float(pan_x or 0.0)))
    py = max(-2.0, min(2.0, float(pan_y or 0.0)))

    sorted_kfs = sorted(
        [k for k in (keyframes or []) if isinstance(k, dict)],
        key=lambda k: float(k.get("time", 0.0)),
    )
    has_anim_kfs = len(sorted_kfs) >= 2
    if len(sorted_kfs) == 1:
        zoom = max(0.5, min(2.5, float(sorted_kfs[0].get("zoom", zoom))))
        px = max(-2.0, min(2.0, float(sorted_kfs[0].get("pan_x", px))))
        py = max(-2.0, min(2.0, float(sorted_kfs[0].get("pan_y", py))))
        opacity = float(sorted_kfs[0].get("opacity", opacity))

    use_uncropped_center = mode not in ("split_screen", "podcast_split", "talking_head", "blur_fit")
    safe_src_w = max(2, int(src_w or 1920))
    safe_src_h = max(2, int(src_h or 1080))
    safe_src_w -= safe_src_w % 2
    safe_src_h -= safe_src_h % 2

    if mode in ("split_screen", "podcast_split"):
        default_ratio = 0.50 if mode == "podcast_split" else 0.36
        split_ratio = float(reframe.get("split_ratio", default_ratio))
        top_h = int(round(out_h * split_ratio))
        top_h = top_h - (top_h % 2)
        bot_h = out_h - top_h

        fc_w, fc_h, fc_x, fc_y = _clamp_box(reframe.get("facecam_box") or {}, src_w, src_h)
        gp_w, gp_h, gp_x, gp_y = _clamp_box(reframe.get("gameplay_box") or {}, src_w, src_h)

        divider_op = ""
        if reframe.get("split_divider", True):
            fb = str(reframe.get("frame_border") or "none")
            div_color = {
                "neon_lime": "0xB8FF00@0.85",
                "neon_cyan": "0x00E5FF@0.85",
                "gold_glow": "0xFFD54F@0.85",
            }.get(fb, "white@0.55")
            divider_op = f",drawbox=x=0:y={max(0, top_h - 3)}:w={out_w}:h=6:color={div_color}:t=fill"

        base_chain = (
            f"[{input_idx}:v]split=2[{pfx}_ti][{pfx}_bi];"
            f"[{pfx}_ti]crop={fc_w}:{fc_h}:{fc_x}:{fc_y},"
            f"scale={out_w}:{top_h}:force_original_aspect_ratio=increase,"
            f"crop={out_w}:{top_h}[{pfx}_t];"
            f"[{pfx}_bi]crop={gp_w}:{gp_h}:{gp_x}:{gp_y},"
            f"scale={out_w}:{bot_h}:force_original_aspect_ratio=increase,"
            f"crop={out_w}:{bot_h}[{pfx}_b];"
            f"[{pfx}_t][{pfx}_b]vstack=inputs=2{divider_op}[{pfx}_raw]"
        )
    elif mode == "talking_head":
        # Framed talking-head card over a darkened blurred background (supports Polaroid or Neon/Clean card)
        fb = str(reframe.get("frame_border") or "none")
        card_w = int(round(out_w * 0.86))
        card_h = int(round(out_h * 0.56))
        card_w -= card_w % 2
        card_h -= card_h % 2
        if fb == "polaroid":
            pad_lr = 26
            pad_top = 26
            pad_bot = 92
            pad_color = "0xFAF8F5"
        elif fb == "neon_lime":
            pad_lr = 12
            pad_top = 12
            pad_bot = 12
            pad_color = "0xB8FF00"
        elif fb == "neon_cyan":
            pad_lr = 12
            pad_top = 12
            pad_bot = 12
            pad_color = "0x00E5FF"
        elif fb == "gold_glow":
            pad_lr = 12
            pad_top = 12
            pad_bot = 12
            pad_color = "0xFFD54F"
        else:
            pad_lr = 10
            pad_top = 10
            pad_bot = 10
            pad_color = "white"
        framed_w = card_w + pad_lr * 2
        framed_h = card_h + pad_top + pad_bot
        base_chain = (
            f"[{input_idx}:v]split=2[{pfx}_bgi][{pfx}_fgi];"
            f"[{pfx}_bgi]scale={out_w}:{out_h}:force_original_aspect_ratio=increase,"
            f"crop={out_w}:{out_h},boxblur=28:10,eq=brightness=-0.10:saturation=0.82[{pfx}_bg];"
            f"[{pfx}_fgi]scale={card_w}:{card_h}:force_original_aspect_ratio=increase,"
            f"crop={card_w}:{card_h},"
            f"pad={framed_w}:{framed_h}:{pad_lr}:{pad_top}:color={pad_color}[{pfx}_fg];"
            f"[{pfx}_bg][{pfx}_fg]overlay=(W-w)/2:(H-h)/2[{pfx}_raw]"
        )
    elif mode == "blur_fit":
        base_chain = (
            f"[{input_idx}:v]split=2[{pfx}_bgi][{pfx}_fgi];"
            f"[{pfx}_bgi]scale={out_w}:{out_h}:force_original_aspect_ratio=increase,"
            f"crop={out_w}:{out_h},boxblur=25:8[{pfx}_bg];"
            f"[{pfx}_fgi]scale={out_w}:{out_h}:force_original_aspect_ratio=decrease[{pfx}_fg];"
            f"[{pfx}_bg][{pfx}_fg]overlay=(W-w)/2:(H-h)/2[{pfx}_raw]"
        )
    else:
        # Center cover fit: preserve the FULL uncropped source frame so panning X/Y reveals
        # left/right/top/bottom subjects (e.g. speakers in a 16:9 podcast on a 9:16 canvas).
        base_chain = ""

    post_ops: list[str] = []
    spd = max(0.5, min(2.0, float(speed or 1.0)))
    if abs(spd - 1.0) > 0.01:
        post_ops.append(f"setpts=(PTS-STARTPTS)/{spd:.4f}")
    else:
        post_ops.append("setpts=PTS-STARTPTS")
    post_ops.append("fps=30,setsar=1")

    if has_anim_kfs:
        z_pts = [
            (
                max(0.0, float(k.get("time", 0.0))),
                max(0.5, min(2.5, float(k.get("zoom", 1.0)))),
                str(k.get("easing") or "ease_in_out"),
            )
            for k in sorted_kfs
        ]
        px_pts = [
            (
                max(0.0, float(k.get("time", 0.0))),
                max(-2.0, min(2.0, float(k.get("pan_x", 0.0)))),
                str(k.get("easing") or "ease_in_out"),
            )
            for k in sorted_kfs
        ]
        py_pts = [
            (
                max(0.0, float(k.get("time", 0.0))),
                max(-2.0, min(2.0, float(k.get("pan_y", 0.0)))),
                str(k.get("easing") or "ease_in_out"),
            )
            for k in sorted_kfs
        ]
        z_expr = _build_piecewise_kf_expr(z_pts, t_var="it")
        px_expr = _build_piecewise_kf_expr(px_pts, t_var="it")
        py_expr = _build_piecewise_kf_expr(py_pts, t_var="it")

        if use_uncropped_center:
            cover_scale = max(out_w / safe_src_w, out_h / safe_src_h)
            unit_w = out_w / cover_scale
            unit_h = out_h / cover_scale
            need_hw = max(
                safe_src_w / 2.0,
                max((abs(pv) + 0.5) * (unit_w / zv) for (_, zv, _), (_, pv, _) in zip(z_pts, px_pts)),
            )
            need_hh = max(
                safe_src_h / 2.0,
                max((abs(pv) + 0.5) * (unit_h / zv) for (_, zv, _), (_, pv, _) in zip(z_pts, py_pts)),
            )
            pad_mult = max(2.0 * need_hw / unit_w, 2.0 * need_hh / unit_h) + 0.15
            pad_w = max(safe_src_w, int(math.ceil(pad_mult * unit_w)))
            pad_w += pad_w % 2
            pad_h = int(round(pad_w * out_h / out_w))
            pad_h += pad_h % 2
            if pad_h < safe_src_h:
                pad_h = safe_src_h + (safe_src_h % 2)
                pad_w = int(round(pad_h * out_w / out_h))
                pad_w += pad_w % 2
            ox = (pad_w - safe_src_w) // 2
            oy = (pad_h - safe_src_h) // 2
            pad_scale = pad_w / unit_w
            post_ops.append(f"scale={safe_src_w}:{safe_src_h},pad={pad_w}:{pad_h}:{ox}:{oy}:color=black")
            zp_z = f"{pad_scale:.5f}*({z_expr})"
        else:
            # Pad 3x black border around pre-framed output for non-center layouts
            post_ops.append("pad=iw*3:ih*3:iw:ih:color=black")
            zp_z = f"3*({z_expr})"

        x_expr = f"max(0\\,min(iw-iw/zoom\\,iw/2-(iw/zoom)/2-({px_expr})*(iw/zoom)))"
        y_expr = f"max(0\\,min(ih-ih/zoom\\,ih/2-(ih/zoom)/2-({py_expr})*(ih/zoom)))"
        post_ops.append(
            f"zoompan=z='{zp_z}':x='{x_expr}':y='{y_expr}':d=1:s={out_w}x{out_h}:fps=30"
        )
        # Animated opacity via RGB brightness multiplier against black background
        op_pts = [
            (
                max(0.0, float(k.get("time", 0.0))),
                max(0.0, min(1.0, float(k.get("opacity", 1.0)))),
                str(k.get("easing") or "ease_in_out"),
            )
            for k in sorted_kfs
        ]
        if any(v < 0.99 for _, v, _ in op_pts):
            op_expr = _build_piecewise_kf_expr(op_pts, t_var="T")
            post_ops.append(f"format=rgb24,geq=r='r(X,Y)*({op_expr})':g='g(X,Y)*({op_expr})':b='b(X,Y)*({op_expr})',format=yuv420p")
    else:
        z = max(0.5, min(2.5, float(zoom or 1.0)))
        px_clamped = px
        py_clamped = py
        if use_uncropped_center:
            cover_scale = max(out_w / safe_src_w, out_h / safe_src_h)
            zw = max(2, int(round(safe_src_w * cover_scale * z)))
            zh = max(2, int(round(safe_src_h * cover_scale * z)))
            zw -= zw % 2
            zh -= zh % 2
            raw_cx = int(round(zw / 2.0 - out_w / 2.0 - px_clamped * out_w))
            raw_cy = int(round(zh / 2.0 - out_h / 2.0 - py_clamped * out_h))
            if 0 <= raw_cx <= zw - out_w and 0 <= raw_cy <= zh - out_h:
                post_ops.append(f"scale={zw}:{zh},crop={out_w}:{out_h}:{raw_cx}:{raw_cy}")
            else:
                pad_left = max(0, -raw_cx)
                pad_right = max(0, raw_cx + out_w - zw)
                pad_top = max(0, -raw_cy)
                pad_bot = max(0, raw_cy + out_h - zh)
                pad_w = zw + pad_left + pad_right
                pad_h = zh + pad_top + pad_bot
                pad_w += pad_w % 2
                pad_h += pad_h % 2
                cx = raw_cx + pad_left
                cy = raw_cy + pad_top
                post_ops.append(
                    f"scale={zw}:{zh},pad={pad_w}:{pad_h}:{pad_left}:{pad_top}:color=black,crop={out_w}:{out_h}:{cx}:{cy}"
                )
        elif abs(z - 1.0) > 0.01 or abs(px_clamped) > 0.005 or abs(py_clamped) > 0.005:
            zw = max(2, int(round(out_w * z)))
            zh = max(2, int(round(out_h * z)))
            zw -= zw % 2
            zh -= zh % 2
            raw_cx = int(round(zw / 2.0 - out_w / 2.0 - px_clamped * out_w))
            raw_cy = int(round(zh / 2.0 - out_h / 2.0 - py_clamped * out_h))
            pad_left = max(0, -raw_cx)
            pad_right = max(0, raw_cx + out_w - zw)
            pad_top = max(0, -raw_cy)
            pad_bot = max(0, raw_cy + out_h - zh)
            pad_w = zw + pad_left + pad_right
            pad_h = zh + pad_top + pad_bot
            pad_w += pad_w % 2
            pad_h += pad_h % 2
            cx = raw_cx + pad_left
            cy = raw_cy + pad_top
            post_ops.append(
                f"scale={zw}:{zh},pad={pad_w}:{pad_h}:{pad_left}:{pad_top}:color=black,crop={out_w}:{out_h}:{cx}:{cy}"
            )
        op = max(0.0, min(1.0, float(opacity if opacity is not None else 1.0)))
        if op < 0.99:
            post_ops.append(f"colorchannelmixer=rr={op:.2f}:gg={op:.2f}:bb={op:.2f}")

    if base_chain:
        return f"{base_chain};[{pfx}_raw]{','.join(post_ops)}[{out_label}]"
    return f"[{input_idx}:v]{','.join(post_ops)}[{out_label}]"


def _build_color_filter(color_cfg: dict[str, Any] | None) -> str:
    if not color_cfg:
        return ""
    preset = str(color_cfg.get("preset", "none") or "none")
    base = COLOR_PRESET_OFFSETS.get(preset, COLOR_PRESET_OFFSETS["none"])
    b = max(-0.4, min(0.4, base["b"] + float(color_cfg.get("brightness", 0.0))))
    c = max(0.4, min(2.0, base["c"] * float(color_cfg.get("contrast", 1.0))))
    s = 0.0 if preset == "bw" else max(0.0, min(2.5, base["s"] * float(color_cfg.get("saturation", 1.0))))

    ops: list[str] = []
    if abs(b) > 0.005 or abs(c - 1.0) > 0.01 or abs(s - 1.0) > 0.01:
        ops.append(f"eq=brightness={b:.3f}:contrast={c:.3f}:saturation={s:.3f}")
    if preset == "warm":
        ops.append("colorbalance=rs=0.06:gs=0.02:bs=-0.06")
    elif preset == "cinematic":
        ops.append("colorbalance=rs=-0.02:gs=0.01:bs=0.06:rm=0.03:bm=-0.03")
    return ",".join(ops)


def _append_post_video_overlays(
    vf: str,
    v_label: str,
    total_dur: float,
    color_cfg: dict[str, Any] | None,
    fade_in: float,
    fade_out: float,
    ass_path: Path | None,
    wm_input_idx: int | None,
    wm_config: dict[str, Any] | None,
    out_w: int = OUT_W,
    out_h: int = OUT_H,
    enhance_preset: str = "none",
    frame_border: str = "none",
    layout_mode: str = "split_screen",
    anti_copyright_shield: bool = False,
) -> tuple[str, str]:
    # Raw-to-Edited visual enhance + color grading + anti-copyright micro-shield + frame border + fade in/out
    grade_ops: list[str] = []
    if anti_copyright_shield:
        # Subtle 1.03x micro-zoom + crispness polish to freshen re-clipped frames without hurting quality
        zw = int(round(out_w * 1.03))
        zh = int(round(out_h * 1.03))
        zw -= zw % 2
        zh -= zh % 2
        grade_ops.append(
            f"scale={zw}:{zh},crop={out_w}:{out_h},eq=contrast=1.03:saturation=1.04,unsharp=3:3:0.30:3:3:0.0"
        )
    enh_expr = ENHANCE_PRESET_FILTERS.get(enhance_preset or "none", "")
    if enh_expr:
        grade_ops.append(enh_expr)
    color_expr = _build_color_filter(color_cfg)
    if color_expr:
        grade_ops.append(color_expr)
    grade_ops.extend(_build_frame_border_ops(frame_border, layout_mode))
    if fade_in > 0.05:
        grade_ops.append(f"fade=t=in:st=0:d={min(fade_in, total_dur * 0.45):.2f}")
    if fade_out > 0.05:
        fo = min(fade_out, total_dur * 0.45)
        grade_ops.append(f"fade=t=out:st={max(0.0, total_dur - fo):.2f}:d={fo:.2f}")

    if grade_ops:
        vf += f";[{v_label}]{','.join(grade_ops)}[vgraded]"
        v_label = "vgraded"

    # Transparent PNG Campaign Watermark Overlay
    if wm_input_idx is not None and wm_config:
        wm_scale = max(0.08, min(0.75, float(wm_config.get("scale", 0.28))))
        wm_w = max(48, int(round(out_w * wm_scale)))
        wm_w = wm_w - (wm_w % 2)
        wm_opacity = max(0.15, min(1.0, float(wm_config.get("opacity", 0.9))))
        wm_x = max(0.05, min(0.95, float(wm_config.get("x", 0.5))))
        wm_y = max(0.05, min(0.90, float(wm_config.get("y", 0.13))))
        ox = f"max(16\\,min(W-w-16\\,W*{wm_x:.3f}-w/2))"
        oy = f"max(16\\,min(H-h-16\\,H*{wm_y:.3f}-h/2))"
        vf += (
            f";[{wm_input_idx}:v]scale={wm_w}:-1,format=rgba,"
            f"colorchannelmixer=aa={wm_opacity:.2f}[wm_scaled];"
            f"[{v_label}][wm_scaled]overlay=x='{ox}':y='{oy}'[vwm]"
        )
        v_label = "vwm"

    if ass_path and ass_path.exists():
        escaped = _escape_ffmpeg_filter_path(ass_path)
        vf += f";[{v_label}]ass='{escaped}'[vout]"
        v_label = "vout"
    else:
        vf += f";[{v_label}]format=yuv420p[vout]"
        v_label = "vout"

    return vf, v_label


def _build_audio_mix_after_base(
    base_audio_label: str,
    total_dur: float,
    ext_input_idx: int | None,
    bgm_input_idx: int | None,
    ext_offset: float,
    bgm_offset: float,
    ext_volume: float,
    orig_volume: float,
    bgm_volume: float,
    auto_ducking: bool,
    ducking_level: float,
    fade_in: float,
    fade_out: float,
) -> tuple[list[str], str]:
    parts: list[str] = [
        f"[{base_audio_label}]aformat=sample_rates=48000:channel_layouts=stereo,volume={orig_volume:.2f}[orig_a]"
    ]
    current_label = "orig_a"

    if ext_input_idx is not None:
        delay_ms = max(0, int(round(ext_offset * 1000)))
        ext_prep = (
            f"[{ext_input_idx}:a]aformat=sample_rates=48000:channel_layouts=stereo,"
            f"adelay={delay_ms}|{delay_ms},volume={ext_volume:.2f}"
        )
        if auto_ducking:
            ratio = max(2.0, min(18.0, 1.0 / max(0.08, ducking_level) * 2.2))
            parts.append(f"{ext_prep},asplit=2[ext_sc][ext_mix]")
            parts.append(
                f"[{current_label}][ext_sc]sidechaincompress=threshold=0.02:ratio={ratio:.1f}:attack=15:release=350[ducked]"
            )
            parts.append(
                "[ducked][ext_mix]amix=inputs=2:duration=first:dropout_transition=2:normalize=0[a_vo]"
            )
        else:
            parts.append(f"{ext_prep}[ext_mix]")
            parts.append(
                f"[{current_label}][ext_mix]amix=inputs=2:duration=first:dropout_transition=2:normalize=0[a_vo]"
            )
        current_label = "a_vo"

    if bgm_input_idx is not None:
        bgm_delay_ms = max(0, int(round(bgm_offset * 1000)))
        parts.append(
            f"[{bgm_input_idx}:a]aformat=sample_rates=48000:channel_layouts=stereo,"
            f"adelay={bgm_delay_ms}|{bgm_delay_ms},volume={bgm_volume:.2f}[bgm_a]"
        )
        parts.append(
            f"[{current_label}][bgm_a]amix=inputs=2:duration=first:dropout_transition=2:normalize=0[a_bgm]"
        )
        current_label = "a_bgm"

    fade_ops: list[str] = []
    if fade_in > 0.05:
        fade_ops.append(f"afade=t=in:st=0:d={min(fade_in, total_dur * 0.45):.2f}")
    if fade_out > 0.05:
        fo = min(fade_out, total_dur * 0.45)
        fade_ops.append(f"afade=t=out:st={max(0.0, total_dur - fo):.2f}:d={fo:.2f}")
    if fade_ops:
        parts.append(f"[{current_label}]{','.join(fade_ops)}[aout]")
        current_label = "aout"

    return parts, current_label


ALLOWED_XFADE_TRANSITIONS = {
    "fade",
    "fadeblack",
    "fadewhite",
    "wipeleft",
    "wiperight",
    "slideleft",
    "slideright",
    "smoothleft",
    "smoothright",
    "zoomin",
    "circleopen",
}


def _build_overlay_motion_expr(
    tl_start: float,
    tl_end: float,
    fi: float,
    fo: float,
    tr_in: str,
    tr_out: str,
    axis: str,
) -> str:
    """Build FFmpeg overlay x or y expression for smooth slide-in / slide-out layer transitions."""
    in_expr = None
    out_expr = None
    if axis == "x":
        if fi > 0.03 and tr_in == "slideleft":
            in_expr = f"W*(1-min(1\\,max(0\\,(t-{tl_start:.3f})/{fi:.3f})))"
        elif fi > 0.03 and tr_in == "slideright":
            in_expr = f"-W*(1-min(1\\,max(0\\,(t-{tl_start:.3f})/{fi:.3f})))"
        if fo > 0.03 and tr_out == "slideleft":
            out_expr = f"-W*min(1\\,max(0\\,(t-{tl_end - fo:.3f})/{fo:.3f}))"
        elif fo > 0.03 and tr_out == "slideright":
            out_expr = f"W*min(1\\,max(0\\,(t-{tl_end - fo:.3f})/{fo:.3f}))"
    else:
        if fi > 0.03 and tr_in == "slideup":
            in_expr = f"H*(1-min(1\\,max(0\\,(t-{tl_start:.3f})/{fi:.3f})))"
        if fo > 0.03 and tr_out == "slidedown":
            out_expr = f"H*min(1\\,max(0\\,(t-{tl_end - fo:.3f})/{fo:.3f}))"

    expr = "0"
    if out_expr:
        expr = f"if(gt(t\\,{tl_end - fo:.3f})\\,{out_expr}\\,{expr})"
    if in_expr:
        expr = f"if(lt(t\\,{tl_start + fi:.3f})\\,{in_expr}\\,{expr})"
    return expr


def _build_timeline_video_audio_graph(
    valid_segs: list[dict[str, Any]],
    valid_layers: list[dict[str, Any]],
    reframe: dict[str, Any],
    src_w: int,
    src_h: int,
    out_w: int,
    out_h: int,
) -> tuple[list[str], str, str, float]:
    """Build V1 segment chain (concat or xfade/acrossfade) + V2/V3/... composited video layers."""
    filter_parts: list[str] = []
    seg_durs: list[float] = []
    has_v1_transitions = any(
        str(seg.get("transition_in") or "none") in ALLOWED_XFADE_TRANSITIONS
        for seg in valid_segs[1:]
    )

    concat_inputs: list[str] = []
    for idx, seg in enumerate(valid_segs):
        spd = max(0.5, min(2.0, float(seg.get("speed", 1.0))))
        zm = max(0.5, min(2.5, float(seg.get("zoom", 1.0))))
        px = max(-2.0, min(2.0, float(seg.get("pan_x", 0.0))))
        py = max(-2.0, min(2.0, float(seg.get("pan_y", 0.0))))
        op = max(0.0, min(1.0, float(seg.get("opacity", 1.0))))
        kfs = seg.get("keyframes") if isinstance(seg.get("keyframes"), list) else []
        vol = 0.0 if seg.get("mute") else max(0.0, min(2.0, float(seg.get("volume", 1.0))))
        seg_dur = max(0.1, (float(seg["source_end"]) - float(seg["source_start"])) / spd)
        seg_durs.append(seg_dur)

        v_label_seg = f"vseg{idx}_pre" if has_v1_transitions else f"vseg{idx}"
        v_chain = _build_reframe_for_input(
            input_idx=idx,
            reframe=reframe,
            src_w=src_w,
            src_h=src_h,
            out_label=v_label_seg,
            out_w=out_w,
            out_h=out_h,
            zoom=zm,
            speed=spd,
            pan_x=px,
            pan_y=py,
            opacity=op,
            keyframes=kfs,
        )
        filter_parts.append(v_chain)
        if has_v1_transitions:
            filter_parts.append(f"[{v_label_seg}]format=yuv420p,settb=AVTB[vseg{idx}]")

        a_ops = ["aformat=sample_rates=48000:channel_layouts=stereo"]
        if abs(spd - 1.0) > 0.01:
            a_ops.append(f"atempo={spd:.4f}")
        a_ops.append(f"volume={vol:.2f}")
        a_ops.append("asetpts=PTS-STARTPTS")
        filter_parts.append(f"[{idx}:a]{','.join(a_ops)}[aseg{idx}]")
        concat_inputs.append(f"[vseg{idx}][aseg{idx}]")

    if len(valid_segs) == 1:
        base_v_label = "vseg0"
        base_a_label = "aseg0"
        total_dur = seg_durs[0]
    elif not has_v1_transitions:
        filter_parts.append(
            f"{''.join(concat_inputs)}concat=n={len(valid_segs)}:v=1:a=1[vbase][abase]"
        )
        base_v_label = "vbase"
        base_a_label = "abase"
        total_dur = sum(seg_durs)
    else:
        cur_v = "vseg0"
        cur_a = "aseg0"
        acc_dur = seg_durs[0]
        for idx in range(1, len(valid_segs)):
            seg = valid_segs[idx]
            t_type = str(seg.get("transition_in") or "none")
            req_td = float(seg.get("transition_duration") or 0.4)
            if t_type in ALLOWED_XFADE_TRANSITIONS:
                eff_td = max(0.1, min(req_td, acc_dur * 0.45, seg_durs[idx] * 0.45))
                offset = max(0.05, acc_dur - eff_td)
                filter_parts.append(
                    f"[{cur_v}][vseg{idx}]xfade=transition={t_type}:duration={eff_td:.3f}:offset={offset:.3f},settb=AVTB[vxf{idx}]"
                )
                filter_parts.append(
                    f"[{cur_a}][aseg{idx}]acrossfade=d={eff_td:.3f}:c1=tri:c2=tri[axf{idx}]"
                )
                acc_dur = acc_dur + seg_durs[idx] - eff_td
            else:
                filter_parts.append(
                    f"[{cur_v}][{cur_a}][vseg{idx}][aseg{idx}]concat=n=2:v=1:a=1[vxf{idx}_raw][axf{idx}]"
                )
                filter_parts.append(f"[vxf{idx}_raw]format=yuv420p,settb=AVTB[vxf{idx}]")
                acc_dur = acc_dur + seg_durs[idx]
            cur_v = f"vxf{idx}"
            cur_a = f"axf{idx}"
        base_v_label = cur_v
        base_a_label = cur_a
        total_dur = max(0.5, acc_dur)

    # Composite multi-layer video tracks (V2, V3, ...) bottom-to-top over V1
    ov_input_offset = len(valid_segs)
    for j, ov in enumerate(valid_layers):
        ov_idx = ov_input_offset + j
        spd = max(0.5, min(2.0, float(ov.get("speed", 1.0))))
        zm = max(0.5, min(2.5, float(ov.get("zoom", 1.0))))
        px = max(-2.0, min(2.0, float(ov.get("pan_x", 0.0))))
        py = max(-2.0, min(2.0, float(ov.get("pan_y", 0.0))))
        op = max(0.0, min(1.0, float(ov.get("opacity", 1.0))))
        kfs = ov.get("keyframes") if isinstance(ov.get("keyframes"), list) else []
        ov_dur = max(0.1, (float(ov["source_end"]) - float(ov["source_start"])) / spd)
        tl_start = max(0.0, float(ov.get("timeline_start", 0.0)))
        tl_end = tl_start + ov_dur

        # Keep base RGB full brightness in reframe chain and apply opacity via RGBA alpha so V1 shows through!
        ov_chain = _build_reframe_for_input(
            input_idx=ov_idx,
            reframe=reframe,
            src_w=src_w,
            src_h=src_h,
            out_label=f"vov{j}_raw",
            out_w=out_w,
            out_h=out_h,
            zoom=zm,
            speed=spd,
            pan_x=px,
            pan_y=py,
            opacity=1.0,
            keyframes=kfs,
        )
        filter_parts.append(ov_chain)

        fi = min(max(0.0, float(ov.get("fade_in", 0.0))), ov_dur * 0.48)
        fo = min(max(0.0, float(ov.get("fade_out", 0.0))), ov_dur * 0.48)
        tr_in = str(ov.get("transition_in") or "fade")
        tr_out = str(ov.get("transition_out") or "fade")

        rgba_ops: list[str] = ["format=rgba"]
        if op < 0.99:
            rgba_ops.append(f"colorchannelmixer=aa={op:.3f}")
        if fi > 0.03 and tr_in != "none":
            rgba_ops.append(f"fade=t=in:st=0:d={fi:.3f}:alpha=1")
        if fo > 0.03 and tr_out != "none":
            rgba_ops.append(f"fade=t=out:st={max(0.0, ov_dur - fo):.3f}:d={fo:.3f}:alpha=1")
        rgba_ops.append(f"setpts=PTS-STARTPTS+{tl_start:.3f}/TB")
        filter_parts.append(f"[vov{j}_raw]{','.join(rgba_ops)}[vov{j}_a]")

        x_expr = _build_overlay_motion_expr(tl_start, tl_end, fi, fo, tr_in, tr_out, "x")
        y_expr = _build_overlay_motion_expr(tl_start, tl_end, fi, fo, tr_in, tr_out, "y")
        filter_parts.append(
            f"[{base_v_label}][vov{j}_a]overlay=x='{x_expr}':y='{y_expr}':eof_action=pass:enable='between(t,{tl_start:.3f},{tl_end:.3f})'[vlay{j}]"
        )
        base_v_label = f"vlay{j}"

        # Optional audio from overlay clip if user explicitly unmuted it
        ov_vol = 0.0 if ov.get("mute", True) else max(0.0, min(2.0, float(ov.get("volume", 0.0))))
        if ov_vol > 0.01:
            delay_ms = max(0, int(round(tl_start * 1000)))
            oa_ops = ["aformat=sample_rates=48000:channel_layouts=stereo"]
            if abs(spd - 1.0) > 0.01:
                oa_ops.append(f"atempo={spd:.4f}")
            oa_ops.append(f"volume={ov_vol:.2f}")
            oa_ops.append(f"adelay={delay_ms}|{delay_ms}")
            filter_parts.append(f"[{ov_idx}:a]{','.join(oa_ops)}[aov{j}]")
            filter_parts.append(
                f"[{base_a_label}][aov{j}]amix=inputs=2:duration=first:dropout_transition=2:normalize=0[alay{j}]"
            )
            base_a_label = f"alay{j}"

    return filter_parts, base_v_label, base_a_label, max(0.5, total_dur)


def render_clip(
    source_video: Path,
    src_w: int,
    src_h: int,
    clip: dict[str, Any],
    transcript_segments: list[dict[str, Any]],
    export_dir: Path,
    use_nvenc: bool = True,
    watermark_path: Path | None = None,
    watermark_config: dict[str, Any] | None = None,
) -> Path:
    start_time = float(clip["start_time"])
    end_time = float(clip["end_time"])

    reframe = (
        json.loads(clip["reframe_json"])
        if isinstance(clip.get("reframe_json"), str)
        else (clip.get("reframe") or {})
    )
    editor_cfg = (
        json.loads(clip["editor_json"])
        if isinstance(clip.get("editor_json"), str) and clip.get("editor_json")
        else (clip.get("editor_config") or None)
    )

    use_editor_timeline = bool(
        editor_cfg
        and editor_cfg.get("enabled")
        and isinstance(editor_cfg.get("segments"), list)
        and len(editor_cfg["segments"]) > 0
    )

    # Resolve valid video segments (V1) and overlay layer clips (V2, V3, ...)
    if use_editor_timeline:
        valid_segs = [
            s
            for s in editor_cfg["segments"]
            if float(s.get("source_end", 0)) > float(s.get("source_start", 0)) + 0.1
        ]
        if not valid_segs:
            use_editor_timeline = False
        raw_layers = editor_cfg.get("video_layers") if isinstance(editor_cfg.get("video_layers"), list) else []
        valid_layers = sorted(
            [
                c
                for c in raw_layers
                if isinstance(c, dict)
                and float(c.get("source_end", 0)) > float(c.get("source_start", 0)) + 0.1
            ],
            key=lambda c: (int(c.get("track", 2)), float(c.get("timeline_start", 0.0))),
        )
    else:
        valid_segs = []
        valid_layers = []

    if use_editor_timeline:
        # Compute accurate V1 duration accounting for xfade transition overlaps
        acc_dur = 0.0
        for idx, s in enumerate(valid_segs):
            spd = max(0.5, min(2.0, float(s.get("speed", 1.0))))
            sd = max(0.1, (float(s["source_end"]) - float(s["source_start"])) / spd)
            if idx == 0:
                acc_dur = sd
            else:
                t_type = str(s.get("transition_in") or "none")
                if t_type in ALLOWED_XFADE_TRANSITIONS:
                    req_td = float(s.get("transition_duration") or 0.4)
                    eff_td = max(0.1, min(req_td, acc_dur * 0.45, sd * 0.45))
                    acc_dur = acc_dur + sd - eff_td
                else:
                    acc_dur += sd
        duration = max(0.5, acc_dur)
    else:
        duration = max(1.0, end_time - start_time)

    burn_subtitles = bool(reframe.get("burn_subtitles", True))
    show_hook_banner = bool(reframe.get("show_hook_banner", True))
    hook_style = str(reframe.get("hook_style") or "classic_dark")
    hook_banner_text = ""
    if show_hook_banner:
        hook_banner_text = (reframe.get("hook_banner_text") or "").strip() or str(
            clip.get("title") or ""
        ).strip()
    hook_banner_duration = float(reframe.get("hook_banner_duration") or 4.0)

    marquee_enabled = bool(reframe.get("marquee_enabled", False))
    marquee_text = (
        (reframe.get("marquee_text") or "").strip() or str(clip.get("title") or "").strip()
        if marquee_enabled
        else ""
    )
    marquee_position = str(reframe.get("marquee_position") or "top")
    marquee_style = str(reframe.get("marquee_style") or "lime_dark")

    text_wm_enabled = bool(reframe.get("text_watermark_enabled", False))
    text_wm_text = (reframe.get("text_watermark") or "").strip() if text_wm_enabled else ""
    text_wm_mode = str(reframe.get("text_watermark_mode") or "drifting")
    text_wm_opacity = float(reframe.get("text_watermark_opacity") or 0.35)

    enhance_preset = str(reframe.get("enhance_preset") or "none")
    frame_border = str(reframe.get("frame_border") or "none")
    anti_copyright_shield = bool(reframe.get("anti_copyright_shield", False))
    layout_mode = str(reframe.get("mode") or "split_screen")
    split_ratio = float(reframe.get("split_ratio") or (0.50 if layout_mode == "podcast_split" else 0.36))

    text_overlays = (editor_cfg.get("text_overlays") or []) if use_editor_timeline else []
    sub_size = int(editor_cfg.get("subtitle_size", 62)) if use_editor_timeline else 62
    sub_x = float(editor_cfg.get("subtitle_x", 0.5)) if use_editor_timeline else 0.5
    sub_y_margin = int(editor_cfg.get("subtitle_y_margin", 390)) if use_editor_timeline else 390
    sub_width = float(editor_cfg.get("subtitle_width", 0.84)) if use_editor_timeline else 0.84
    sub_scale_y = int(editor_cfg.get("subtitle_scale_y", 100)) if use_editor_timeline else 100
    hb_x = float(editor_cfg.get("hook_banner_x", 0.5)) if use_editor_timeline else 0.5
    hb_y = float(editor_cfg.get("hook_banner_y", 0.18)) if use_editor_timeline else 0.18
    hb_size = int(editor_cfg.get("hook_banner_size", 46)) if use_editor_timeline else 46
    color_cfg = editor_cfg.get("color") if use_editor_timeline else None
    ed_audio = (editor_cfg.get("audio") or {}) if use_editor_timeline else {}

    fade_in = float(ed_audio.get("fade_in", 0.0)) if use_editor_timeline else 0.0
    fade_out = float(ed_audio.get("fade_out", 0.0)) if use_editor_timeline else 0.0

    out_w, out_h = _resolve_output_dims(reframe)

    # Generate ASS file if subtitle, hook banner, marquee, text watermark, OR custom text overlays are enabled
    ass_path: Path | None = None
    if (
        (burn_subtitles and transcript_segments)
        or hook_banner_text
        or text_overlays
        or (marquee_enabled and marquee_text)
        or (text_wm_enabled and text_wm_text)
    ):
        ass_content = build_viral_ass(
            transcript_segments,
            clip_start=start_time,
            clip_end=end_time,
            style=reframe.get("subtitle_style", "viral_yellow"),
            burn_subtitles=burn_subtitles,
            hook_banner_text=hook_banner_text,
            hook_style=hook_style,
            hook_banner_duration=hook_banner_duration,
            subtitle_size=sub_size,
            subtitle_x=sub_x,
            subtitle_y_margin=sub_y_margin,
            subtitle_width=sub_width,
            subtitle_scale_y=sub_scale_y,
            text_overlays=text_overlays,
            timeline_segments=valid_segs if use_editor_timeline else None,
            hook_banner_x=hb_x,
            hook_banner_y=hb_y,
            hook_banner_size=hb_size,
            marquee_enabled=marquee_enabled,
            marquee_text=marquee_text,
            marquee_position=marquee_position,
            marquee_style=marquee_style,
            text_watermark_enabled=text_wm_enabled,
            text_watermark=text_wm_text,
            text_watermark_mode=text_wm_mode,
            text_watermark_opacity=text_wm_opacity,
            split_ratio=split_ratio,
            play_res_x=out_w,
            play_res_y=out_h,
        )
        ass_path = export_dir / f"{clip['id']}.ass"
        ass_path.write_text(ass_content, encoding="utf-8")

    ext_audio_str = clip.get("ext_audio_path")
    ext_audio_path = Path(ext_audio_str) if ext_audio_str else None
    has_ext = bool(ext_audio_path and ext_audio_path.exists())

    bgm_str = clip.get("bgm_path")
    bgm_path = Path(bgm_str) if bgm_str else None
    has_bgm = bool(bgm_path and bgm_path.exists())

    use_wm = (
        bool(reframe.get("use_watermark", True))
        and bool(watermark_path and watermark_path.exists())
        and bool((watermark_config or {}).get("enabled", True))
    )

    # Number of source video inputs (1 in standard mode, N V1 segs + M overlay layers in Pro Editor mode)
    num_video_inputs = (len(valid_segs) + len(valid_layers)) if use_editor_timeline else 1
    next_idx = num_video_inputs
    ext_idx = None
    bgm_idx = None
    wm_idx = None
    if has_ext:
        ext_idx = next_idx
        next_idx += 1
    if has_bgm:
        bgm_idx = next_idx
        next_idx += 1
    if use_wm:
        wm_idx = next_idx
        next_idx += 1

    # Build video & base audio filter chains
    if use_editor_timeline:
        filter_parts, base_v_label, base_a_label, duration = _build_timeline_video_audio_graph(
            valid_segs=valid_segs,
            valid_layers=valid_layers,
            reframe=reframe,
            src_w=src_w,
            src_h=src_h,
            out_w=out_w,
            out_h=out_h,
        )
    else:
        filter_parts = [
            _build_reframe_for_input(
                input_idx=0,
                reframe=reframe,
                src_w=src_w,
                src_h=src_h,
                out_label="vbase",
                out_w=out_w,
                out_h=out_h,
                zoom=1.0,
                speed=1.0,
            )
        ]
        base_v_label = "vbase"
        base_a_label = "0:a"

    vf_base = ";".join(filter_parts)
    vf_full, v_label = _append_post_video_overlays(
        vf=vf_base,
        v_label=base_v_label,
        total_dur=duration,
        color_cfg=color_cfg,
        fade_in=fade_in,
        fade_out=fade_out,
        ass_path=ass_path,
        wm_input_idx=wm_idx,
        wm_config=watermark_config,
        out_w=out_w,
        out_h=out_h,
        enhance_preset=enhance_preset,
        frame_border=frame_border,
        layout_mode=layout_mode,
        anti_copyright_shield=anti_copyright_shield,
    )

    ext_offset = float(ed_audio.get("ext_start", clip.get("ext_audio_offset") or 0.0)) if use_editor_timeline else float(clip.get("ext_audio_offset") or 0.0)
    bgm_offset = float(ed_audio.get("bgm_start", 0.0)) if use_editor_timeline else 0.0
    ext_volume = float(ed_audio.get("ext_volume", clip.get("ext_audio_volume") or 1.0)) if use_editor_timeline else float(clip.get("ext_audio_volume") or 1.0)
    orig_volume = float(ed_audio.get("orig_volume", clip.get("orig_audio_volume") or 1.0)) if use_editor_timeline else float(clip.get("orig_audio_volume") or 1.0)
    bgm_volume = float(ed_audio.get("bgm_volume", clip.get("bgm_volume") or 0.18)) if use_editor_timeline else float(clip.get("bgm_volume") or 0.18)

    af_parts, a_label = _build_audio_mix_after_base(
        base_audio_label=base_a_label,
        total_dur=duration,
        ext_input_idx=ext_idx,
        bgm_input_idx=bgm_idx,
        ext_offset=ext_offset,
        bgm_offset=bgm_offset,
        ext_volume=ext_volume,
        orig_volume=orig_volume,
        bgm_volume=bgm_volume,
        auto_ducking=bool(clip.get("auto_ducking", 1)),
        ducking_level=float(clip.get("ducking_level") or 0.25),
        fade_in=fade_in,
        fade_out=fade_out,
    )

    filter_complex = f"{vf_full};{';'.join(af_parts)}"

    safe_title = "".join(c if c.isalnum() or c in " _-" else "" for c in str(clip["title"])).strip()
    safe_title = (safe_title[:42] or clip["id"][:8]).replace(" ", "_")
    out_path = export_dir / f"{safe_title}_{clip['id'][:6]}.mp4"
    tmp_path = export_dir / f".tmp_{clip['id'][:8]}.mp4"

    def build_cmd(encoder: str) -> list[str]:
        cmd = ["ffmpeg", "-y"]
        if use_editor_timeline:
            for seg in valid_segs:
                s0 = float(seg["source_start"])
                s_dur = max(0.1, float(seg["source_end"]) - s0)
                cmd.extend(["-ss", f"{s0:.3f}", "-t", f"{s_dur:.3f}", "-i", str(source_video)])
            for ov in valid_layers:
                s0 = float(ov["source_start"])
                s_dur = max(0.1, float(ov["source_end"]) - s0)
                cmd.extend(["-ss", f"{s0:.3f}", "-t", f"{s_dur:.3f}", "-i", str(source_video)])
        else:
            cmd.extend(["-ss", f"{start_time:.3f}", "-t", f"{duration:.3f}", "-i", str(source_video)])

        if has_ext and ext_audio_path:
            cmd.extend(["-i", str(ext_audio_path)])
        if has_bgm and bgm_path:
            cmd.extend(["-stream_loop", "-1", "-i", str(bgm_path)])
        if use_wm and watermark_path:
            cmd.extend(["-i", str(watermark_path)])

        cmd.extend(
            [
                "-filter_complex",
                filter_complex,
                "-map",
                f"[{v_label}]",
                "-map",
                f"[{a_label}]",
                "-r",
                "30",
                "-t",
                f"{duration:.3f}",
            ]
        )
        if encoder == "h264_nvenc":
            cmd.extend(
                [
                    "-c:v",
                    "h264_nvenc",
                    "-preset",
                    "p4",
                    "-cq",
                    "21",
                    "-pix_fmt",
                    "yuv420p",
                ]
            )
        else:
            cmd.extend(
                [
                    "-c:v",
                    "libx264",
                    "-preset",
                    "veryfast",
                    "-crf",
                    "20",
                    "-pix_fmt",
                    "yuv420p",
                ]
            )
        cmd.extend(["-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", str(tmp_path)])
        return cmd

    encoders = ["h264_nvenc", "libx264"] if use_nvenc else ["libx264"]
    last_err = ""
    for enc in encoders:
        res = subprocess.run(build_cmd(enc), capture_output=True, text=True, check=False)
        if res.returncode == 0 and tmp_path.exists():
            tmp_path.replace(out_path)
            return out_path
        last_err = res.stderr[-600:]
        if tmp_path.exists():
            try:
                tmp_path.unlink()
            except Exception:
                pass

    raise RuntimeError(f"FFmpeg gagal merender klip: {last_err}")
