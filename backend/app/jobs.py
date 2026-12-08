import threading
import uuid
from dataclasses import dataclass, field
from typing import Any, Callable

from app.db import utc_now


@dataclass
class JobState:
    id: str
    project_id: str
    job_type: str  # download | transcribe | analyze | render | batch_render
    status: str = "queued"  # queued | running | completed | error
    progress: float = 0.0
    message: str = "Menunggu antrean..."
    result: dict[str, Any] = field(default_factory=dict)
    error: str | None = None
    created_at: str = field(default_factory=utc_now)
    updated_at: str = field(default_factory=utc_now)

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "project_id": self.project_id,
            "job_type": self.job_type,
            "status": self.status,
            "progress": round(self.progress, 1),
            "message": self.message,
            "result": self.result,
            "error": self.error,
            "created_at": self.created_at,
            "updated_at": self.updated_at,
        }


class JobManager:
    def __init__(self):
        self._jobs: dict[str, JobState] = {}
        self._lock = threading.Lock()

    def create_and_run(
        self,
        project_id: str,
        job_type: str,
        target: Callable[[Callable[[float, str], None]], dict[str, Any] | None],
    ) -> JobState:
        job_id = str(uuid.uuid4())
        state = JobState(id=job_id, project_id=project_id, job_type=job_type)
        with self._lock:
            self._jobs[job_id] = state

        def update_progress(pct: float, msg: str):
            with self._lock:
                state.progress = max(0.0, min(100.0, pct))
                state.message = msg
                state.updated_at = utc_now()

        def worker():
            with self._lock:
                state.status = "running"
                state.updated_at = utc_now()
            try:
                res = target(update_progress)
                with self._lock:
                    state.status = "completed"
                    state.progress = 100.0
                    state.message = "Selesai"
                    state.result = res or {}
                    state.updated_at = utc_now()
            except Exception as exc:
                with self._lock:
                    state.status = "error"
                    state.error = str(exc)
                    state.message = f"Error: {exc}"
                    state.updated_at = utc_now()

        t = threading.Thread(target=worker, daemon=True)
        t.start()
        return state

    def get(self, job_id: str) -> dict[str, Any] | None:
        with self._lock:
            job = self._jobs.get(job_id)
            return job.to_dict() if job else None

    def list_for_project(self, project_id: str) -> list[dict[str, Any]]:
        with self._lock:
            jobs = [j.to_dict() for j in self._jobs.values() if j.project_id == project_id]
        jobs.sort(key=lambda x: x["created_at"], reverse=True)
        return jobs[:20]


job_manager = JobManager()
