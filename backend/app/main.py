"""The FastAPI app: the JSON API under /api and the built frontend at / (ADR 0002).

Development:  python -m uvicorn app.main:app --reload
At login:     pythonw -m app.serve (the Startup shortcut), logging to backend/logs/
"""

import logging
import threading
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Request, Response, status
from fastapi.responses import FileResponse, PlainTextResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text
from sqlalchemy.exc import OperationalError

from app import backups, contexts, projects, reports, security, study, subjects, tasks
from app.db import Db
from app.settings import get_settings

logger = logging.getLogger(__name__)
settings = get_settings()


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    """Daily backups run in a thread for as long as the server runs (ADR 0007)."""
    stop = threading.Event()
    threading.Thread(target=backups.scheduler, args=(stop,), name="backups", daemon=True).start()
    yield
    stop.set()


# Swagger UI and ReDoc are off: they load scripts from a CDN, which the CSP forbids.
app = FastAPI(
    title="Personal web app", docs_url=None, redoc_url=None, openapi_url="/api/openapi.json", lifespan=lifespan
)
security.install(app)
backups.install(app)


@app.get("/api/health")
def health(db: Db) -> dict[str, str]:
    try:
        db.execute(text("select 1"))
    except OperationalError:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Database unavailable.") from None
    return {"status": "ok"}


app.include_router(contexts.router)
app.include_router(projects.router)
app.include_router(tasks.router)
app.include_router(subjects.router)
app.include_router(study.router)
app.include_router(reports.router)
app.include_router(backups.router)


@app.get("/", include_in_schema=False)
def index(request: Request) -> Response:
    """The page, unless Google is sending the browser back from connecting a backup account:
    for desktop apps Google redirects to the bare origin, http://127.0.0.1:<port>/?state=… (ADR 0007)."""
    if "state" in request.query_params:
        return backups.finish_sign_in(request.query_params)
    page = settings.frontend_dist / "index.html"
    if page.is_file():
        return FileResponse(page)
    return PlainTextResponse("No frontend build; run `npm run build` in frontend/.", status_code=404)


# Add API routes above this line. The frontend is mounted last, so API routes take precedence.
if (settings.frontend_dist / "index.html").is_file():
    app.mount("/", StaticFiles(directory=settings.frontend_dist, html=True), name="frontend")
else:
    logger.warning("No frontend build at %s; run `npm run build` in frontend/.", settings.frontend_dist)
