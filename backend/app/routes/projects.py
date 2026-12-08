import json
import shutil
import uuid
from pathlib import Path
from typing import Any

from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from fastapi.responses import PlainTextResponse

from app.config import STORAGE_DIR, get_project_dir
from app.db import (
    DEFAULT_REFRAME_CONFIG,
    DEFAULT_WATERMARK_CONFIG,
    get_all_settings,
    get_conn,
    utc_now,
)
from app.jobs import job_manager
from app.schemas import (
    AnalyzeRequest,
    CreateYoutubeProjectRequest,
    ReframeConfig,
    TranscribeRequest,
    TranscriptSegmentUpdate,
    UpdateCampaignRequest,
)
from app.services.analyzer import run_hybrid_analysis
from app.services.downloader import (
    download_youtube_video,
    extract_audio_wav,
    extract_thumbnail,
    probe_media,
)
from app.services.transcriber import build_srt, transcribe_audio

router = APIRouter(prefix="/api/projects", tags=["projects"])


def _to_media_url(path_str: str | None) -> str | None:
    if not path_str:
        return None
    try:
        rel = Path(path_str).resolve().relative_to(STORAGE_DIR.resolve())
        return "/storage/" + rel.as_posix()
    except Exception:
        return None


def _serialize_project(row: Any, include_details: bool = False) -> dict[str, Any]:
    d = dict(row)
    d["video_url"] = _to_media_url(d.get("video_path"))
    d["audio_url"] = _to_media_url(d.get("audio_path"))
    d["thumbnail_url"] = _to_media_url(d.get("thumbnail_path"))
    d["watermark_url"] = _to_media_url(d.get("watermark_path"))
    d["watermark_config"] = (
        {**DEFAULT_WATERMARK_CONFIG, **json.loads(d["watermark_config_json"])}
        if d.get("watermark_config_json")
        else dict(DEFAULT_WATERMARK_CONFIG)
    )
    d.pop("watermark_config_json", None)
    d["heatmap"] = json.loads(d["heatmap_json"]) if d.get("heatmap_json") else []
    d["audio_peaks"] = json.loads(d["audio_peaks_json"]) if d.get("audio_peaks_json") else []
    d.pop("heatmap_json", None)
    d.pop("audio_peaks_json", None)
    if not include_details:
        d.pop("heatmap", None)
        d.pop("audio_peaks", None)
    return d


def _serialize_clip(row: Any) -> dict[str, Any]:
    d = dict(row)
    raw_ref = json.loads(d["reframe_json"]) if d.get("reframe_json") else {}
    d["reframe"] = {**DEFAULT_REFRAME_CONFIG, **raw_ref}
    d.pop("reframe_json", None)
    d["editor_config"] = json.loads(d["editor_json"]) if d.get("editor_json") else None
    d.pop("editor_json", None)
    d["ext_audio_url"] = _to_media_url(d.get("ext_audio_path"))
    d["bgm_url"] = _to_media_url(d.get("bgm_path"))
    d["export_url"] = _to_media_url(d.get("export_path"))
    export_mtime = 0
    if d.get("export_path"):
        ep = Path(d["export_path"])
        if ep.exists():
            try:
                export_mtime = int(ep.stat().st_mtime * 1000)
            except Exception:
                export_mtime = 0
    d["export_mtime"] = export_mtime
    d["auto_ducking"] = bool(d.get("auto_ducking", 1))
    d["selected"] = bool(d.get("selected", 1))
    return d


@router.get("")
def list_projects():
    with get_conn() as conn:
        rows = conn.execute(
            """
            SELECT p.*,
                (SELECT COUNT(*) FROM clips c WHERE c.project_id = p.id) AS clip_count,
                (SELECT COUNT(*) FROM clips c WHERE c.project_id = p.id AND c.export_status = 'done') AS exported_count,
                (SELECT COUNT(*) FROM transcript_segments t WHERE t.project_id = p.id) AS transcript_count
            FROM projects p
            ORDER BY p.created_at DESC
            """
        ).fetchall()
    return [_serialize_project(r) for r in rows]


@router.get("/{project_id}")
def get_project(project_id: str):
    project_jobs = job_manager.list_for_project(project_id)
    has_active_job = any(j.get("status") in ("queued", "running") for j in project_jobs)

    with get_conn() as conn:
        row = conn.execute("SELECT * FROM projects WHERE id = ?", (project_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Project tidak ditemukan")

        # Self-heal any orphaned 'rendering' clips left over from a server restart/reload
        if not has_active_job:
            stuck = conn.execute(
                "SELECT id, export_path FROM clips WHERE project_id = ? AND export_status = 'rendering'",
                (project_id,),
            ).fetchall()
            for sc in stuck:
                ep = sc["export_path"]
                healed = "done" if (ep and Path(ep).exists()) else "idle"
                conn.execute(
                    "UPDATE clips SET export_status = ?, updated_at = ? WHERE id = ?",
                    (healed, utc_now(), sc["id"]),
                )

        segs = conn.execute(
            "SELECT id, segment_index, start_time, end_time, text, words_json FROM transcript_segments WHERE project_id = ? ORDER BY start_time ASC",
            (project_id,),
        ).fetchall()
        clips = conn.execute(
            "SELECT * FROM clips WHERE project_id = ? ORDER BY start_time ASC",
            (project_id,),
        ).fetchall()

    proj = _serialize_project(row, include_details=True)
    proj["transcript"] = [
        {
            "id": s["id"],
            "segment_index": s["segment_index"],
            "start_time": s["start_time"],
            "end_time": s["end_time"],
            "text": s["text"],
            "words": json.loads(s["words_json"]) if s["words_json"] else [],
        }
        for s in segs
    ]
    proj["clips"] = [_serialize_clip(c) for c in clips]
    proj["jobs"] = job_manager.list_for_project(project_id)
    return proj


@router.delete("/{project_id}")
def delete_project(project_id: str):
    with get_conn() as conn:
        row = conn.execute("SELECT id FROM projects WHERE id = ?", (project_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Project tidak ditemukan")
        conn.execute("DELETE FROM projects WHERE id = ?", (project_id,))
    proj_dir = get_project_dir(project_id)
    if proj_dir.exists():
        shutil.rmtree(proj_dir, ignore_errors=True)
    return {"ok": True}


@router.post("/youtube")
def create_youtube_project(req: CreateYoutubeProjectRequest):
    if not req.url.strip():
        raise HTTPException(status_code=400, detail="URL YouTube wajib diisi")

    project_id = str(uuid.uuid4())
    now = utc_now()
    initial_title = (req.title or "").strip() or "Mengambil video YouTube..."

    with get_conn() as conn:
        conn.execute(
            """
            INSERT INTO projects (id, title, source_type, source_url, status, created_at, updated_at)
            VALUES (?, ?, 'youtube', ?, 'downloading', ?, ?)
            """,
            (project_id, initial_title, req.url.strip(), now, now),
        )

    def task(progress_cb):
        proj_dir = get_project_dir(project_id)
        settings = get_all_settings()
        try:
            res = download_youtube_video(
                url=req.url.strip(),
                project_dir=proj_dir,
                start_time=req.start_time,
                end_time=req.end_time,
                max_height=req.max_height,
                cookies_browser=settings.get("ytdlp_cookies_browser", "none"),
                progress_cb=progress_cb,
            )
            final_title = (req.title or "").strip() or res["title"]
            with get_conn() as conn:
                conn.execute(
                    """
                    UPDATE projects
                    SET title=?, channel_name=?, video_path=?, audio_path=?, thumbnail_path=?,
                        duration=?, width=?, height=?, heatmap_json=?, status='downloaded',
                        error_message=NULL, updated_at=?
                    WHERE id=?
                    """,
                    (
                        final_title,
                        res["channel_name"],
                        res["video_path"],
                        res["audio_path"],
                        res["thumbnail_path"],
                        res["duration"],
                        res["width"],
                        res["height"],
                        json.dumps(res["heatmap"]),
                        utc_now(),
                        project_id,
                    ),
                )
            return {"project_id": project_id, "title": final_title}
        except Exception as exc:
            with get_conn() as conn:
                conn.execute(
                    "UPDATE projects SET status='error', error_message=?, updated_at=? WHERE id=?",
                    (str(exc), utc_now(), project_id),
                )
            raise

    job = job_manager.create_and_run(project_id, "download", task)
    return {"project_id": project_id, "job": job.to_dict()}


@router.post("/{project_id}/retry-download")
def retry_youtube_download(project_id: str):
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM projects WHERE id = ?", (project_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Project tidak ditemukan")
        if row["source_type"] != "youtube" or not row["source_url"]:
            raise HTTPException(status_code=400, detail="Project ini bukan dari link YouTube.")
        source_url = row["source_url"]
        current_title = row["title"]
        conn.execute(
            "UPDATE projects SET status='downloading', error_message=NULL, updated_at=? WHERE id=?",
            (utc_now(), project_id),
        )

    def task(progress_cb):
        proj_dir = get_project_dir(project_id)
        settings = get_all_settings()
        try:
            res = download_youtube_video(
                url=source_url,
                project_dir=proj_dir,
                cookies_browser=settings.get("ytdlp_cookies_browser", "none"),
                progress_cb=progress_cb,
            )
            final_title = (
                current_title
                if current_title and current_title != "Mengambil video YouTube..."
                else res["title"]
            )
            with get_conn() as conn:
                conn.execute(
                    """
                    UPDATE projects
                    SET title=?, channel_name=?, video_path=?, audio_path=?, thumbnail_path=?,
                        duration=?, width=?, height=?, heatmap_json=?, status='downloaded',
                        error_message=NULL, updated_at=?
                    WHERE id=?
                    """,
                    (
                        final_title,
                        res["channel_name"],
                        res["video_path"],
                        res["audio_path"],
                        res["thumbnail_path"],
                        res["duration"],
                        res["width"],
                        res["height"],
                        json.dumps(res["heatmap"]),
                        utc_now(),
                        project_id,
                    ),
                )
            return {"project_id": project_id, "title": final_title}
        except Exception as exc:
            with get_conn() as conn:
                conn.execute(
                    "UPDATE projects SET status='error', error_message=?, updated_at=? WHERE id=?",
                    (str(exc), utc_now(), project_id),
                )
            raise

    job = job_manager.create_and_run(project_id, "download", task)
    return {"project_id": project_id, "job": job.to_dict()}


@router.post("/upload")
async def create_upload_project(
    file: UploadFile = File(...),
    title: str = Form(""),
):
    project_id = str(uuid.uuid4())
    proj_dir = get_project_dir(project_id)
    ext = Path(file.filename or "video.mp4").suffix.lower() or ".mp4"
    video_path = proj_dir / f"source{ext}"

    with video_path.open("wb") as f:
        while chunk := await file.read(1024 * 1024):
            f.write(chunk)

    final_title = title.strip() or Path(file.filename or "Video Upload").stem
    now = utc_now()

    with get_conn() as conn:
        conn.execute(
            """
            INSERT INTO projects (id, title, source_type, video_path, status, created_at, updated_at)
            VALUES (?, ?, 'upload', ?, 'downloading', ?, ?)
            """,
            (project_id, final_title, str(video_path), now, now),
        )

    def task(progress_cb):
        try:
            progress_cb(25.0, "Membaca informasi video (ffprobe)...")
            info = probe_media(video_path)
            audio_path = proj_dir / "audio.wav"
            extract_audio_wav(video_path, audio_path, progress_cb)
            progress_cb(94.0, "Membuat thumbnail preview...")
            thumb = extract_thumbnail(video_path, proj_dir / "thumbnail.jpg")
            with get_conn() as conn:
                conn.execute(
                    """
                    UPDATE projects
                    SET audio_path=?, thumbnail_path=?, duration=?, width=?, height=?,
                        status='downloaded', error_message=NULL, updated_at=?
                    WHERE id=?
                    """,
                    (
                        str(audio_path),
                        str(thumb) if thumb else None,
                        info["duration"],
                        info["width"],
                        info["height"],
                        utc_now(),
                        project_id,
                    ),
                )
            return {"project_id": project_id}
        except Exception as exc:
            with get_conn() as conn:
                conn.execute(
                    "UPDATE projects SET status='error', error_message=?, updated_at=? WHERE id=?",
                    (str(exc), utc_now(), project_id),
                )
            raise

    job = job_manager.create_and_run(project_id, "download", task)
    return {"project_id": project_id, "job": job.to_dict()}


@router.post("/{project_id}/transcribe")
def start_transcribe(project_id: str, req: TranscribeRequest):
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM projects WHERE id = ?", (project_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Project tidak ditemukan")
        if not row["audio_path"] or not Path(row["audio_path"]).exists():
            raise HTTPException(status_code=400, detail="Audio belum tersedia. Tunggu download selesai.")
        audio_path = Path(row["audio_path"])
        duration = float(row["duration"] or 0.0)
        conn.execute(
            "UPDATE projects SET status='transcribing', error_message=NULL, updated_at=? WHERE id=?",
            (utc_now(), project_id),
        )

    settings = get_all_settings()
    model_size = req.model_size or settings.get("whisper_model", "small")
    language = req.language or settings.get("whisper_language", "auto")
    prefer_gpu = settings.get("use_gpu", "true").lower() == "true"

    def task(progress_cb):
        try:
            res = transcribe_audio(
                audio_path=audio_path,
                model_size=model_size,
                language=language,
                prefer_gpu=prefer_gpu,
                total_duration=duration,
                progress_cb=progress_cb,
            )
            with get_conn() as conn:
                conn.execute("DELETE FROM transcript_segments WHERE project_id = ?", (project_id,))
                for seg in res["segments"]:
                    conn.execute(
                        """
                        INSERT INTO transcript_segments (project_id, segment_index, start_time, end_time, text, words_json)
                        VALUES (?, ?, ?, ?, ?, ?)
                        """,
                        (
                            project_id,
                            seg["segment_index"],
                            seg["start_time"],
                            seg["end_time"],
                            seg["text"],
                            json.dumps(seg["words"]),
                        ),
                    )
                conn.execute(
                    "UPDATE projects SET status='transcribed', updated_at=? WHERE id=?",
                    (utc_now(), project_id),
                )
            return {
                "segments_count": len(res["segments"]),
                "device": res["device"],
                "language": res["language"],
            }
        except Exception as exc:
            with get_conn() as conn:
                conn.execute(
                    "UPDATE projects SET status='error', error_message=?, updated_at=? WHERE id=?",
                    (str(exc), utc_now(), project_id),
                )
            raise

    job = job_manager.create_and_run(project_id, "transcribe", task)
    return {"job": job.to_dict()}


@router.post("/{project_id}/analyze")
def start_analyze(project_id: str, req: AnalyzeRequest):
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM projects WHERE id = ?", (project_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Project tidak ditemukan")
        if not row["audio_path"] or not Path(row["audio_path"]).exists():
            raise HTTPException(status_code=400, detail="Audio belum tersedia.")
        audio_path = Path(row["audio_path"])
        heatmap = json.loads(row["heatmap_json"]) if row["heatmap_json"] else []
        campaign_brief = row["campaign_brief"] or ""
        campaign_hashtags = row["campaign_hashtags"] or ""
        segs_rows = conn.execute(
            "SELECT start_time, end_time, text FROM transcript_segments WHERE project_id = ? ORDER BY start_time ASC",
            (project_id,),
        ).fetchall()
        segments = [dict(s) for s in segs_rows]
        if not segments:
            raise HTTPException(
                status_code=400,
                detail="Jalankan '1. Video-to-Text' terlebih dahulu agar Auto-Clipper dapat memotong berdasarkan transkrip & hook market!",
            )
        conn.execute(
            "UPDATE projects SET status='analyzing', error_message=NULL, updated_at=? WHERE id=?",
            (utc_now(), project_id),
        )

    settings = get_all_settings()

    def task(progress_cb):
        try:
            res = run_hybrid_analysis(
                wav_path=audio_path,
                segments=segments,
                heatmap=heatmap,
                settings=settings,
                max_clips=req.max_clips,
                min_duration=req.min_duration,
                max_duration=req.max_duration,
                market_style=req.market_style,
                focus_keywords=req.focus_keywords,
                campaign_brief=campaign_brief,
                campaign_hashtags=campaign_hashtags,
                use_llm=req.use_llm,
                progress_cb=progress_cb,
            )
            now = utc_now()
            initial_reframe = dict(DEFAULT_REFRAME_CONFIG)
            initial_reframe["mode"] = "split_screen" if req.market_style == "gaming" else "center"
            with get_conn() as conn:
                conn.execute("DELETE FROM clips WHERE project_id = ?", (project_id,))
                for c in res["clips"]:
                    conn.execute(
                        """
                        INSERT INTO clips (
                            id, project_id, title, reason, hook_text, category, caption_text,
                            safety_status, safety_notes,
                            start_time, end_time,
                            viral_score, audio_hype_score, transcript_score, heatmap_score,
                            reframe_json, selected, created_at, updated_at
                        )
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
                        """,
                        (
                            str(uuid.uuid4()),
                            project_id,
                            c["title"],
                            c["reason"],
                            c["hook_text"],
                            c.get("category", ""),
                            c.get("caption_text", ""),
                            c.get("safety_status", "safe"),
                            c.get("safety_notes", ""),
                            c["start_time"],
                            c["end_time"],
                            c["viral_score"],
                            c["audio_hype_score"],
                            c["transcript_score"],
                            c["heatmap_score"],
                            json.dumps(initial_reframe),
                            now,
                            now,
                        ),
                    )
                conn.execute(
                    "UPDATE projects SET audio_peaks_json=?, status='ready', updated_at=? WHERE id=?",
                    (json.dumps(res["timeline"]), now, project_id),
                )
            return {
                "clips_count": len(res["clips"]),
                "engine_used": res["engine_used"],
            }
        except Exception as exc:
            with get_conn() as conn:
                conn.execute(
                    "UPDATE projects SET status='error', error_message=?, updated_at=? WHERE id=?",
                    (str(exc), utc_now(), project_id),
                )
            raise

    job = job_manager.create_and_run(project_id, "analyze", task)
    return {"job": job.to_dict()}


@router.patch("/{project_id}/transcript/{segment_id}")
def update_transcript_segment(project_id: str, segment_id: int, req: TranscriptSegmentUpdate):
    with get_conn() as conn:
        row = conn.execute(
            "SELECT * FROM transcript_segments WHERE id = ? AND project_id = ?",
            (segment_id, project_id),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Segmen transkrip tidak ditemukan")
        st = req.start_time if req.start_time is not None else row["start_time"]
        en = req.end_time if req.end_time is not None else row["end_time"]
        # Clear word-level JSON when user manually edits text so subtitle uses edited text accurately
        conn.execute(
            "UPDATE transcript_segments SET text=?, start_time=?, end_time=?, words_json='[]' WHERE id=?",
            (req.text.strip(), st, en, segment_id),
        )
    return {"ok": True, "id": segment_id, "text": req.text.strip(), "start_time": st, "end_time": en}


@router.get("/{project_id}/transcript/export")
def export_transcript(project_id: str, format: str = "srt"):
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT start_time, end_time, text FROM transcript_segments WHERE project_id = ? ORDER BY start_time ASC",
            (project_id,),
        ).fetchall()
    segs = [dict(r) for r in rows]
    if format.lower() == "txt":
        content = "\n".join(s["text"] for s in segs)
        return PlainTextResponse(
            content,
            headers={"Content-Disposition": f'attachment; filename="transcript_{project_id[:8]}.txt"'},
        )
    content = build_srt(segs)
    return PlainTextResponse(
        content,
        headers={"Content-Disposition": f'attachment; filename="transcript_{project_id[:8]}.srt"'},
    )


@router.post("/{project_id}/apply-reframe-all")
def apply_reframe_to_all_clips(
    project_id: str,
    config: ReframeConfig,
    source_clip_id: str | None = None,
):
    base_cfg = config.model_dump()
    now = utc_now()
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT id, reframe_json FROM clips WHERE project_id=?",
            (project_id,),
        ).fetchall()
        for row in rows:
            try:
                existing = json.loads(row["reframe_json"]) if row["reframe_json"] else {}
            except Exception:
                existing = {}
            merged = dict(base_cfg)
            # Keep active source clip's hook_banner_text, and keep each other clip's own custom hook text
            if source_clip_id and row["id"] == source_clip_id:
                merged["hook_banner_text"] = str(base_cfg.get("hook_banner_text") or "")
            else:
                merged["hook_banner_text"] = str(existing.get("hook_banner_text") or "")
            conn.execute(
                "UPDATE clips SET reframe_json=?, updated_at=? WHERE id=?",
                (json.dumps(merged), now, row["id"]),
            )
    return {"ok": True}


@router.get("/{project_id}/jobs")
def get_project_jobs(project_id: str):
    return job_manager.list_for_project(project_id)


@router.patch("/{project_id}/campaign")
def update_project_campaign(project_id: str, req: UpdateCampaignRequest):
    with get_conn() as conn:
        row = conn.execute("SELECT id FROM projects WHERE id = ?", (project_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Project tidak ditemukan")

        fields: list[str] = []
        values: list[Any] = []
        mapping = {
            "campaign_name": req.campaign_name,
            "campaign_hashtags": req.campaign_hashtags,
            "campaign_brief": req.campaign_brief,
            "campaign_cpm": req.campaign_cpm,
            "campaign_min_views": req.campaign_min_views,
            "campaign_payout_mode": req.campaign_payout_mode,
        }
        for col, val in mapping.items():
            if val is not None:
                fields.append(f"{col} = ?")
                values.append(val)
        if req.watermark_config is not None:
            fields.append("watermark_config_json = ?")
            values.append(req.watermark_config.model_dump_json())

        if fields:
            fields.append("updated_at = ?")
            values.append(utc_now())
            values.append(project_id)
            conn.execute(f"UPDATE projects SET {', '.join(fields)} WHERE id = ?", values)

        updated = conn.execute("SELECT * FROM projects WHERE id = ?", (project_id,)).fetchone()
    return _serialize_project(updated)


@router.post("/{project_id}/watermark")
async def upload_project_watermark(project_id: str, file: UploadFile = File(...)):
    with get_conn() as conn:
        row = conn.execute("SELECT id FROM projects WHERE id = ?", (project_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Project tidak ditemukan")

    ext = Path(file.filename or "watermark.png").suffix.lower() or ".png"
    if ext not in {".png", ".webp", ".jpg", ".jpeg"}:
        raise HTTPException(status_code=400, detail="Format watermark harus PNG, WebP, atau JPG.")

    proj_dir = get_project_dir(project_id)
    wm_path = proj_dir / f"watermark{ext}"
    with wm_path.open("wb") as f:
        while chunk := await file.read(512 * 1024):
            f.write(chunk)

    with get_conn() as conn:
        conn.execute(
            "UPDATE projects SET watermark_path=?, updated_at=? WHERE id=?",
            (str(wm_path), utc_now(), project_id),
        )
        updated = conn.execute("SELECT * FROM projects WHERE id = ?", (project_id,)).fetchone()
    return _serialize_project(updated)


@router.delete("/{project_id}/watermark")
def delete_project_watermark(project_id: str):
    with get_conn() as conn:
        row = conn.execute("SELECT watermark_path FROM projects WHERE id = ?", (project_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Project tidak ditemukan")
        if row["watermark_path"]:
            p = Path(row["watermark_path"])
            if p.exists():
                try:
                    p.unlink()
                except Exception:
                    pass
        conn.execute(
            "UPDATE projects SET watermark_path=NULL, updated_at=? WHERE id=?",
            (utc_now(), project_id),
        )
        updated = conn.execute("SELECT * FROM projects WHERE id = ?", (project_id,)).fetchone()
    return _serialize_project(updated)
