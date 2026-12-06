"""Test fixtures. Tests need a real PostgreSQL test database, named in APP_TEST_DATABASE_URL.

The test database is wiped at the start of every run, so its name must end in _test.
"""

from collections.abc import Iterator

import pytest
from alembic import command
from alembic.config import Config
from fastapi import FastAPI
from fastapi.testclient import TestClient
from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy import Connection, Engine, text
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session

from app.auth import set_login_password
from app.db import make_engine
from app.main import create_app
from app.models import Base
from app.settings import BACKEND_DIR, Settings

ORIGIN = "http://127.0.0.1:8765"
PASSWORD = "correct horse battery staple"


class _TestEnv(BaseSettings):
    model_config = SettingsConfigDict(
        env_prefix="APP_", env_file=BACKEND_DIR / ".env", env_file_encoding="utf-8", extra="ignore"
    )
    test_database_url: str | None = None


def alembic_config(connection: Connection) -> Config:
    config = Config(str(BACKEND_DIR / "alembic.ini"))
    config.attributes["connection"] = connection
    return config


@pytest.fixture(scope="session")
def test_database_url() -> str:
    url = _TestEnv().test_database_url
    if not url:
        pytest.exit("APP_TEST_DATABASE_URL is not set; see backend/.env.example.", returncode=2)
    if not (make_url(url).database or "").endswith("_test"):
        pytest.exit("Refusing to run: the test database's name must end in _test, because tests wipe it.", returncode=2)
    return url


@pytest.fixture(scope="session")
def engine(test_database_url: str) -> Iterator[Engine]:
    engine = make_engine(test_database_url)
    with engine.begin() as conn:
        conn.execute(text("DROP SCHEMA public CASCADE"))
        conn.execute(text("CREATE SCHEMA public"))
        command.upgrade(alembic_config(conn), "head")
    yield engine
    engine.dispose()


@pytest.fixture
def clean_db(engine: Engine) -> Iterator[Engine]:
    yield engine
    tables = ", ".join(table.name for table in Base.metadata.sorted_tables)
    with engine.begin() as conn:
        conn.execute(text(f"TRUNCATE {tables} CASCADE"))


@pytest.fixture
def settings(test_database_url: str, tmp_path) -> Settings:
    dist = tmp_path / "dist"
    dist.mkdir()
    (dist / "index.html").write_text("<!doctype html><title>test</title>", encoding="utf-8")
    return Settings(database_url=test_database_url, frontend_dist=dist)


@pytest.fixture
def app(clean_db: Engine, settings: Settings) -> FastAPI:
    return create_app(settings)


@pytest.fixture
def client(app: FastAPI) -> Iterator[TestClient]:
    """A client that behaves like the app's own page: same-origin, with an Origin header."""
    with TestClient(app, base_url=ORIGIN, headers={"Origin": ORIGIN}) as c:
        yield c


@pytest.fixture
def bare_client(app: FastAPI) -> Iterator[TestClient]:
    """A client that sends no Origin header."""
    with TestClient(app, base_url=ORIGIN) as c:
        yield c


@pytest.fixture
def login_password(clean_db: Engine) -> str:
    with Session(clean_db) as db:
        set_login_password(db, PASSWORD)
        db.commit()
    return PASSWORD


def log_in(client: TestClient) -> str:
    """Log in and return the session's CSRF token."""
    response = client.post("/api/auth/login", json={"password": PASSWORD})
    assert response.status_code == 200, response.text
    return response.json()["csrf_token"]
