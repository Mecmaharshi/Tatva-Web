from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parent.parent
REPO_DIR = BACKEND_DIR.parent


class Settings(BaseSettings):
    """Server settings, read from APP_* environment variables or backend/.env."""

    model_config = SettingsConfigDict(
        env_prefix="APP_",
        env_file=BACKEND_DIR / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    database_url: str
    # The server always binds to 127.0.0.1 (ADR 0002); only the port can change.
    # If you change it, change the dev proxy in frontend/vite.config.ts too.
    port: int = 8765
    frontend_dist: Path = REPO_DIR / "frontend" / "dist"
    log_dir: Path = BACKEND_DIR / "logs"
    session_idle_hours: int = 12
    session_max_days: int = 7


@lru_cache
def get_settings() -> Settings:
    return Settings()  # type: ignore[call-arg]  # database_url comes from the environment
