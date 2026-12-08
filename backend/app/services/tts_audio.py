import asyncio
import subprocess
from pathlib import Path
from typing import Any

import edge_tts
import httpx

EDGE_TTS_VOICES = [
    {"id": "id-ID-ArdiNeural", "name": "Ardi (Indonesia - Pria, Tegas/Narator)", "lang": "id-ID"},
    {"id": "id-ID-GadisNeural", "name": "Gadis (Indonesia - Wanita, Natural)", "lang": "id-ID"},
    {"id": "en-US-GuyNeural", "name": "Guy (English US - Male, Energetic)", "lang": "en-US"},
    {"id": "en-US-AndrewNeural", "name": "Andrew (English US - Male, Storyteller)", "lang": "en-US"},
    {"id": "en-US-JennyNeural", "name": "Jenny (English US - Female, Warm)", "lang": "en-US"},
    {"id": "en-GB-RyanNeural", "name": "Ryan (English UK - Male)", "lang": "en-GB"},
]


def probe_audio_duration(audio_path: Path) -> float:
    cmd = [
        "ffprobe",
        "-v",
        "error",
        "-show_entries",
        "format=duration",
        "-of",
        "default=noprint_wrappers=1:nokey=1",
        str(audio_path),
    ]
    res = subprocess.run(cmd, capture_output=True, text=True, check=False)
    try:
        return round(float(res.stdout.strip()), 2)
    except Exception:
        return 0.0


async def generate_edge_tts(
    text: str,
    out_path: Path,
    voice: str = "id-ID-ArdiNeural",
    rate: str = "+0%",
) -> dict[str, Any]:
    if not text.strip():
        raise ValueError("Teks narasi tidak boleh kosong.")
    communicate = edge_tts.Communicate(text=text.strip(), voice=voice, rate=rate)
    await communicate.save(str(out_path))
    return {
        "path": str(out_path),
        "duration": probe_audio_duration(out_path),
        "provider": "edge_tts",
        "voice": voice,
    }


def list_elevenlabs_voices(api_key: str) -> list[dict[str, str]]:
    if not api_key.strip():
        return []
    resp = httpx.get(
        "https://api.elevenlabs.io/v1/voices",
        headers={"xi-api-key": api_key.strip()},
        timeout=20.0,
    )
    resp.raise_for_status()
    data = resp.json()
    return [
        {
            "id": v["voice_id"],
            "name": f"{v['name']} ({v.get('category', 'voice')})",
            "preview_url": v.get("preview_url") or "",
        }
        for v in data.get("voices", [])
    ]


def generate_elevenlabs_tts(
    api_key: str,
    text: str,
    out_path: Path,
    voice_id: str = "21m00Tcm4TlvDq8ikWAM",
    stability: float = 0.5,
    similarity_boost: float = 0.75,
) -> dict[str, Any]:
    if not api_key.strip():
        raise ValueError("ElevenLabs API Key belum diisi di menu Settings.")
    if not text.strip():
        raise ValueError("Teks narasi tidak boleh kosong.")

    url = f"https://api.elevenlabs.io/v1/text-to-speech/{voice_id}"
    resp = httpx.post(
        url,
        headers={
            "xi-api-key": api_key.strip(),
            "Content-Type": "application/json",
            "Accept": "audio/mpeg",
        },
        json={
            "text": text.strip(),
            "model_id": "eleven_multilingual_v2",
            "voice_settings": {
                "stability": stability,
                "similarity_boost": similarity_boost,
            },
        },
        timeout=60.0,
    )
    if resp.status_code != 200:
        raise RuntimeError(f"ElevenLabs API error ({resp.status_code}): {resp.text[:300]}")

    out_path.write_bytes(resp.content)
    return {
        "path": str(out_path),
        "duration": probe_audio_duration(out_path),
        "provider": "elevenlabs",
        "voice": voice_id,
    }


def run_edge_tts_sync(text: str, out_path: Path, voice: str, rate: str = "+0%") -> dict[str, Any]:
    return asyncio.run(generate_edge_tts(text, out_path, voice, rate))
