import json
import uuid

from fastapi import APIRouter, HTTPException

from app.db import get_conn, utc_now
from app.schemas import CreatePresetRequest

router = APIRouter(prefix="/api/presets", tags=["presets"])


@router.get("")
def list_presets():
    with get_conn() as conn:
        rows = conn.execute("SELECT * FROM reframe_presets ORDER BY created_at ASC").fetchall()
    return [
        {
            "id": r["id"],
            "name": r["name"],
            "config": json.loads(r["config_json"]),
            "created_at": r["created_at"],
        }
        for r in rows
    ]


@router.post("")
def create_preset(req: CreatePresetRequest):
    if not req.name.strip():
        raise HTTPException(status_code=400, detail="Nama preset wajib diisi.")
    pid = str(uuid.uuid4())
    now = utc_now()
    with get_conn() as conn:
        conn.execute(
            "INSERT INTO reframe_presets (id, name, config_json, created_at) VALUES (?, ?, ?, ?)",
            (pid, req.name.strip(), req.config.model_dump_json(), now),
        )
    return {
        "id": pid,
        "name": req.name.strip(),
        "config": req.config.model_dump(),
        "created_at": now,
    }


@router.delete("/{preset_id}")
def delete_preset(preset_id: str):
    with get_conn() as conn:
        conn.execute("DELETE FROM reframe_presets WHERE id = ?", (preset_id,))
    return {"ok": True}
