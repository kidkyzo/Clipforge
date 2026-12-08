from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
STORAGE_DIR = BASE_DIR / "storage"
PROJECTS_DIR = STORAGE_DIR / "projects"
EXPORTS_DIR = STORAGE_DIR / "exports"
DB_PATH = STORAGE_DIR / "clipforge.db"

for _dir in (STORAGE_DIR, PROJECTS_DIR, EXPORTS_DIR):
    _dir.mkdir(parents=True, exist_ok=True)


def get_project_dir(project_id: str) -> Path:
    d = PROJECTS_DIR / project_id
    d.mkdir(parents=True, exist_ok=True)
    return d


def get_project_audio_dir(project_id: str) -> Path:
    d = get_project_dir(project_id) / "external_audio"
    d.mkdir(parents=True, exist_ok=True)
    return d


def get_project_export_dir(project_id: str) -> Path:
    d = EXPORTS_DIR / project_id
    d.mkdir(parents=True, exist_ok=True)
    return d
