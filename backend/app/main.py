"""The FastAPI app: the JSON API under /api and the built frontend at / (ADR 0002).

Run it with `uvicorn app.main:create_app --factory`, or `python -m app.serve` in production.
"""

import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, status
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import sessionmaker

from app import auth, security
from app.db import Db, make_engine
from app.settings import Settings, get_settings

logger = logging.getLogger(__name__)


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or get_settings()
    engine = make_engine(settings.database_url)

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        yield
        engine.dispose()

    # Swagger UI and ReDoc are off: they load scripts from a CDN, which the CSP forbids.
    app = FastAPI(
        title="Personal web app",
        lifespan=lifespan,
        docs_url=None,
        redoc_url=None,
        openapi_url="/api/openapi.json",
    )
    app.state.settings = settings
    app.state.sessionmaker = sessionmaker(engine, expire_on_commit=False)

    security.install(app)

    @app.get("/api/health")
    def health(db: Db) -> dict[str, str]:
        try:
            db.execute(text("select 1"))
        except OperationalError:
            raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Database unavailable.") from None
        return {"status": "ok"}

    app.include_router(auth.router)

    # Mounted last, so the API routes above take precedence.
    if (settings.frontend_dist / "index.html").is_file():
        app.mount("/", StaticFiles(directory=settings.frontend_dist, html=True), name="frontend")
    else:
        logger.warning("No frontend build at %s; run `npm run build` in frontend/.", settings.frontend_dist)

    return app
