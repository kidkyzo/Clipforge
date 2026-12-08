import json
import re
import shutil
import subprocess
import sys
from pathlib import Path
from typing import Any, Callable


def _ytdlp_base_cmd(cookies_browser: str = "") -> list[str]:
    cmd = [sys.executable, "-m", "yt_dlp"]
    if shutil.which("node"):
        cmd.extend(["--js-runtimes", "node"])
    if cookies_browser and cookies_browser != "none":
        cmd.extend(["--cookies-from-browser", cookies_browser])
    return cmd


def parse_timestamp_to_seconds(ts: str | None) -> float | None:
    if not ts:
        return None
    ts = ts.strip()
    if not ts:
        return None
    parts = ts.split(":")
    try:
        if len(parts) == 1:
            return float(parts[0])
        if len(parts) == 2:
            return int(parts[0]) * 60 + float(parts[1])
        if len(parts) == 3:
            return int(parts[0]) * 3600 + int(parts[1]) * 60 + float(parts[2])
    except ValueError:
        return None
    return None


def probe_media(file_path: Path) -> dict[str, Any]:
    cmd = [
        "ffprobe",
        "-v",
        "quiet",
        "-print_format",
        "json",
        "-show_format",
        "-show_streams",
        str(file_path),
    ]
    res = subprocess.run(cmd, capture_output=True, text=True, check=False)
    if res.returncode != 0:
        return {"duration": 0.0, "width": 1920, "height": 1080}

    data = json.loads(res.stdout or "{}")
    duration = float(data.get("format", {}).get("duration", 0.0) or 0.0)
    width, height = 1920, 1080
    for s in data.get("streams", []):
        if s.get("codec_type") == "video":
            width = int(s.get("width", 1920) or 1920)
            height = int(s.get("height", 1080) or 1080)
            break
    return {"duration": duration, "width": width, "height": height}


def extract_thumbnail(video_path: Path, thumb_path: Path, at_second: float = 3.0) -> Path | None:
    cmd = [
        "ffmpeg",
        "-y",
        "-ss",
        str(max(0.0, at_second)),
        "-i",
        str(video_path),
        "-vframes",
        "1",
        "-vf",
        "scale=640:-1",
        "-q:v",
        "3",
        str(thumb_path),
    ]
    res = subprocess.run(cmd, capture_output=True, text=True, check=False)
    if res.returncode == 0 and thumb_path.exists():
        return thumb_path
    cmd[3] = "0"
    res2 = subprocess.run(cmd, capture_output=True, text=True, check=False)
    return thumb_path if res2.returncode == 0 and thumb_path.exists() else None


def extract_audio_wav(
    video_path: Path,
    audio_path: Path,
    progress_cb: Callable[[float, str], None] | None = None,
) -> Path:
    if progress_cb:
        progress_cb(85.0, "Mengekstrak audio WAV 16kHz untuk transkripsi & analisis hype...")
    cmd = [
        "ffmpeg",
        "-y",
        "-i",
        str(video_path),
        "-vn",
        "-ac",
        "1",
        "-ar",
        "16000",
        "-c:a",
        "pcm_s16le",
        str(audio_path),
    ]
    res = subprocess.run(cmd, capture_output=True, text=True, check=False)
    if res.returncode != 0:
        raise RuntimeError(f"FFmpeg gagal ekstrak audio: {res.stderr[-400:]}")
    return audio_path


def fetch_youtube_metadata(url: str, cookies_browser: str = "") -> dict[str, Any]:
    cmd = [
        *_ytdlp_base_cmd(cookies_browser),
        "--dump-single-json",
        "--no-playlist",
        "--skip-download",
        url,
    ]
    res = subprocess.run(
        cmd, capture_output=True, text=True, check=False, encoding="utf-8", errors="replace"
    )
    if res.returncode != 0:
        raise RuntimeError(f"Gagal mengambil info YouTube: {res.stderr.strip()[-400:]}")
    data = json.loads(res.stdout)
    return {
        "title": data.get("title") or "YouTube Stream",
        "channel_name": data.get("channel") or data.get("uploader") or "",
        "duration": float(data.get("duration") or 0.0),
        "heatmap": data.get("heatmap") or [],
    }


def _run_ytdlp_download(
    cmd: list[str],
    progress_cb: Callable[[float, str], None] | None = None,
    label: str = "Downloading video",
) -> tuple[int, list[str]]:
    proc = subprocess.Popen(
        cmd,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    pct_regex = re.compile(r"\[download\]\s+(\d+(?:\.\d+)?)%")
    last_lines: list[str] = []
    assert proc.stdout is not None
    for line in proc.stdout:
        line_s = line.strip()
        if line_s:
            last_lines.append(line_s)
            if len(last_lines) > 25:
                last_lines.pop(0)
        m = pct_regex.search(line_s)
        if m and progress_cb:
            dl_pct = float(m.group(1))
            mapped = 12.0 + (dl_pct * 0.68)  # 12% -> 80%
            progress_cb(mapped, f"{label}... {dl_pct:.1f}%")
    ret = proc.wait()
    return ret, last_lines


def download_youtube_video(
    url: str,
    project_dir: Path,
    start_time: str | None = None,
    end_time: str | None = None,
    max_height: int = 1080,
    cookies_browser: str = "",
    progress_cb: Callable[[float, str], None] | None = None,
) -> dict[str, Any]:
    if progress_cb:
        progress_cb(5.0, "Mengambil metadata & heatmap YouTube (yt-dlp terbaru)...")

    meta = fetch_youtube_metadata(url, cookies_browser=cookies_browser)
    output_template = str(project_dir / "source.%(ext)s")
    target_mp4 = project_dir / "source.mp4"

    start_sec = parse_timestamp_to_seconds(start_time)
    end_sec = parse_timestamp_to_seconds(end_time)
    section_args: list[str] = []
    if start_sec is not None or end_sec is not None:
        s_str = f"{start_sec:.2f}" if start_sec is not None else "0"
        e_str = f"{end_sec:.2f}" if end_sec is not None else "inf"
        section_args = ["--download-sections", f"*{s_str}-{e_str}", "--force-keyframes-at-cuts"]

    fmt_primary = (
        f"bestvideo[height<={max_height}][ext=mp4]+bestaudio[ext=m4a]/"
        f"bestvideo[height<={max_height}]+bestaudio/best[height<={max_height}]/best"
    )
    fmt_fallback = f"best[height<={max_height}]/bestvideo[height<={max_height}]+bestaudio/best"

    strategies = [
        (
            "Downloading video (yt-dlp default)",
            [
                *_ytdlp_base_cmd(cookies_browser),
                "--no-playlist",
                "--newline",
                "--retries", "5",
                "--fragment-retries", "5",
                "--http-chunk-size", "10M",
                "-f", fmt_primary,
                "--merge-output-format", "mp4",
                *section_args,
                "-o", output_template,
                url,
            ],
        ),
        (
            "Retry fallback client (android_vr / tv)",
            [
                *_ytdlp_base_cmd(cookies_browser),
                "--no-playlist",
                "--newline",
                "--retries", "5",
                "--fragment-retries", "5",
                "--extractor-args", "youtube:player_client=android_vr,tv",
                "-f", fmt_primary,
                "--merge-output-format", "mp4",
                *section_args,
                "-o", output_template,
                url,
            ],
        ),
        (
            "Retry fallback stream (mweb / combined)",
            [
                *_ytdlp_base_cmd(cookies_browser),
                "--no-playlist",
                "--newline",
                "--retries", "5",
                "--extractor-args", "youtube:player_client=mweb,tv_embedded",
                "-f", fmt_fallback,
                "--merge-output-format", "mp4",
                *section_args,
                "-o", output_template,
                url,
            ],
        ),
    ]

    last_lines: list[str] = []
    succeeded = False
    for idx, (label, cmd) in enumerate(strategies):
        if progress_cb:
            progress_cb(
                12.0,
                f"{label}: {meta['title'][:55]}..." if idx == 0 else f"403 terdeteksi — {label}...",
            )
        # Clean partial files before switching fallback strategy
        if idx > 0:
            for part in project_dir.glob("source*.part*"):
                try:
                    part.unlink()
                except Exception:
                    pass
        ret, last_lines = _run_ytdlp_download(cmd, progress_cb=progress_cb, label=label)
        if ret == 0:
            succeeded = True
            break

    if not succeeded:
        raise RuntimeError(
            f"yt-dlp gagal setelah 3 strategi fallback: {' | '.join(last_lines[-5:])}. "
            "Tips: Coba aktifkan Cookies Browser (Chrome/Edge) di menu Settings jika YouTube membatasi IP/VOD ini."
        )

    video_path = target_mp4
    if not video_path.exists():
        candidates = [
            p
            for p in project_dir.glob("source.*")
            if p.suffix.lower() in {".mp4", ".mkv", ".webm", ".mov"}
        ]
        if not candidates:
            raise RuntimeError("File video hasil download tidak ditemukan.")
        video_path = candidates[0]

    heatmap = meta.get("heatmap") or []
    if start_sec is not None and heatmap:
        shifted = []
        for h in heatmap:
            hs = float(h.get("start_time", 0.0)) - start_sec
            he = float(h.get("end_time", 0.0)) - start_sec
            if he > 0:
                shifted.append(
                    {
                        "start_time": max(0.0, hs),
                        "end_time": he,
                        "value": float(h.get("value", 0.0)),
                    }
                )
        heatmap = shifted

    info = probe_media(video_path)
    audio_path = project_dir / "audio.wav"
    extract_audio_wav(video_path, audio_path, progress_cb)

    if progress_cb:
        progress_cb(95.0, "Membuat thumbnail preview...")
    thumb_path = extract_thumbnail(video_path, project_dir / "thumbnail.jpg")

    return {
        "title": meta["title"],
        "channel_name": meta["channel_name"],
        "video_path": str(video_path),
        "audio_path": str(audio_path),
        "thumbnail_path": str(thumb_path) if thumb_path else None,
        "duration": info["duration"] or meta["duration"],
        "width": info["width"],
        "height": info["height"],
        "heatmap": heatmap,
    }
