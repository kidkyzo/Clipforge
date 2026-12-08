import json
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from typing import Any

from app.config import DB_PATH


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


@contextmanager
def get_conn():
    conn = sqlite3.connect(DB_PATH, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    try:
        yield conn
        conn.commit()
    finally:
        conn.close()


DEFAULT_SETTINGS = {
    "whisper_model": "small",
    "whisper_language": "auto",
    "use_gpu": "true",
    "use_nvenc": "true",
    "llm_provider": "local",  # local | gemini | openai | ollama
    "gemini_api_key": "",
    "openai_api_key": "",
    "openai_base_url": "https://api.openai.com/v1",
    "openai_model": "gpt-4o-mini",
    "ollama_url": "http://localhost:11434",
    "ollama_model": "llama3.1",
    "elevenlabs_api_key": "",
    "elevenlabs_default_voice": "21m00Tcm4TlvDq8ikWAM",
    "edge_tts_default_voice": "id-ID-ArdiNeural",
    "ytdlp_cookies_browser": "none",  # none | chrome | edge | firefox | brave
}


DEFAULT_REFRAME_CONFIG = {
    "aspect_ratio": "9:16",
    "mode": "split_screen",  # split_screen | podcast_split | talking_head | center | blur_fit
    "facecam_box": {"x": 0.72, "y": 0.65, "w": 0.26, "h": 0.32},
    "gameplay_box": {"x": 0.15, "y": 0.05, "w": 0.70, "h": 0.90},
    "split_ratio": 0.36,  # top 36% facecam, bottom 64% gameplay
    "split_divider": True,
    "burn_subtitles": True,
    "subtitle_style": "viral_yellow",
    "show_hook_banner": True,
    "hook_style": "classic_dark",
    "hook_banner_text": "",
    "hook_banner_duration": 4.0,
    "marquee_enabled": False,
    "marquee_text": "",
    "marquee_position": "top",
    "marquee_style": "lime_dark",
    "enhance_preset": "none",
    "frame_border": "none",
    "use_watermark": True,
    "text_watermark_enabled": False,
    "text_watermark": "",
    "text_watermark_mode": "drifting",
    "text_watermark_opacity": 0.35,
    "anti_copyright_shield": False,
}

DEFAULT_WATERMARK_CONFIG = {
    "enabled": True,
    "x": 0.5,       # 0..1 center-aligned horizontally
    "y": 0.13,      # 0..1 safe top area below TikTok/Shorts top bar
    "scale": 0.28,  # width ratio of 1080px
    "opacity": 0.9,
}


def init_db():
    with get_conn() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS projects (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                source_type TEXT NOT NULL, -- youtube | upload
                source_url TEXT,
                channel_name TEXT,
                video_path TEXT,
                audio_path TEXT,
                thumbnail_path TEXT,
                duration REAL DEFAULT 0,
                width INTEGER DEFAULT 1920,
                height INTEGER DEFAULT 1080,
                heatmap_json TEXT,
                audio_peaks_json TEXT,
                status TEXT DEFAULT 'created', -- created | downloading | downloaded | transcribing | transcribed | analyzing | ready | error
                error_message TEXT,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS transcript_segments (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                project_id TEXT NOT NULL,
                segment_index INTEGER NOT NULL,
                start_time REAL NOT NULL,
                end_time REAL NOT NULL,
                text TEXT NOT NULL,
                words_json TEXT,
                FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
            );

            CREATE INDEX IF NOT EXISTS idx_transcript_project
                ON transcript_segments(project_id, start_time);

            CREATE TABLE IF NOT EXISTS clips (
                id TEXT PRIMARY KEY,
                project_id TEXT NOT NULL,
                title TEXT NOT NULL,
                reason TEXT DEFAULT '',
                hook_text TEXT DEFAULT '',
                category TEXT DEFAULT '',
                caption_text TEXT DEFAULT '',
                start_time REAL NOT NULL,
                end_time REAL NOT NULL,
                viral_score INTEGER DEFAULT 70,
                audio_hype_score INTEGER DEFAULT 0,
                transcript_score INTEGER DEFAULT 0,
                heatmap_score INTEGER DEFAULT 0,
                -- External audio fields
                ext_audio_path TEXT,
                ext_audio_source TEXT DEFAULT 'none', -- none | upload | elevenlabs | edge_tts
                ext_audio_script TEXT DEFAULT '',
                ext_audio_voice TEXT DEFAULT '',
                ext_audio_offset REAL DEFAULT 0.0,
                ext_audio_volume REAL DEFAULT 1.0,
                orig_audio_volume REAL DEFAULT 1.0,
                auto_ducking INTEGER DEFAULT 1,
                ducking_level REAL DEFAULT 0.25,
                -- Reframe & subtitle config (JSON)
                reframe_json TEXT NOT NULL,
                -- Export state
                export_path TEXT,
                export_status TEXT DEFAULT 'idle', -- idle | rendering | done | error
                export_error TEXT,
                selected INTEGER DEFAULT 1,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS reframe_presets (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                config_json TEXT NOT NULL,
                created_at TEXT NOT NULL
            );
            """
        )

        for k, v in DEFAULT_SETTINGS.items():
            conn.execute(
                "INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)",
                (k, v),
            )

        # Safe migration for existing SQLite databases
        existing_proj_cols = {
            row["name"] for row in conn.execute("PRAGMA table_info(projects)").fetchall()
        }
        proj_migrations = [
            ("campaign_name", "TEXT DEFAULT ''"),
            ("campaign_hashtags", "TEXT DEFAULT ''"),
            ("campaign_brief", "TEXT DEFAULT ''"),
            ("campaign_cpm", "REAL DEFAULT 3000"),
            ("campaign_min_views", "INTEGER DEFAULT 5000"),
            ("campaign_payout_mode", "TEXT DEFAULT 'per_video'"),
            ("watermark_path", "TEXT"),
            ("watermark_config_json", "TEXT"),
        ]
        for col, col_def in proj_migrations:
            if col not in existing_proj_cols:
                conn.execute(f"ALTER TABLE projects ADD COLUMN {col} {col_def}")

        existing_clip_cols = {
            row["name"] for row in conn.execute("PRAGMA table_info(clips)").fetchall()
        }
        clip_migrations = [
            ("category", "TEXT DEFAULT ''"),
            ("caption_text", "TEXT DEFAULT ''"),
            ("safety_status", "TEXT DEFAULT 'safe'"),
            ("safety_notes", "TEXT DEFAULT ''"),
            ("bgm_path", "TEXT"),
            ("bgm_volume", "REAL DEFAULT 0.18"),
            ("post_url", "TEXT DEFAULT ''"),
            ("post_views", "INTEGER DEFAULT 0"),
            ("claim_status", "TEXT DEFAULT 'draft'"),
            ("editor_json", "TEXT"),
        ]
        for col, col_def in clip_migrations:
            if col not in existing_clip_cols:
                conn.execute(f"ALTER TABLE clips ADD COLUMN {col} {col_def}")

        # Seed two helpful starter presets if none exist
        existing_presets = conn.execute("SELECT COUNT(*) FROM reframe_presets").fetchone()[0]
        if existing_presets == 0:
            starter_presets = [
                (
                    "preset-cam-bottom-right",
                    "Streamer Facecam Kanan Bawah",
                    {
                        **DEFAULT_REFRAME_CONFIG,
                        "mode": "split_screen",
                        "facecam_box": {"x": 0.72, "y": 0.64, "w": 0.26, "h": 0.34},
                        "gameplay_box": {"x": 0.14, "y": 0.04, "w": 0.72, "h": 0.92},
                        "split_ratio": 0.36,
                    },
                ),
                (
                    "preset-cam-bottom-left",
                    "Streamer Facecam Kiri Bawah",
                    {
                        **DEFAULT_REFRAME_CONFIG,
                        "mode": "split_screen",
                        "facecam_box": {"x": 0.02, "y": 0.64, "w": 0.26, "h": 0.34},
                        "gameplay_box": {"x": 0.16, "y": 0.04, "w": 0.72, "h": 0.92},
                        "split_ratio": 0.36,
                    },
                ),
                (
                    "preset-just-chatting",
                    "Just Chatting (Center 9:16)",
                    {
                        **DEFAULT_REFRAME_CONFIG,
                        "mode": "center",
                    },
                ),
                (
                    "preset-blur-landscape",
                    "Full 16:9 + Blur Background",
                    {
                        **DEFAULT_REFRAME_CONFIG,
                        "mode": "blur_fit",
                    },
                ),
            ]
            now = utc_now()
            for pid, name, cfg in starter_presets:
                conn.execute(
                    "INSERT INTO reframe_presets (id, name, config_json, created_at) VALUES (?, ?, ?, ?)",
                    (pid, name, json.dumps(cfg), now),
                )


def get_all_settings() -> dict[str, str]:
    with get_conn() as conn:
        rows = conn.execute("SELECT key, value FROM settings").fetchall()
    result = dict(DEFAULT_SETTINGS)
    for r in rows:
        result[r["key"]] = r["value"]
    return result


def update_settings(updates: dict[str, Any]) -> dict[str, str]:
    with get_conn() as conn:
        for k, v in updates.items():
            if v is None:
                continue
            conn.execute(
                "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                (k, str(v)),
            )
    return get_all_settings()
