import json
import subprocess
import uuid
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Body, File, HTTPException, UploadFile
from fastapi.responses import FileResponse

from app.config import get_project_audio_dir, get_project_export_dir
from app.db import DEFAULT_REFRAME_CONFIG, get_all_settings, get_conn, utc_now
from app.jobs import job_manager
from app.routes.projects import _serialize_clip
from app.schemas import (
    BatchRenderRequest,
    CreateClipRequest,
    GenerateTTSRequest,
    RenderClipRequest,
    UpdateClipRequest,
)
from app.services.renderer import render_clip
from app.services.tts_audio import (
    generate_elevenlabs_tts,
    probe_audio_duration,
    run_edge_tts_sync,
)

router = APIRouter(prefix="/api/clips", tags=["clips"])


def _get_clip_or_404(clip_id: str) -> dict[str, Any]:
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM clips WHERE id = ?", (clip_id,)).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Klip tidak ditemukan")
    return dict(row)


@router.post("/project/{project_id}")
def create_clip(project_id: str, req: CreateClipRequest):
    if req.end_time <= req.start_time + 1.0:
        raise HTTPException(status_code=400, detail="Durasi klip minimal 1 detik.")
    clip_id = str(uuid.uuid4())
    now = utc_now()
    reframe_json = req.reframe.model_dump_json() if req.reframe else json.dumps(DEFAULT_REFRAME_CONFIG)
    with get_conn() as conn:
        proj = conn.execute("SELECT id FROM projects WHERE id = ?", (project_id,)).fetchone()
        if not proj:
            raise HTTPException(status_code=404, detail="Project tidak ditemukan")
        conn.execute(
            """
            INSERT INTO clips (
                id, project_id, title, reason, hook_text, start_time, end_time,
                viral_score, reframe_json, selected, created_at, updated_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, 80, ?, 1, ?, ?)
            """,
            (
                clip_id,
                project_id,
                req.title.strip() or "Klip Baru",
                req.reason,
                req.hook_text,
                round(req.start_time, 2),
                round(req.end_time, 2),
                reframe_json,
                now,
                now,
            ),
        )
        row = conn.execute("SELECT * FROM clips WHERE id = ?", (clip_id,)).fetchone()
    return _serialize_clip(row)


@router.patch("/{clip_id}")
def update_clip(clip_id: str, req: UpdateClipRequest):
    _get_clip_or_404(clip_id)
    fields: list[str] = []
    values: list[Any] = []

    simple_map = {
        "title": req.title,
        "reason": req.reason,
        "hook_text": req.hook_text,
        "start_time": round(req.start_time, 2) if req.start_time is not None else None,
        "end_time": round(req.end_time, 2) if req.end_time is not None else None,
        "ext_audio_offset": req.ext_audio_offset,
        "ext_audio_volume": req.ext_audio_volume,
        "orig_audio_volume": req.orig_audio_volume,
        "ext_audio_script": req.ext_audio_script,
        "ext_audio_voice": req.ext_audio_voice,
        "ducking_level": req.ducking_level,
        "bgm_volume": req.bgm_volume,
        "caption_text": req.caption_text,
        "post_url": req.post_url,
        "post_views": req.post_views,
        "claim_status": req.claim_status,
    }
    for col, val in simple_map.items():
        if val is not None:
            fields.append(f"{col} = ?")
            values.append(val)

    if req.auto_ducking is not None:
        fields.append("auto_ducking = ?")
        values.append(1 if req.auto_ducking else 0)
    if req.selected is not None:
        fields.append("selected = ?")
        values.append(1 if req.selected else 0)
    if req.reframe is not None:
        fields.append("reframe_json = ?")
        values.append(req.reframe.model_dump_json())
    if req.editor_config is not None:
        fields.append("editor_json = ?")
        values.append(req.editor_config.model_dump_json())

    if fields:
        fields.append("updated_at = ?")
        values.append(utc_now())
        values.append(clip_id)
        with get_conn() as conn:
            conn.execute(f"UPDATE clips SET {', '.join(fields)} WHERE id = ?", values)

    with get_conn() as conn:
        row = conn.execute("SELECT * FROM clips WHERE id = ?", (clip_id,)).fetchone()
    return _serialize_clip(row)


@router.delete("/{clip_id}")
def delete_clip(clip_id: str):
    _get_clip_or_404(clip_id)
    with get_conn() as conn:
        conn.execute("DELETE FROM clips WHERE id = ?", (clip_id,))
    return {"ok": True}


@router.post("/{clip_id}/external-audio/upload")
async def upload_external_audio(clip_id: str, file: UploadFile = File(...)):
    clip = _get_clip_or_404(clip_id)
    audio_dir = get_project_audio_dir(clip["project_id"])
    ext = Path(file.filename or "audio.mp3").suffix.lower() or ".mp3"
    if ext not in {".mp3", ".wav", ".m4a", ".ogg", ".aac", ".flac"}:
        raise HTTPException(status_code=400, detail="Format audio harus MP3, WAV, M4A, OGG, AAC, atau FLAC.")

    out_path = audio_dir / f"{clip_id}_upload{ext}"
    with out_path.open("wb") as f:
        while chunk := await file.read(512 * 1024):
            f.write(chunk)

    dur = probe_audio_duration(out_path)
    with get_conn() as conn:
        conn.execute(
            """
            UPDATE clips
            SET ext_audio_path=?, ext_audio_source='upload', updated_at=?
            WHERE id=?
            """,
            (str(out_path), utc_now(), clip_id),
        )
        row = conn.execute("SELECT * FROM clips WHERE id = ?", (clip_id,)).fetchone()
    serialized = _serialize_clip(row)
    serialized["ext_audio_duration"] = dur
    return serialized


@router.post("/{clip_id}/external-audio/tts")
def generate_external_audio_tts(clip_id: str, req: GenerateTTSRequest):
    clip = _get_clip_or_404(clip_id)
    settings = get_all_settings()
    audio_dir = get_project_audio_dir(clip["project_id"])
    out_path = audio_dir / f"{clip_id}_{req.provider}.mp3"

    try:
        if req.provider == "elevenlabs":
            api_key = settings.get("elevenlabs_api_key", "")
            voice_id = req.voice_id or settings.get("elevenlabs_default_voice", "21m00Tcm4TlvDq8ikWAM")
            res = generate_elevenlabs_tts(
                api_key=api_key,
                text=req.text,
                out_path=out_path,
                voice_id=voice_id,
                stability=req.stability,
                similarity_boost=req.similarity_boost,
            )
        else:
            voice = req.voice_id or settings.get("edge_tts_default_voice", "id-ID-ArdiNeural")
            res = run_edge_tts_sync(text=req.text, out_path=out_path, voice=voice, rate=req.rate)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    with get_conn() as conn:
        conn.execute(
            """
            UPDATE clips
            SET ext_audio_path=?, ext_audio_source=?, ext_audio_script=?, ext_audio_voice=?, updated_at=?
            WHERE id=?
            """,
            (str(out_path), req.provider, req.text.strip(), res["voice"], utc_now(), clip_id),
        )
        row = conn.execute("SELECT * FROM clips WHERE id = ?", (clip_id,)).fetchone()
    serialized = _serialize_clip(row)
    serialized["ext_audio_duration"] = res["duration"]
    return serialized


@router.delete("/{clip_id}/external-audio")
def clear_external_audio(clip_id: str):
    clip = _get_clip_or_404(clip_id)
    if clip.get("ext_audio_path"):
        p = Path(clip["ext_audio_path"])
        if p.exists():
            try:
                p.unlink()
            except Exception:
                pass
    with get_conn() as conn:
        conn.execute(
            """
            UPDATE clips
            SET ext_audio_path=NULL, ext_audio_source='none', updated_at=?
            WHERE id=?
            """,
            (utc_now(), clip_id),
        )
        row = conn.execute("SELECT * FROM clips WHERE id = ?", (clip_id,)).fetchone()
    return _serialize_clip(row)


@router.post("/{clip_id}/bgm/upload")
async def upload_clip_bgm(clip_id: str, file: UploadFile = File(...)):
    clip = _get_clip_or_404(clip_id)
    audio_dir = get_project_audio_dir(clip["project_id"])
    ext = Path(file.filename or "bgm.mp3").suffix.lower() or ".mp3"
    if ext not in {".mp3", ".wav", ".m4a", ".ogg", ".aac", ".flac"}:
        raise HTTPException(status_code=400, detail="Format backsound harus MP3, WAV, M4A, OGG, AAC, atau FLAC.")

    out_path = audio_dir / f"{clip_id}_bgm{ext}"
    with out_path.open("wb") as f:
        while chunk := await file.read(512 * 1024):
            f.write(chunk)

    with get_conn() as conn:
        conn.execute(
            "UPDATE clips SET bgm_path=?, updated_at=? WHERE id=?",
            (str(out_path), utc_now(), clip_id),
        )
        row = conn.execute("SELECT * FROM clips WHERE id = ?", (clip_id,)).fetchone()
    return _serialize_clip(row)


@router.delete("/{clip_id}/bgm")
def clear_clip_bgm(clip_id: str):
    clip = _get_clip_or_404(clip_id)
    if clip.get("bgm_path"):
        p = Path(clip["bgm_path"])
        if p.exists():
            try:
                p.unlink()
            except Exception:
                pass
    with get_conn() as conn:
        conn.execute(
            "UPDATE clips SET bgm_path=NULL, updated_at=? WHERE id=?",
            (utc_now(), clip_id),
        )
        row = conn.execute("SELECT * FROM clips WHERE id = ?", (clip_id,)).fetchone()
    return _serialize_clip(row)


def _render_single_clip_internal(clip_id: str) -> str:
    with get_conn() as conn:
        clip_row = conn.execute("SELECT * FROM clips WHERE id = ?", (clip_id,)).fetchone()
        if not clip_row:
            raise ValueError("Klip tidak ditemukan")
        clip = dict(clip_row)
        proj_row = conn.execute("SELECT * FROM projects WHERE id = ?", (clip["project_id"],)).fetchone()
        if not proj_row or not proj_row["video_path"]:
            raise ValueError("Video sumber tidak ditemukan")
        proj = dict(proj_row)
        segs_rows = conn.execute(
            "SELECT start_time, end_time, text, words_json FROM transcript_segments WHERE project_id = ? ORDER BY start_time ASC",
            (clip["project_id"],),
        ).fetchall()
        conn.execute(
            "UPDATE clips SET export_status='rendering', export_error=NULL, updated_at=? WHERE id=?",
            (utc_now(), clip_id),
        )

    segments = [
        {
            "start_time": s["start_time"],
            "end_time": s["end_time"],
            "text": s["text"],
            "words": json.loads(s["words_json"]) if s["words_json"] else [],
        }
        for s in segs_rows
    ]
    settings = get_all_settings()
    use_nvenc = settings.get("use_nvenc", "true").lower() == "true"
    export_dir = get_project_export_dir(clip["project_id"])
    wm_path = Path(proj["watermark_path"]) if proj.get("watermark_path") else None
    wm_config = (
        json.loads(proj["watermark_config_json"]) if proj.get("watermark_config_json") else None
    )

    prev_export_path = clip.get("export_path")

    try:
        out_path = render_clip(
            source_video=Path(proj["video_path"]),
            src_w=int(proj.get("width") or 1920),
            src_h=int(proj.get("height") or 1080),
            clip=clip,
            transcript_segments=segments,
            export_dir=export_dir,
            use_nvenc=use_nvenc,
            watermark_path=wm_path,
            watermark_config=wm_config,
        )
        # Clean up stale previous export file if renamed (e.g. title changed)
        if prev_export_path:
            prev_p = Path(prev_export_path)
            if prev_p.exists() and prev_p.resolve() != out_path.resolve():
                try:
                    prev_p.unlink()
                except Exception:
                    pass
        with get_conn() as conn:
            conn.execute(
                "UPDATE clips SET export_path=?, export_status='done', export_error=NULL, updated_at=? WHERE id=?",
                (str(out_path), utc_now(), clip_id),
            )
        return str(out_path)
    except Exception as exc:
        with get_conn() as conn:
            conn.execute(
                "UPDATE clips SET export_status='error', export_error=?, updated_at=? WHERE id=?",
                (str(exc), utc_now(), clip_id),
            )
        raise


@router.post("/{clip_id}/render")
def render_single_clip(clip_id: str, req: RenderClipRequest | None = Body(default=None)):
    clip = _get_clip_or_404(clip_id)

    # Atomically persist any latest trim/reframe settings sent with the render request
    fields: list[str] = ["export_status = 'rendering'", "export_error = NULL"]
    values: list[Any] = []
    if req is not None:
        if req.title is not None:
            fields.append("title = ?")
            values.append(req.title.strip() or clip["title"])
        if req.start_time is not None:
            fields.append("start_time = ?")
            values.append(round(req.start_time, 2))
        if req.end_time is not None:
            fields.append("end_time = ?")
            values.append(round(req.end_time, 2))
        if req.reframe is not None:
            fields.append("reframe_json = ?")
            values.append(req.reframe.model_dump_json())
        if req.editor_config is not None:
            fields.append("editor_json = ?")
            values.append(req.editor_config.model_dump_json())

    fields.append("updated_at = ?")
    values.append(utc_now())
    values.append(clip_id)
    with get_conn() as conn:
        conn.execute(f"UPDATE clips SET {', '.join(fields)} WHERE id = ?", values)
        refreshed = conn.execute("SELECT title, project_id FROM clips WHERE id = ?", (clip_id,)).fetchone()
    clip_title = refreshed["title"] if refreshed else clip["title"]
    project_id = refreshed["project_id"] if refreshed else clip["project_id"]

    def task(progress_cb):
        progress_cb(20.0, f"Merender klip 9:16: {clip_title[:40]}...")
        out = _render_single_clip_internal(clip_id)
        progress_cb(100.0, "Render klip selesai!")
        return {"clip_id": clip_id, "export_path": out}

    job = job_manager.create_and_run(project_id, "render", task)
    return {"job": job.to_dict()}


@router.post("/project/{project_id}/batch-render")
def batch_render_clips(project_id: str, req: BatchRenderRequest):
    with get_conn() as conn:
        if req.clip_ids:
            placeholders = ",".join("?" for _ in req.clip_ids)
            rows = conn.execute(
                f"SELECT id, title, reframe_json FROM clips WHERE project_id = ? AND id IN ({placeholders}) ORDER BY start_time ASC",
                [project_id, *req.clip_ids],
            ).fetchall()
        else:
            rows = conn.execute(
                "SELECT id, title, reframe_json FROM clips WHERE project_id = ? AND selected = 1 ORDER BY start_time ASC",
                (project_id,),
            ).fetchall()

        targets = [dict(r) for r in rows]
        if not targets:
            raise HTTPException(status_code=400, detail="Tidak ada klip yang dipilih untuk di-render.")

        # Atomically sync active layout to all target clips if requested
        if req.apply_reframe is not None:
            base_cfg = req.apply_reframe.model_dump()
            now = utc_now()
            for t in targets:
                try:
                    existing = json.loads(t["reframe_json"]) if t.get("reframe_json") else {}
                except Exception:
                    existing = {}
                merged = dict(base_cfg)
                if req.source_clip_id and t["id"] == req.source_clip_id:
                    merged["hook_banner_text"] = str(base_cfg.get("hook_banner_text") or "")
                else:
                    merged["hook_banner_text"] = str(existing.get("hook_banner_text") or "")
                conn.execute(
                    "UPDATE clips SET reframe_json=?, updated_at=? WHERE id=?",
                    (json.dumps(merged), now, t["id"]),
                )

    def task(progress_cb):
        done = 0
        failed: list[str] = []
        total = len(targets)
        for idx, t in enumerate(targets, start=1):
            pct = ((idx - 1) / total) * 100.0
            progress_cb(pct, f"Batch render ({idx}/{total}): {t['title'][:36]}...")
            try:
                _render_single_clip_internal(t["id"])
                done += 1
            except Exception as exc:
                failed.append(f"{t['title']}: {exc}")
        return {
            "total": total,
            "done": done,
            "failed": failed,
            "export_dir": str(get_project_export_dir(project_id)),
        }

    job = job_manager.create_and_run(project_id, "batch_render", task)
    return {"job": job.to_dict(), "count": len(targets)}


@router.get("/{clip_id}/download")
def download_exported_clip(clip_id: str):
    clip = _get_clip_or_404(clip_id)
    export_path = clip.get("export_path")
    if not export_path or not Path(export_path).exists():
        raise HTTPException(status_code=404, detail="Klip belum di-render.")
    p = Path(export_path)
    return FileResponse(str(p), media_type="video/mp4", filename=p.name)


@router.post("/project/{project_id}/open-exports")
def open_exports_folder(project_id: str):
    export_dir = get_project_export_dir(project_id)
    try:
        subprocess.Popen(["explorer", str(export_dir)])
    except Exception:
        pass
    return {"path": str(export_dir)}
