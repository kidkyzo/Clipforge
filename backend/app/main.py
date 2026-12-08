from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from app.config import STORAGE_DIR
from app.db import init_db
from app.jobs import job_manager
from app.routes import clips, presets, projects, settings


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    yield


app = FastAPI(title="ClipForge Studio API", version="1.0.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000", "http://127.0.0.1:3000", "*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(projects.router)
app.include_router(clips.router)
app.include_router(presets.router)
app.include_router(settings.router)

app.mount("/storage", StaticFiles(directory=str(STORAGE_DIR)), name="storage")


@app.middleware("http")
async def disable_export_cache(request, call_next):
    response = await call_next(request)
    path = request.url.path
    if "/exports/" in path or path.endswith("/download"):
        response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, max-age=0"
        response.headers["Pragma"] = "no-cache"
        response.headers["Expires"] = "0"
    return response


@app.get("/api/health")
def health():
    return {"status": "ok", "app": "ClipForge Studio"}


@app.get("/api/jobs/{job_id}")
def get_job(job_id: str):
    job = job_manager.get(job_id)
    if not job:
        return {"status": "not_found"}
    return job
