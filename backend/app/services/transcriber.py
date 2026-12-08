import os
import re
import subprocess
import sys
import wave
from pathlib import Path
from typing import Any, Callable

import numpy as np

os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")

_CUDA_DLLS_REGISTERED = False
_WHISPER_CACHE: dict[tuple[str, str], Any] = {}


def _register_windows_cuda_dlls():
    """Add nvidia-cublas-cu12 and nvidia-cudnn-cu12 DLL folders on Windows so faster-whisper finds CUDA automatically."""
    global _CUDA_DLLS_REGISTERED
    if _CUDA_DLLS_REGISTERED or os.name != "nt":
        return
    _CUDA_DLLS_REGISTERED = True

    venv_site = Path(sys.prefix) / "Lib" / "site-packages"
    candidate_dirs = [
        venv_site / "nvidia" / "cublas" / "bin",
        venv_site / "nvidia" / "cudnn" / "bin",
        venv_site / "nvidia" / "cuda_nvrtc" / "bin",
        venv_site / "nvidia" / "cuda_runtime" / "bin",
    ]
    existing_path = os.environ.get("PATH", "")
    added: list[str] = []
    for d in candidate_dirs:
        if d.exists():
            d_str = str(d)
            try:
                os.add_dll_directory(d_str)
            except Exception:
                pass
            if d_str not in existing_path:
                added.append(d_str)
    if added:
        os.environ["PATH"] = os.pathsep.join(added) + os.pathsep + existing_path


def detect_cuda_available() -> bool:
    _register_windows_cuda_dlls()
    try:
        import ctranslate2

        return ctranslate2.get_cuda_device_count() > 0
    except Exception:
        return False


def _get_whisper_model(model_size: str, prefer_gpu: bool):
    _register_windows_cuda_dlls()
    from faster_whisper import WhisperModel

    device = "cuda" if (prefer_gpu and detect_cuda_available()) else "cpu"
    compute_type = "float16" if device == "cuda" else "int8"
    key = (model_size, device)
    if key in _WHISPER_CACHE:
        return _WHISPER_CACHE[key], device

    try:
        model = WhisperModel(model_size, device=device, compute_type=compute_type)
        _WHISPER_CACHE[key] = model
        return model, device
    except Exception:
        if device == "cuda":
            # Graceful fallback to CPU int8
            model = WhisperModel(model_size, device="cpu", compute_type="int8")
            _WHISPER_CACHE[(model_size, "cpu")] = model
            return model, "cpu"
        raise


def _load_audio_16k_float32(audio_path: Path) -> np.ndarray:
    """Load 16kHz mono float32 audio directly without PyAV (avoids PyAV v19 metadata_errors bug)."""
    if audio_path.suffix.lower() == ".wav":
        try:
            with wave.open(str(audio_path), "rb") as wf:
                if wf.getframerate() == 16000 and wf.getsampwidth() == 2:
                    raw = wf.readframes(wf.getnframes())
                    arr = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0
                    n_ch = wf.getnchannels()
                    if n_ch > 1:
                        arr = arr.reshape(-1, n_ch).mean(axis=1)
                    return arr
        except Exception:
            pass

    # Fallback: decode via FFmpeg stdout directly to 16kHz mono s16le PCM
    cmd = [
        "ffmpeg",
        "-nostdin",
        "-i",
        str(audio_path),
        "-f",
        "s16le",
        "-ac",
        "1",
        "-acodec",
        "pcm_s16le",
        "-ar",
        "16000",
        "-",
    ]
    res = subprocess.run(cmd, capture_output=True, check=False)
    if res.returncode != 0:
        raise RuntimeError(f"FFmpeg gagal membaca audio: {res.stderr.decode(errors='ignore')[-300:]}")
    return np.frombuffer(res.stdout, dtype=np.int16).astype(np.float32) / 32768.0


_WHISPER_HALLUCINATION_EXACT = {
    "contoh subtitle",
    "terima kasih telah menonton",
    "terima kasih sudah menonton",
    "terima kasih",
    "selamat menonton",
    "subscribe",
    "thanks for watching",
    "thank you for watching",
    "subtitles by the amara.org community",
    "amara.org",
    "you",
}

_WHISPER_HALLUCINATION_SUBSTRINGS = (
    "contoh subtitle",
    "amara.org",
    "subtitles by ",
    "transcribed by ",
    "captioned by ",
    "terima kasih telah menonton",
    "terima kasih sudah menonton",
    "jangan lupa like",
    "jangan lupa subscribe",
)


def _is_whisper_hallucination(text: str, no_speech_prob: float) -> bool:
    clean = " ".join(text.strip().lower().split())
    if not clean:
        return True
    stripped = clean.strip(".!?,;:\"'()-[]{} ")
    if not stripped:
        return True
    # Filter obvious Whisper phantom artifacts (especially on silence/music)
    for marker in _WHISPER_HALLUCINATION_SUBSTRINGS:
        if marker in stripped and (len(stripped) <= 64 or no_speech_prob >= 0.45):
            return True
    if stripped in _WHISPER_HALLUCINATION_EXACT and no_speech_prob >= 0.35:
        return True
    if no_speech_prob >= 0.85 and len(stripped.split()) <= 4:
        return True
    return False


def transcribe_audio(
    audio_path: Path,
    model_size: str = "small",
    language: str | None = "auto",
    prefer_gpu: bool = True,
    total_duration: float = 0.0,
    progress_cb: Callable[[float, str], None] | None = None,
) -> dict[str, Any]:
    if progress_cb:
        progress_cb(5.0, f"Memuat model Whisper ({model_size})...")

    model, used_device = _get_whisper_model(model_size, prefer_gpu)
    lang_arg = None if (not language or language == "auto") else language

    if progress_cb:
        progress_cb(
            10.0,
            f"Memuat audio WAV & menjalankan Video-to-Text di {used_device.upper()} ({model_size})...",
        )

    audio_array = _load_audio_16k_float32(audio_path)

    segments_iter, info = model.transcribe(
        audio_array,
        language=lang_arg,
        word_timestamps=True,
        vad_filter=True,
        vad_parameters={"min_silence_duration_ms": 500},
        condition_on_previous_text=False,
        no_speech_threshold=0.6,
        log_prob_threshold=-1.0,
        compression_ratio_threshold=2.4,
        hallucination_silence_threshold=2.0,
    )

    duration = total_duration or float(getattr(info, "duration", 0.0) or 0.0)
    results: list[dict[str, Any]] = []

    for seg in segments_iter:
        seg_text = seg.text.strip()
        no_speech_prob = float(getattr(seg, "no_speech_prob", 0.0) or 0.0)
        if _is_whisper_hallucination(seg_text, no_speech_prob):
            continue
        words = []
        if seg.words:
            for w in seg.words:
                words.append(
                    {
                        "word": w.word.strip(),
                        "start": round(float(w.start), 3),
                        "end": round(float(w.end), 3),
                    }
                )
        results.append(
            {
                "segment_index": len(results),
                "start_time": round(float(seg.start), 3),
                "end_time": round(float(seg.end), 3),
                "text": seg_text,
                "words": words,
            }
        )
        if progress_cb and duration > 0:
            pct = 12.0 + min(85.0, (seg.end / duration) * 85.0)
            progress_cb(pct, f"Transkripsi... {int(seg.end)}s / {int(duration)}s ({len(results)} baris)")

    return {
        "device": used_device,
        "language": getattr(info, "language", language or "auto"),
        "segments": results,
    }


def _fmt_srt_time(seconds: float) -> str:
    seconds = max(0.0, seconds)
    hrs = int(seconds // 3600)
    mins = int((seconds % 3600) // 60)
    secs = int(seconds % 60)
    ms = int(round((seconds - int(seconds)) * 1000))
    if ms >= 1000:
        secs += 1
        ms -= 1000
    return f"{hrs:02d}:{mins:02d}:{secs:02d},{ms:03d}"


def _fmt_ass_time(seconds: float) -> str:
    seconds = max(0.0, seconds)
    hrs = int(seconds // 3600)
    mins = int((seconds % 3600) // 60)
    secs = int(seconds % 60)
    cs = int(round((seconds - int(seconds)) * 100))
    if cs >= 100:
        secs += 1
        cs -= 100
    return f"{hrs}:{mins:02d}:{secs:02d}.{cs:02d}"


def build_srt(segments: list[dict[str, Any]], offset: float = 0.0) -> str:
    lines: list[str] = []
    idx = 1
    for seg in segments:
        st = float(seg["start_time"]) - offset
        en = float(seg["end_time"]) - offset
        if en <= 0:
            continue
        st = max(0.0, st)
        text = str(seg["text"]).strip()
        if not text:
            continue
        lines.append(f"{idx}")
        lines.append(f"{_fmt_srt_time(st)} --> {_fmt_srt_time(en)}")
        lines.append(text)
        lines.append("")
        idx += 1
    return "\n".join(lines)


def _escape_ass_text(text: str) -> str:
    return text.replace("\\", "\\\\").replace("{", "\\{").replace("}", "\\}").replace("\n", "\\N")


def _wrap_balanced_lines(words: list[str], max_chars_per_line: int = 22, max_lines: int = 3) -> list[str]:
    """Wrap words into visually balanced lines that strictly respect horizontal width limits."""
    clean_words: list[str] = []
    for w in words:
        w = w.strip()
        if not w:
            continue
        # Safety break for extraordinarily long single tokens (e.g. URLs)
        while len(w) > max_chars_per_line:
            clean_words.append(w[: max_chars_per_line - 1] + "-")
            w = w[max_chars_per_line - 1 :]
        if w:
            clean_words.append(w)

    if not clean_words:
        return []

    full = " ".join(clean_words)
    if len(full) <= max_chars_per_line:
        return [full]

    # Greedy balanced wrapping: aim for even target line width
    est_lines = min(max_lines, max(2, (len(full) + max_chars_per_line - 1) // max_chars_per_line))
    target = min(max_chars_per_line, max(10, (len(full) + est_lines - 1) // est_lines + 2))

    lines: list[str] = []
    cur: list[str] = []
    cur_len = 0
    for w in clean_words:
        added = len(w) + (1 if cur else 0)
        limit = target if len(lines) + 1 < max_lines else max_chars_per_line
        if cur and (cur_len + added > max_chars_per_line or (cur_len + added > limit and cur_len >= 6)):
            lines.append(" ".join(cur))
            cur = [w]
            cur_len = len(w)
            if len(lines) >= max_lines:
                break
        else:
            cur.append(w)
            cur_len += added

    if cur and len(lines) < max_lines:
        lines.append(" ".join(cur))
    elif cur and lines:
        # Append ellipsis cleanly at a word boundary if truncated beyond max_lines
        if not lines[-1].endswith("..."):
            limit_base = max(4, max_chars_per_line - 3)
            raw_last = lines[-1]
            if len(raw_last) > limit_base:
                trimmed = raw_last[:limit_base]
                if " " in trimmed:
                    trimmed = trimmed.rsplit(" ", 1)[0]
                base = trimmed.rstrip(" ,.-")
            else:
                base = raw_last.rstrip(" ,.-")
            lines[-1] = base + "..."

    return lines


def _group_timed_words_into_chunks(
    words: list[dict[str, Any]],
    max_words: int = 4,
    max_chars: int = 28,
    pause_break_sec: float = 0.45,
) -> list[list[dict[str, Any]]]:
    """Split timed words into punchy vertical-safe subtitle chunks (never overflowing 9:16 width)."""
    chunks: list[list[dict[str, Any]]] = []
    cur: list[dict[str, Any]] = []
    cur_chars = 0

    for w in words:
        wt = str(w["word"]).strip()
        if not wt:
            continue
        gap = (float(w["start"]) - float(cur[-1]["end"])) if cur else 0.0
        next_chars = cur_chars + len(wt) + (1 if cur else 0)

        if cur and (
            len(cur) >= max_words
            or next_chars > max_chars
            or gap > pause_break_sec
        ):
            chunks.append(cur)
            cur = []
            cur_chars = 0

        cur.append(w)
        cur_chars += len(wt) + (1 if len(cur) > 1 else 0)

        # Natural break right after sentence/clause punctuation once chunk has enough substance
        if wt[-1] in ".!?" or (wt[-1] in ",;:" and (len(cur) >= 2 or cur_chars >= 14)):
            chunks.append(cur)
            cur = []
            cur_chars = 0

    if cur:
        chunks.append(cur)
    return chunks


SUBTITLE_STYLE_SPECS: dict[str, dict[str, Any]] = {
    "viral_yellow": {
        "font": "Arial Black",
        "primary": "&H00FFFFFF",
        "highlight": "&H0000E5FF",
        "outline_color": "&H00000000",
        "back_color": "&H90000000",
        "bold": -1,
        "italic": 0,
        "border_style": 1,
        "outline": 5,
        "shadow": 2,
        "uppercase": True,
        "special": None,
    },
    "lime_box": {
        "font": "Arial Black",
        "primary": "&H00FFFFFF",
        "highlight": "&H0000FFB8",  # #B8FF00 electric lime
        "outline_color": "&H00121412",
        "back_color": "&HD4121412",
        "bold": -1,
        "italic": 0,
        "border_style": 3,
        "outline": 12,
        "shadow": 0,
        "uppercase": True,
        "special": "lime_box",
    },
    "kertas_sobek": {
        "font": "Arial Black",
        "primary": "&H00141414",
        "highlight": "&H00481DE1",  # crimson #E11D48 active accent
        "outline_color": "&H00E8F4F8",
        "back_color": "&H00000000",
        "bold": -1,
        "italic": 0,
        "border_style": 1,
        "outline": 1,
        "shadow": 0,
        "uppercase": True,
        "special": "torn_paper",
    },
    "estetik": {
        "font": "Georgia",
        "primary": "&H00F2F7FA",
        "highlight": "&H0065D3F6",  # warm champagne gold #F6D365
        "outline_color": "&H001B1917",
        "back_color": "&H70000000",
        "bold": -1,
        "italic": -1,
        "border_style": 1,
        "outline": 3,
        "shadow": 3,
        "uppercase": False,
        "special": None,
    },
    "glitch": {
        "font": "Arial Black",
        "primary": "&H00FFFFFF",
        "highlight": "&H0000FFB8",
        "outline_color": "&H00080808",
        "back_color": "&H80000000",
        "bold": -1,
        "italic": 0,
        "border_style": 1,
        "outline": 4,
        "shadow": 0,
        "uppercase": True,
        "special": "glitch",
    },
    "polaroid": {
        "font": "Bahnschrift",
        "primary": "&H001B1818",
        "highlight": "&H005F7A0D",  # deep emerald #0D7A5F
        "outline_color": "&H00FFFFFF",
        "back_color": "&H00000000",
        "bold": -1,
        "italic": 0,
        "border_style": 1,
        "outline": 0,
        "shadow": 0,
        "uppercase": False,
        "special": "polaroid",
    },
    "split_tone": {
        "font": "Arial Black",
        "primary": "&H00FFFFFF",
        "highlight": "&H0000E5FF",
        "secondary_alt": "&H00008AFF",  # electric orange #FF8A00
        "outline_color": "&H00000000",
        "back_color": "&H90000000",
        "bold": -1,
        "italic": 0,
        "border_style": 1,
        "outline": 5,
        "shadow": 3,
        "uppercase": True,
        "special": "split_tone",
    },
    "neon_cyan": {
        "font": "Arial Black",
        "primary": "&H00FFFFFF",
        "highlight": "&H00FFE500",
        "outline_color": "&H001A0800",
        "back_color": "&H90000000",
        "bold": -1,
        "italic": 0,
        "border_style": 1,
        "outline": 5,
        "shadow": 2,
        "uppercase": True,
        "special": None,
    },
    "hormozi_pop": {
        "font": "Arial Black",
        "primary": "&H00FFFFFF",
        "highlight": "&H0066FF00",  # bright Hormozi green #00FF66
        "outline_color": "&H00000000",
        "back_color": "&HB0000000",
        "bold": -1,
        "italic": 0,
        "border_style": 1,
        "outline": 7,
        "shadow": 4,
        "uppercase": True,
        "special": None,
    },
    "red_alert": {
        "font": "Arial Black",
        "primary": "&H00FFFFFF",
        "highlight": "&H003C2AFF",  # crimson #FF2A3C
        "outline_color": "&H00080814",
        "back_color": "&HC8080814",
        "bold": -1,
        "italic": 0,
        "border_style": 3,
        "outline": 11,
        "shadow": 0,
        "uppercase": True,
        "special": None,
    },
    "gold_luxury": {
        "font": "Georgia",
        "primary": "&H00E8F2F8",
        "highlight": "&H004FD5FF",  # gold #FFD54F
        "outline_color": "&H000A1424",
        "back_color": "&H90000000",
        "bold": -1,
        "italic": 0,
        "border_style": 1,
        "outline": 4,
        "shadow": 4,
        "uppercase": True,
        "special": None,
    },
    "comic_pop": {
        "font": "Comic Sans MS",
        "primary": "&H003CE8FF",  # comic yellow #FFE83C
        "highlight": "&H00B84DFF",  # pop magenta #FF4DB8
        "outline_color": "&H00000000",
        "back_color": "&HC0000000",
        "bold": -1,
        "italic": 0,
        "border_style": 1,
        "outline": 6,
        "shadow": 4,
        "uppercase": True,
        "special": None,
    },
    "bracket_focus": {
        "font": "Bahnschrift",
        "primary": "&H00FFFFFF",
        "highlight": "&H0000FFB8",  # electric lime [ WORD ]
        "outline_color": "&H00000000",
        "back_color": "&H90000000",
        "bold": -1,
        "italic": 0,
        "border_style": 1,
        "outline": 4,
        "shadow": 2,
        "uppercase": True,
        "special": "bracket",
    },
    "karaoke_pill": {
        "font": "Bahnschrift",
        "primary": "&H00E5E7EB",
        "highlight": "&H00FFE500",
        "outline_color": "&H00121212",
        "back_color": "&H00000000",
        "bold": -1,
        "italic": 0,
        "border_style": 1,
        "outline": 2,
        "shadow": 0,
        "uppercase": True,
        "special": "karaoke_pill",
    },
    "purple_hype": {
        "font": "Arial Black",
        "primary": "&H00FFFFFF",
        "highlight": "&H00FC84C0",  # vivid gaming purple #C084FC
        "outline_color": "&H00260A2E",
        "back_color": "&H95000000",
        "bold": -1,
        "italic": 0,
        "border_style": 1,
        "outline": 6,
        "shadow": 3,
        "uppercase": True,
        "special": None,
    },
    "clean_white": {
        "font": "Bahnschrift",
        "primary": "&H00FFFFFF",
        "highlight": "&H00FFFFFF",
        "outline_color": "&H00111111",
        "back_color": "&H75000000",
        "bold": -1,
        "italic": 0,
        "border_style": 1,
        "outline": 4,
        "shadow": 2,
        "uppercase": False,
        "special": None,
    },
}


def _ass_alpha_hex(opacity: float) -> str:
    op = max(0.0, min(1.0, float(opacity)))
    return f"{int(round((1.0 - op) * 255)):02X}"


def _rect_drawing(w: int, h: int, notch: int = 0) -> str:
    w = max(16, int(w))
    h = max(16, int(h))
    n = max(0, min(int(notch), min(w, h) // 3))
    if n <= 0:
        return f"m 0 0 l {w} 0 l {w} {h} l 0 {h}"
    return (
        f"m {n} 0 l {w - n} 0 l {w} {n} l {w} {h - n} "
        f"l {w - n} {h} l {n} {h} l 0 {h - n} l 0 {n}"
    )


def _torn_paper_drawing(w: int, h: int) -> str:
    r"""Build a crisp jagged torn-paper vector polygon in ASS {\p1} coordinates."""
    w = max(80, int(w))
    h = max(36, int(h))
    steps_x = max(10, min(26, w // 32))
    dx = w / float(steps_x)
    top_offsets = [0, 8, 2, 11, 3, 9, 1, 12, 4, 7, 2, 10]
    bot_offsets = [0, -9, -2, -12, -4, -8, -1, -11, -3, -9, -2, -7]

    pts: list[tuple[int, int]] = []
    # Top torn edge left -> right
    for i in range(steps_x + 1):
        px = int(round(i * dx))
        py = top_offsets[i % len(top_offsets)] if 0 < i < steps_x else 3
        pts.append((px, py))
    # Right subtle ragged edge
    pts.append((w - 5, int(round(h * 0.35))))
    pts.append((w, int(round(h * 0.65))))
    # Bottom torn edge right -> left
    for i in range(steps_x, -1, -1):
        px = int(round(i * dx))
        py = h + (bot_offsets[i % len(bot_offsets)] if 0 < i < steps_x else -3)
        pts.append((px, py))
    # Left subtle ragged edge
    pts.append((5, int(round(h * 0.65))))
    pts.append((0, int(round(h * 0.32))))

    head = f"m {pts[0][0]} {pts[0][1]}"
    rest = " ".join(f"l {x} {y}" for x, y in pts[1:])
    return f"{head} {rest}"


def _format_chunk_with_line_break(
    chunk_words: list[str],
    active_idx: int | None,
    primary: str,
    highlight: str,
    max_line_chars: int = 16,
    base_scale_y: int = 100,
    uppercase: bool = True,
    special: str | None = None,
    secondary_alt: str | None = None,
) -> tuple[str, int, int]:
    """Format a chunk into 1 or 2 visually balanced lines and return (ass_text, max_line_len, line_count)."""
    display_words = [w.strip().upper() if uppercase else w.strip() for w in chunk_words]
    total_len = sum(len(w) for w in display_words) + max(0, len(display_words) - 1)
    sy = max(65, min(165, int(base_scale_y or 100)))
    sy_hi = int(round(sy * (1.10 if special == "lime_box" else 1.07)))
    sx_hi = 110 if special == "lime_box" else 107

    split_at: int | None = None
    if len(display_words) >= 2 and total_len > max_line_chars:
        best_split = 1
        best_cost = 9999
        for k in range(1, len(display_words)):
            l1 = sum(len(w) for w in display_words[:k]) + (k - 1)
            l2 = sum(len(w) for w in display_words[k:]) + (len(display_words) - k - 1)
            overflow = max(0, l1 - max_line_chars) * 20 + max(0, l2 - max_line_chars) * 20
            cost = overflow + abs(l1 - l2) + max(l1, l2)
            if cost < best_cost:
                best_cost = cost
                best_split = k
        split_at = best_split

    def fmt_word(idx: int, raw: str) -> str:
        if len(raw) > max_line_chars + 2:
            raw = raw[: max_line_chars] + "-\\N" + raw[max_line_chars:]
        escaped = _escape_ass_text(raw) if "\\N" not in raw else "\\N".join(_escape_ass_text(p) for p in raw.split("\\N"))
        word_base_color = (
            secondary_alt
            if (special == "split_tone" and secondary_alt and idx % 2 == 1)
            else primary
        )
        if active_idx is not None and idx == active_idx:
            if special == "bracket":
                return f"{{\\c{highlight}\\fscx{sx_hi}\\fscy{sy_hi}}}[ {escaped} ]{{\\c{primary}\\fscx100\\fscy{sy}}}"
            return f"{{\\c{highlight}\\fscx{sx_hi}\\fscy{sy_hi}}}{escaped}{{\\c{primary}\\fscx100\\fscy{sy}}}"
        if word_base_color != primary:
            return f"{{\\c{word_base_color}}}{escaped}{{\\c{primary}}}"
        return escaped

    if split_at is None:
        return " ".join(fmt_word(i, w) for i, w in enumerate(display_words)), total_len, 1
    l1_words = display_words[:split_at]
    l2_words = display_words[split_at:]
    l1_len = sum(len(w) for w in l1_words) + max(0, len(l1_words) - 1)
    l2_len = sum(len(w) for w in l2_words) + max(0, len(l2_words) - 1)
    line1 = " ".join(fmt_word(i, w) for i, w in enumerate(l1_words))
    line2 = " ".join(fmt_word(i + split_at, w) for i, w in enumerate(l2_words))
    return f"{line1}\\N{line2}", max(l1_len, l2_len), 2


def _synthesize_timed_words(text: str, seg_start: float, seg_end: float) -> list[dict[str, Any]]:
    """Proportionally distribute timestamps across words when word-level timestamps are absent/edited."""
    raw_words = [w.strip() for w in text.split() if w.strip()]
    if not raw_words or seg_end <= seg_start:
        return []
    weights = [max(2, len(w)) for w in raw_words]
    total_w = float(sum(weights))
    dur = seg_end - seg_start
    cursor = seg_start
    timed: list[dict[str, Any]] = []
    for w, wt in zip(raw_words, weights):
        w_dur = dur * (wt / total_w)
        timed.append({"word": w, "start": cursor, "end": cursor + w_dur})
        cursor += w_dur
    return timed


def _hex_to_ass_bgr(hex_color: str, fallback: str = "&H00FFFFFF") -> str:
    h = (hex_color or "").strip().lstrip("#")
    if len(h) == 3:
        h = "".join(c * 2 for c in h)
    if len(h) != 6:
        return fallback
    try:
        r = h[0:2].upper()
        g = h[2:4].upper()
        b = h[4:6].upper()
        int(h, 16)
        return f"&H00{b}{g}{r}"
    except ValueError:
        return fallback


def _collect_dialogues_for_window(
    segments: list[dict[str, Any]],
    src_start: float,
    src_end: float,
    tl_offset: float,
    speed: float,
    primary: str,
    highlight: str,
    raw_dialogues: list[tuple[float, float, str, int, int]],
    max_line_chars: int = 16,
    base_scale_y: int = 100,
    uppercase: bool = True,
    special: str | None = None,
    secondary_alt: str | None = None,
) -> None:
    """Extract and remap subtitle dialogues from a source window onto edited timeline time."""
    spd = max(0.25, min(4.0, float(speed or 1.0)))
    tl_dur = max(0.1, (src_end - src_start) / spd)
    max_chunk_chars = max(14, int(round(max_line_chars * 1.85)))

    def to_tl(src_t: float) -> float:
        rel = (src_t - src_start) / spd
        return tl_offset + max(0.0, min(tl_dur, rel))

    for seg in segments:
        s_start = float(seg["start_time"])
        s_end = float(seg["end_time"])
        if s_end <= src_start or s_start >= src_end:
            continue

        words = seg.get("words") or []
        has_real_word_ts = bool(words)
        if has_real_word_ts:
            clip_words = [
                w
                for w in words
                if float(w["end"]) > src_start and float(w["start"]) < src_end and str(w["word"]).strip()
            ]
        else:
            synth = _synthesize_timed_words(str(seg.get("text") or ""), s_start, s_end)
            clip_words = [
                w
                for w in synth
                if float(w["end"]) > src_start and float(w["start"]) < src_end and str(w["word"]).strip()
            ]

        if not clip_words:
            continue

        chunks = _group_timed_words_into_chunks(clip_words, max_words=4, max_chars=max_chunk_chars)
        for chunk in chunks:
            word_texts = [str(w["word"]).strip() for w in chunk]
            if has_real_word_ts:
                for active_idx, active_w in enumerate(chunk):
                    w_start = to_tl(float(active_w["start"]))
                    if active_idx + 1 < len(chunk):
                        next_start = max(w_start, to_tl(float(chunk[active_idx + 1]["start"])))
                        w_end = min(tl_offset + tl_dur, max(to_tl(float(active_w["end"])), next_start))
                    else:
                        w_end = min(tl_offset + tl_dur, to_tl(float(active_w["end"])))
                    if w_end - w_start < 0.05:
                        w_end = min(tl_offset + tl_dur, w_start + 0.08)
                    if w_end <= w_start:
                        continue
                    line_txt, max_llen, n_lines = _format_chunk_with_line_break(
                        word_texts,
                        active_idx,
                        primary,
                        highlight,
                        max_line_chars=max_line_chars,
                        base_scale_y=base_scale_y,
                        uppercase=uppercase,
                        special=special,
                        secondary_alt=secondary_alt,
                    )
                    raw_dialogues.append((w_start, w_end, line_txt, max_llen, n_lines))
            else:
                c_start = to_tl(float(chunk[0]["start"]))
                c_end = to_tl(float(chunk[-1]["end"]))
                if c_end - c_start < 0.15:
                    c_end = min(tl_offset + tl_dur, c_start + 0.25)
                if c_end <= c_start:
                    continue
                line_txt, max_llen, n_lines = _format_chunk_with_line_break(
                    word_texts,
                    None,
                    primary,
                    highlight,
                    max_line_chars=max_line_chars,
                    base_scale_y=base_scale_y,
                    uppercase=uppercase,
                    special=special,
                    secondary_alt=secondary_alt,
                )
                raw_dialogues.append((c_start, c_end, line_txt, max_llen, n_lines))


def _build_hook_banner_events(
    hook_banner_text: str,
    hook_style: str,
    banner_dur: float,
    hb_px: int,
    hb_py: int,
    hb_fs: int,
    res_x: int,
    res_y: int,
) -> list[str]:
    events: list[str] = []
    hb_chars = max(12, min(38, int(round((res_x * 0.80) / max(18, hb_fs * 0.72)))))
    raw_text = hook_banner_text.strip()
    is_upper = hook_style not in ("estetik", "polaroid")
    banner_lines = _wrap_balanced_lines(
        (raw_text.upper() if is_upper else raw_text).split(),
        max_chars_per_line=hb_chars,
        max_lines=3,
    )
    if not banner_lines:
        return events

    st_s = _fmt_ass_time(0.0)
    en_s = _fmt_ass_time(banner_dur)
    max_chars = max(len(line) for line in banner_lines)
    n_lines = len(banner_lines)
    box_w = min(int(res_x * 0.90), max(int(res_x * 0.38), int(round(max_chars * hb_fs * 0.66)) + 68))
    box_h = max(int(hb_fs * 1.65), int(round(n_lines * hb_fs * 1.24)) + 44)
    bx = max(16, min(res_x - box_w - 16, hb_px - box_w // 2))
    by = max(16, min(res_y - box_h - 16, hb_py - box_h // 2))

    bt = "\\N".join(_escape_ass_text(line) for line in banner_lines)

    if hook_style == "kertas_sobek":
        torn = _torn_paper_drawing(box_w, box_h + 14)
        # Drop shadow
        events.append(
            f"Dialogue: 4,{st_s},{en_s},Shape,,0,0,0,,{{\\an7\\pos({bx + 8},{by + 10})\\c&H00000000&\\alpha&H68&\\p1}}{torn}{{\\p0}}"
        )
        # Cream torn paper card
        events.append(
            f"Dialogue: 5,{st_s},{en_s},Shape,,0,0,0,,{{\\an7\\pos({bx},{by})\\c&H00E8F4F8&\\alpha&H04&\\p1}}{torn}{{\\p0}}"
        )
        # Subtle crimson tape accent on top center
        tape_w = min(box_w - 40, max(120, int(box_w * 0.34)))
        tape_x = hb_px - tape_w // 2
        tape_rect = _rect_drawing(tape_w, 10)
        events.append(
            f"Dialogue: 6,{st_s},{en_s},Shape,,0,0,0,,{{\\an7\\pos({tape_x},{by + 2})\\c&H00481DE1&\\alpha&H10&\\p1}}{tape_rect}{{\\p0}}"
        )
        # Bold dark charcoal text on paper
        events.append(
            f"Dialogue: 7,{st_s},{en_s},HookBanner,,0,0,0,,{{\\an5\\pos({hb_px},{by + (box_h + 14) // 2})\\fnArial Black\\fs{hb_fs}\\b1\\bord0\\shad0\\c&H00141414&}}{bt}"
        )
    elif hook_style == "lime_box":
        rect = _rect_drawing(box_w, box_h, notch=10)
        events.append(
            f"Dialogue: 4,{st_s},{en_s},Shape,,0,0,0,,{{\\an7\\pos({bx + 10},{by + 10})\\c&H00000000&\\alpha&H25&\\p1}}{rect}{{\\p0}}"
        )
        events.append(
            f"Dialogue: 5,{st_s},{en_s},Shape,,0,0,0,,{{\\an7\\pos({bx},{by})\\c&H0000FFB8&\\alpha&H00&\\p1}}{rect}{{\\p0}}"
        )
        events.append(
            f"Dialogue: 6,{st_s},{en_s},HookBanner,,0,0,0,,{{\\an5\\pos({hb_px},{by + box_h // 2})\\fnArial Black\\fs{hb_fs}\\b1\\bord0\\shad0\\c&H00111111&}}{bt}"
        )
    elif hook_style == "polaroid":
        card_h = box_h + 24
        card_rect = _rect_drawing(box_w, card_h, notch=4)
        events.append(
            f"Dialogue: 4,{st_s},{en_s},Shape,,0,0,0,,{{\\an7\\pos({bx + 7},{by + 10})\\c&H00000000&\\alpha&H66&\\p1}}{card_rect}{{\\p0}}"
        )
        events.append(
            f"Dialogue: 5,{st_s},{en_s},Shape,,0,0,0,,{{\\an7\\pos({bx},{by})\\c&H00FFFFFF&\\alpha&H00&\\p1}}{card_rect}{{\\p0}}"
        )
        events.append(
            f"Dialogue: 6,{st_s},{en_s},HookBanner,,0,0,0,,{{\\an5\\pos({hb_px},{by + (card_h - 14) // 2})\\fnBahnschrift\\fs{hb_fs}\\b1\\bord0\\shad0\\c&H0018181B&}}{bt}"
        )
    elif hook_style == "estetik":
        card_rect = _rect_drawing(box_w, box_h, notch=14)
        events.append(
            f"Dialogue: 4,{st_s},{en_s},Shape,,0,0,0,,{{\\an7\\pos({bx},{by})\\c&H00141414&\\alpha&H48&\\bord2\\3c&H00D8E4EC&\\p1}}{card_rect}{{\\p0}}"
        )
        events.append(
            f"Dialogue: 5,{st_s},{en_s},HookBanner,,0,0,0,,{{\\an5\\pos({hb_px},{by + box_h // 2})\\fnGeorgia\\fs{hb_fs}\\b1\\i1\\bord0\\shad2\\c&H00F2F7FA&}}{bt}"
        )
    elif hook_style == "glitch":
        strip = _rect_drawing(box_w, box_h)
        events.append(
            f"Dialogue: 4,{st_s},{en_s},Shape,,0,0,0,,{{\\an7\\pos({bx},{by})\\c&H00080808&\\alpha&H30&\\p1}}{strip}{{\\p0}}"
        )
        cy = by + box_h // 2
        events.append(
            f"Dialogue: 5,{st_s},{en_s},HookBanner,,0,0,0,,{{\\an5\\pos({hb_px - 5},{cy - 2})\\fnArial Black\\fs{hb_fs}\\b1\\bord0\\shad0\\c&H003C2AFF&\\alpha&H35&}}{bt}"
        )
        events.append(
            f"Dialogue: 6,{st_s},{en_s},HookBanner,,0,0,0,,{{\\an5\\pos({hb_px + 5},{cy + 2})\\fnArial Black\\fs{hb_fs}\\b1\\bord0\\shad0\\c&H00FFE500&\\alpha&H35&}}{bt}"
        )
        events.append(
            f"Dialogue: 7,{st_s},{en_s},HookBanner,,0,0,0,,{{\\an5\\pos({hb_px},{cy})\\fnArial Black\\fs{hb_fs}\\b1\\bord3\\3c&H00000000&\\shad0\\c&H00FFFFFF&}}{bt}"
        )
    elif hook_style == "red_breaking":
        rect = _rect_drawing(box_w, box_h, notch=8)
        events.append(
            f"Dialogue: 4,{st_s},{en_s},Shape,,0,0,0,,{{\\an7\\pos({bx + 6},{by + 6})\\c&H00000000&\\alpha&H40&\\p1}}{rect}{{\\p0}}"
        )
        events.append(
            f"Dialogue: 5,{st_s},{en_s},Shape,,0,0,0,,{{\\an7\\pos({bx},{by})\\c&H00481DE1&\\alpha&H05&\\bord3\\3c&H00FFFFFF&\\p1}}{rect}{{\\p0}}"
        )
        events.append(
            f"Dialogue: 6,{st_s},{en_s},HookBanner,,0,0,0,,{{\\an5\\pos({hb_px},{by + box_h // 2})\\fnArial Black\\fs{hb_fs}\\b1\\bord0\\shad2\\c&H00FFFFFF&}}{bt}"
        )
    elif hook_style == "split_tape":
        rect = _rect_drawing(box_w, box_h, notch=8)
        events.append(
            f"Dialogue: 4,{st_s},{en_s},Shape,,0,0,0,,{{\\an7\\pos({bx},{by})\\c&H00121212&\\alpha&H18&\\p1}}{rect}{{\\p0}}"
        )
        if len(banner_lines) >= 2:
            l1 = _escape_ass_text(banner_lines[0])
            l2 = "\\N".join(_escape_ass_text(l) for l in banner_lines[1:])
            bt_split = f"{{\\c&H00FFFFFF&}}{l1}\\N{{\\c&H0000FFB8&}}{l2}"
        else:
            words = banner_lines[0].split()
            mid = max(1, len(words) // 2)
            p1 = _escape_ass_text(" ".join(words[:mid]))
            p2 = _escape_ass_text(" ".join(words[mid:]))
            bt_split = f"{{\\c&H00FFFFFF&}}{p1} {{\\c&H0000FFB8&}}{p2}".strip()
        events.append(
            f"Dialogue: 5,{st_s},{en_s},HookBanner,,0,0,0,,{{\\an5\\pos({hb_px},{by + box_h // 2})\\fnArial Black\\fs{hb_fs}\\b1\\bord0\\shad2}}{bt_split}"
        )
    else:
        # classic_dark
        events.append(
            f"Dialogue: 5,{st_s},{en_s},HookBannerBox,,0,0,0,,{{\\an5\\pos({hb_px},{hb_py})\\fs{hb_fs}}}{bt}"
        )

    return events


def _build_marquee_events(
    marquee_text: str,
    marquee_position: str,
    marquee_style: str,
    clip_dur: float,
    res_x: int,
    res_y: int,
) -> list[str]:
    txt = marquee_text.strip()
    if not txt:
        return []
    events: list[str] = []
    themes = {
        "lime_dark": ("&H0000FFB8", "&H00111111", "&H08"),  # electric lime bar, black text
        "red_breaking": ("&H00481DE1", "&H00FFFFFF", "&H08"),
        "white_minimal": ("&H00F8F8F6", "&H00141413", "&H12"),
        "cyber_cyan": ("&H0018120B", "&H00FFE500", "&H18"),
    }
    bg_col, fg_col, bg_alpha = themes.get(marquee_style, themes["lime_dark"])
    bar_h = max(42, int(round(res_y * 0.032)))
    bar_y = int(round(res_y * 0.048)) if marquee_position == "top" else int(round(res_y * 0.915))
    fs = max(22, int(round(bar_h * 0.62)))
    bar_rect = _rect_drawing(res_x, bar_h)

    st_all = _fmt_ass_time(0.0)
    en_all = _fmt_ass_time(clip_dur)
    events.append(
        f"Dialogue: 8,{st_all},{en_all},Shape,,0,0,0,,{{\\an7\\pos(0,{bar_y})\\c{bg_col}&\\alpha{bg_alpha}&\\p1}}{bar_rect}{{\\p0}}"
    )

    repeated = _escape_ass_text(f"  {txt.upper()}   •   {txt.upper()}   •   {txt.upper()}  ")
    est_text_w = max(res_x, int(len(repeated) * fs * 0.56))
    loop_sec = 9.0
    t = 0.0
    text_cy = bar_y + bar_h // 2
    while t < clip_dur - 0.05:
        t_end = min(clip_dur, t + loop_sec)
        frac = (t_end - t) / loop_sec
        x0 = res_x + 40
        x1 = int(round(x0 - (res_x + est_text_w + 80) * frac))
        events.append(
            f"Dialogue: 9,{_fmt_ass_time(t)},{_fmt_ass_time(t_end)},HookBanner,,0,0,0,,"
            f"{{\\an4\\move({x0},{text_cy},{x1},{text_cy})\\fnBahnschrift\\fs{fs}\\b1\\bord0\\shad0\\c{fg_col}&}}{repeated}"
        )
        t += loop_sec
    return events


def _build_text_watermark_events(
    text: str,
    mode: str,
    opacity: float,
    clip_dur: float,
    res_x: int,
    res_y: int,
    split_ratio: float = 0.36,
) -> list[str]:
    clean = text.strip()
    if not clean:
        return []
    events: list[str] = []
    escaped = _escape_ass_text(clean)
    alpha_hex = _ass_alpha_hex(opacity)
    fs = max(24, int(round(min(res_x, res_y) * 0.034)))
    st_all = _fmt_ass_time(0.0)
    en_all = _fmt_ass_time(clip_dur)

    if mode == "static_corner":
        px = int(round(res_x * 0.92))
        py = int(round(res_y * 0.11))
        events.append(
            f"Dialogue: 7,{st_all},{en_all},HookBanner,,0,0,0,,"
            f"{{\\an9\\pos({px},{py})\\fnBahnschrift\\fs{fs}\\b1\\bord2\\3c&H00000000&\\shad0\\c&H00FFFFFF&\\alpha&H{alpha_hex}&}}{escaped}"
        )
    elif mode == "diagonal_subtle":
        px = res_x // 2
        py = int(round(res_y * 0.50))
        big_fs = max(36, int(round(min(res_x, res_y) * 0.058)))
        events.append(
            f"Dialogue: 7,{st_all},{en_all},HookBanner,,0,0,0,,"
            f"{{\\an5\\pos({px},{py})\\frz24\\fnArial Black\\fs{big_fs}\\b1\\bord2\\3c&H00000000&\\shad0\\c&H00FFFFFF&\\alpha&H{alpha_hex}&}}{escaped}"
        )
    elif mode == "center_subtle":
        px = res_x // 2
        py = int(round(res_y * max(0.25, min(0.65, split_ratio))))
        events.append(
            f"Dialogue: 7,{st_all},{en_all},HookBanner,,0,0,0,,"
            f"{{\\an5\\pos({px},{py})\\fnBahnschrift\\fs{fs}\\b1\\bord2\\3c&H00000000&\\shad0\\c&H00FFFFFF&\\alpha&H{alpha_hex}&}}{escaped}"
        )
    else:
        # drifting anti-copyright watermark: gently moves across safe coordinates
        waypoints = [
            (int(res_x * 0.24), int(res_y * 0.24)),
            (int(res_x * 0.76), int(res_y * 0.36)),
            (int(res_x * 0.28), int(res_y * 0.56)),
            (int(res_x * 0.74), int(res_y * 0.68)),
            (int(res_x * 0.50), int(res_y * 0.42)),
        ]
        seg_len = 7.5
        t = 0.0
        idx = 0
        while t < clip_dur - 0.05:
            t_end = min(clip_dur, t + seg_len)
            p0 = waypoints[idx % len(waypoints)]
            p1 = waypoints[(idx + 1) % len(waypoints)]
            frac = (t_end - t) / seg_len
            ex = int(round(p0[0] + (p1[0] - p0[0]) * frac))
            ey = int(round(p0[1] + (p1[1] - p0[1]) * frac))
            events.append(
                f"Dialogue: 7,{_fmt_ass_time(t)},{_fmt_ass_time(t_end)},HookBanner,,0,0,0,,"
                f"{{\\an5\\move({p0[0]},{p0[1]},{ex},{ey})\\fnBahnschrift\\fs{fs}\\b1\\bord2\\3c&H00000000&\\shad0\\c&H00FFFFFF&\\alpha&H{alpha_hex}&}}{escaped}"
            )
            t += seg_len
            idx += 1

    return events


def build_viral_ass(
    segments: list[dict[str, Any]],
    clip_start: float,
    clip_end: float,
    style: str = "viral_yellow",
    burn_subtitles: bool = True,
    hook_banner_text: str = "",
    hook_style: str = "classic_dark",
    hook_banner_duration: float = 4.0,
    subtitle_size: int = 62,
    subtitle_x: float = 0.5,
    subtitle_y_margin: int = 390,
    subtitle_width: float = 0.84,
    subtitle_scale_y: int = 100,
    text_overlays: list[dict[str, Any]] | None = None,
    timeline_segments: list[dict[str, Any]] | None = None,
    hook_banner_x: float = 0.5,
    hook_banner_y: float = 0.18,
    hook_banner_size: int = 46,
    marquee_enabled: bool = False,
    marquee_text: str = "",
    marquee_position: str = "top",
    marquee_style: str = "lime_dark",
    text_watermark_enabled: bool = False,
    text_watermark: str = "",
    text_watermark_mode: str = "drifting",
    text_watermark_opacity: float = 0.35,
    split_ratio: float = 0.36,
    play_res_x: int = 1080,
    play_res_y: int = 1920,
) -> str:
    """Create a resolution-aware ASS subtitle with 16 caption styles, 8 hook styles, marquee & text watermark."""
    spec = SUBTITLE_STYLE_SPECS.get(style, SUBTITLE_STYLE_SPECS["viral_yellow"])
    primary = spec["primary"]
    highlight = spec["highlight"]
    outline_col = spec["outline_color"]
    back_col = spec["back_color"]
    sub_font = spec["font"]
    sub_bold = spec["bold"]
    sub_italic = spec["italic"]
    sub_bstyle = spec["border_style"]
    sub_outline = spec["outline"]
    sub_shadow = spec["shadow"]
    sub_upper = bool(spec.get("uppercase", True))
    sub_special = spec.get("special")
    sub_alt = spec.get("secondary_alt")

    if timeline_segments:
        clip_dur = max(
            0.5,
            sum(
                max(0.1, (float(s["source_end"]) - float(s["source_start"])) / max(0.25, float(s.get("speed", 1.0))))
                for s in timeline_segments
            ),
        )
    else:
        clip_dur = max(0.5, clip_end - clip_start)

    res_x = max(320, int(play_res_x or 1080))
    res_y = max(320, int(play_res_y or 1920))
    font_scale = min(res_x, res_y) / 1080.0

    sub_fs = max(12, min(120, int(round(int(subtitle_size or 62) * font_scale))))
    raw_sub_mv = max(80, min(1750, int(subtitle_y_margin or 390)))
    sub_mv = max(40, min(res_y - 60, int(round((raw_sub_mv / 1920.0) * res_y))))
    sub_x_norm = max(0.08, min(0.92, float(subtitle_x if subtitle_x is not None else 0.5)))
    sub_w_norm = max(0.16, min(0.96, float(subtitle_width if subtitle_width is not None else 0.84)))
    sub_sy = max(50, min(180, int(subtitle_scale_y or 100)))
    sub_px = max(60, min(res_x - 60, int(round(sub_x_norm * res_x))))
    sub_py = max(60, min(res_y - 40, res_y - sub_mv))
    avail_sub_px = sub_w_norm * float(res_x)
    sub_max_line_chars = max(8, min(64, int(round(avail_sub_px / max(10.0, sub_fs * 0.68)))))
    sub_side_margin = max(32, int(round((float(res_x) - avail_sub_px) / 2.0)))
    hb_fs = max(14, min(100, int(round(int(hook_banner_size or 46) * font_scale))))
    hb_px = max(60, min(res_x - 60, int(round(float(hook_banner_x if hook_banner_x is not None else 0.5) * res_x))))
    hb_py = max(60, min(res_y - 60, int(round(float(hook_banner_y if hook_banner_y is not None else 0.18) * res_y))))

    header = f"""[Script Info]
ScriptType: v4.00+
PlayResX: {res_x}
PlayResY: {res_y}
WrapStyle: 0
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Viral,{sub_font},{sub_fs},{primary},{highlight},{outline_col},{back_col},{sub_bold},{sub_italic},0,0,100,{sub_sy},0,0,{sub_bstyle},{sub_outline},{sub_shadow},2,{sub_side_margin},{sub_side_margin},{sub_mv},1
Style: Shape,Arial,20,&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,7,0,0,0,1
Style: HookBanner,Arial Black,{hb_fs},&H0000E5FF,&H00FFFFFF,&H00000000,&H00000000,-1,0,0,0,100,100,0,0,1,0,0,5,64,64,64,1
Style: HookBannerBox,Arial Black,{hb_fs},&H0000E5FF,&H00FFFFFF,&H00000000,&HC8000000,-1,0,0,0,100,100,0,0,3,10,0,5,84,84,84,1
Style: OverlayPlain,Arial Black,52,&H00FFFFFF,&H00FFFFFF,&H00000000,&H80000000,-1,0,0,0,100,100,0,0,1,5,2,5,60,60,60,1
Style: OverlayBox,Arial Black,52,&H00FFFFFF,&H00FFFFFF,&H00000000,&HC0000000,-1,0,0,0,100,100,0,0,3,12,0,5,60,60,60,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""
    events: list[str] = []

    # 1. Hook Banner (8 styles)
    if hook_banner_text.strip():
        banner_dur = min(max(1.0, hook_banner_duration), clip_dur)
        events.extend(
            _build_hook_banner_events(
                hook_banner_text=hook_banner_text,
                hook_style=hook_style,
                banner_dur=banner_dur,
                hb_px=hb_px,
                hb_py=hb_py,
                hb_fs=hb_fs,
                res_x=res_x,
                res_y=res_y,
            )
        )

    # 2. Marquee Ticker Band
    if marquee_enabled and marquee_text.strip():
        events.extend(
            _build_marquee_events(
                marquee_text=marquee_text,
                marquee_position=marquee_position,
                marquee_style=marquee_style,
                clip_dur=clip_dur,
                res_x=res_x,
                res_y=res_y,
            )
        )

    # 3. Anti-Copyright Text Watermark
    if text_watermark_enabled and text_watermark.strip():
        events.extend(
            _build_text_watermark_events(
                text=text_watermark,
                mode=text_watermark_mode,
                opacity=text_watermark_opacity,
                clip_dur=clip_dur,
                res_x=res_x,
                res_y=res_y,
                split_ratio=split_ratio,
            )
        )

    # 4. Custom user text overlays from Pro Editor
    if text_overlays:
        for ov in text_overlays:
            txt_raw = str(ov.get("text") or "").strip()
            if not txt_raw:
                continue
            ov_start = max(0.0, float(ov.get("start", 0.0)))
            ov_end = min(clip_dur, float(ov.get("end", ov_start + 3.0)))
            if ov_end <= ov_start + 0.05:
                continue
            px = max(60, min(res_x - 60, int(round(float(ov.get("x", 0.5)) * res_x))))
            py = max(60, min(res_y - 60, int(round(float(ov.get("y", 0.35)) * res_y))))
            fs = max(20, min(110, int(round(int(ov.get("font_size", 52)) * font_scale))))
            bold_flag = 1 if ov.get("bold", True) else 0
            fg = _hex_to_ass_bgr(str(ov.get("color", "#FFFFFF")), "&H00FFFFFF")
            bg_raw = str(ov.get("bg_color", "transparent")).strip().lower()
            has_box = bg_raw not in ("", "transparent", "none")
            style_name = "OverlayBox" if has_box else "OverlayPlain"

            chars_budget = max(10, min(48, int(round((res_x * 0.84) / max(18, fs * 0.65)))))
            wrapped = _wrap_balanced_lines(txt_raw.split(), max_chars_per_line=chars_budget, max_lines=4)
            escaped = "\\N".join(_escape_ass_text(line) for line in wrapped)

            if has_box:
                bg_bgr = _hex_to_ass_bgr(bg_raw, "&H00000000")
                tags = f"{{\\an5\\pos({px},{py})\\fs{fs}\\b{bold_flag}\\c{fg}&\\3c{bg_bgr}&\\3a&H30&}}"
            else:
                tags = f"{{\\an5\\pos({px},{py})\\fs{fs}\\b{bold_flag}\\c{fg}&}}"

            events.append(
                f"Dialogue: 6,{_fmt_ass_time(ov_start)},{_fmt_ass_time(ov_end)},{style_name},,0,0,0,,{tags}{escaped}"
            )

    if not burn_subtitles:
        return header + "\n".join(events) + "\n"

    # 5. Burn-in Subtitles across edited multi-cut timeline OR standard clip range
    raw_dialogues: list[tuple[float, float, str, int, int]] = []
    if timeline_segments:
        tl_cursor = 0.0
        for vseg in timeline_segments:
            s0 = float(vseg["source_start"])
            s1 = float(vseg["source_end"])
            spd = max(0.25, min(4.0, float(vseg.get("speed", 1.0))))
            if s1 <= s0:
                continue
            _collect_dialogues_for_window(
                segments=segments,
                src_start=s0,
                src_end=s1,
                tl_offset=tl_cursor,
                speed=spd,
                primary=primary,
                highlight=highlight,
                raw_dialogues=raw_dialogues,
                max_line_chars=sub_max_line_chars,
                base_scale_y=sub_sy,
                uppercase=sub_upper,
                special=sub_special,
                secondary_alt=sub_alt,
            )
            tl_cursor += (s1 - s0) / spd
    else:
        _collect_dialogues_for_window(
            segments=segments,
            src_start=clip_start,
            src_end=clip_end,
            tl_offset=0.0,
            speed=1.0,
            primary=primary,
            highlight=highlight,
            raw_dialogues=raw_dialogues,
            max_line_chars=sub_max_line_chars,
            base_scale_y=sub_sy,
            uppercase=sub_upper,
            special=sub_special,
            secondary_alt=sub_alt,
        )

    raw_dialogues.sort(key=lambda x: x[0])
    pos_tag = f"{{\\an2\\pos({sub_px},{sub_py})}}"
    for i, (st, en, txt, max_llen, n_lines) in enumerate(raw_dialogues):
        if i + 1 < len(raw_dialogues):
            next_st = raw_dialogues[i + 1][0]
            if en > next_st:
                en = next_st
        if en - st < 0.03:
            continue
        st_s = _fmt_ass_time(st)
        en_s = _fmt_ass_time(en)

        if sub_special == "torn_paper":
            pw = min(int(res_x * 0.90), max(220, int(round(max_llen * sub_fs * 0.66)) + 74))
            ph = max(int(sub_fs * 1.45), int(round(n_lines * sub_fs * 1.18)) + 34)
            px0 = max(16, min(res_x - pw - 16, sub_px - pw // 2))
            py0 = max(16, sub_py - ph + 10)
            torn = _torn_paper_drawing(pw, ph)
            events.append(
                f"Dialogue: 0,{st_s},{en_s},Shape,,0,0,0,,{{\\an7\\pos({px0 + 6},{py0 + 8})\\c&H00000000&\\alpha&H68&\\p1}}{torn}{{\\p0}}"
            )
            events.append(
                f"Dialogue: 1,{st_s},{en_s},Shape,,0,0,0,,{{\\an7\\pos({px0},{py0})\\c&H00E8F4F8&\\alpha&H04&\\p1}}{torn}{{\\p0}}"
            )
            events.append(
                f"Dialogue: 2,{st_s},{en_s},Viral,,0,0,0,,{{\\an2\\pos({sub_px},{sub_py - 6})}}{txt}"
            )
        elif sub_special == "polaroid":
            pw = min(int(res_x * 0.88), max(220, int(round(max_llen * sub_fs * 0.62)) + 68))
            ph = max(int(sub_fs * 1.50), int(round(n_lines * sub_fs * 1.18)) + 42)
            px0 = max(16, min(res_x - pw - 16, sub_px - pw // 2))
            py0 = max(16, sub_py - ph + 16)
            rect = _rect_drawing(pw, ph, notch=4)
            events.append(
                f"Dialogue: 0,{st_s},{en_s},Shape,,0,0,0,,{{\\an7\\pos({px0 + 6},{py0 + 8})\\c&H00000000&\\alpha&H65&\\p1}}{rect}{{\\p0}}"
            )
            events.append(
                f"Dialogue: 1,{st_s},{en_s},Shape,,0,0,0,,{{\\an7\\pos({px0},{py0})\\c&H00FFFFFF&\\alpha&H00&\\p1}}{rect}{{\\p0}}"
            )
            events.append(
                f"Dialogue: 2,{st_s},{en_s},Viral,,0,0,0,,{{\\an2\\pos({sub_px},{sub_py - 8})}}{txt}"
            )
        elif sub_special == "karaoke_pill":
            pw = min(int(res_x * 0.90), max(220, int(round(max_llen * sub_fs * 0.62)) + 72))
            ph = max(int(sub_fs * 1.40), int(round(n_lines * sub_fs * 1.18)) + 30)
            px0 = max(16, min(res_x - pw - 16, sub_px - pw // 2))
            py0 = max(16, sub_py - ph + 10)
            pill = _rect_drawing(pw, ph, notch=18)
            events.append(
                f"Dialogue: 1,{st_s},{en_s},Shape,,0,0,0,,{{\\an7\\pos({px0},{py0})\\c&H00121212&\\alpha&H30&\\p1}}{pill}{{\\p0}}"
            )
            events.append(
                f"Dialogue: 2,{st_s},{en_s},Viral,,0,0,0,,{{\\an2\\pos({sub_px},{sub_py - 4})}}{txt}"
            )
        elif sub_special == "glitch":
            # Red + Cyan chromatic ghost layers behind crisp main subtitle
            plain_ghost = re.sub(r"\\c&H[0-9A-Fa-f]+", "", txt)
            events.append(
                f"Dialogue: 0,{st_s},{en_s},Viral,,0,0,0,,{{\\an2\\pos({sub_px - 4},{sub_py - 2})\\c&H003C2AFF&\\bord0\\shad0\\alpha&H38&}}{plain_ghost}"
            )
            events.append(
                f"Dialogue: 1,{st_s},{en_s},Viral,,0,0,0,,{{\\an2\\pos({sub_px + 4},{sub_py + 2})\\c&H00FFE500&\\bord0\\shad0\\alpha&H38&}}{plain_ghost}"
            )
            events.append(
                f"Dialogue: 2,{st_s},{en_s},Viral,,0,0,0,,{pos_tag}{txt}"
            )
        else:
            events.append(
                f"Dialogue: 2,{st_s},{en_s},Viral,,0,0,0,,{pos_tag}{txt}"
            )

    return header + "\n".join(events) + "\n"
