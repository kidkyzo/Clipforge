import shutil
import subprocess

from fastapi import APIRouter, HTTPException

from app.db import get_all_settings, update_settings
from app.schemas import UpdateSettingsRequest
from app.services.transcriber import detect_cuda_available
from app.services.tts_audio import EDGE_TTS_VOICES, list_elevenlabs_voices

router = APIRouter(prefix="/api/settings", tags=["settings"])


def _detect_nvenc() -> bool:
    try:
        res = subprocess.run(
            ["ffmpeg", "-hide_banner", "-encoders"],
            capture_output=True,
            text=True,
            check=False,
        )
        return "h264_nvenc" in (res.stdout + res.stderr)
    except Exception:
        return False


def _detect_gpu_name() -> str | None:
    try:
        res = subprocess.run(
            ["nvidia-smi", "--query-gpu=name", "--format=csv,noheader"],
            capture_output=True,
            text=True,
            check=False,
        )
        if res.returncode == 0 and res.stdout.strip():
            return res.stdout.strip().splitlines()[0]
    except Exception:
        pass
    return None


@router.get("")
def get_settings():
    return get_all_settings()


@router.put("")
def save_settings(req: UpdateSettingsRequest):
    return update_settings(req.settings)


@router.get("/system")
def get_system_info():
    return {
        "gpu_name": _detect_gpu_name(),
        "cuda_available": detect_cuda_available(),
        "nvenc_available": _detect_nvenc(),
        "ffmpeg_available": shutil.which("ffmpeg") is not None,
        "ytdlp_available": shutil.which("yt-dlp") is not None,
    }


@router.get("/voices/edge")
def get_edge_voices():
    return EDGE_TTS_VOICES


@router.get("/voices/elevenlabs")
def get_elevenlabs_voices():
    settings = get_all_settings()
    api_key = settings.get("elevenlabs_api_key", "")
    if not api_key.strip():
        return {"configured": False, "voices": []}
    try:
        voices = list_elevenlabs_voices(api_key)
        return {"configured": True, "voices": voices}
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Gagal memuat voice ElevenLabs: {exc}")
