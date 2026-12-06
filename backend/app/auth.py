"""App login and sessions (ADR 0004).

Every authenticated route depends on `require_login`, which checks the session
cookie and, for anything but GET or HEAD, the session's CSRF token.
"""

import hashlib
import secrets
from datetime import UTC, datetime, timedelta
from typing import Annotated

from argon2 import PasswordHasher
from argon2.exceptions import VerificationError
from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from pydantic import BaseModel
from sqlalchemy import delete, or_
from sqlalchemy.orm import Session

from app.db import Db
from app.models import AppLogin, AppSession
from app.security import SAFE_METHODS

SESSION_COOKIE = "session"
CSRF_HEADER = "X-CSRF-Token"

# Argon2id with argon2-cffi's default parameters (RFC 9106, low-memory profile).
password_hasher = PasswordHasher()

router = APIRouter(prefix="/api/auth", tags=["auth"])


class LoginRequest(BaseModel):
    password: str


class SessionInfo(BaseModel):
    csrf_token: str


def utcnow() -> datetime:
    return datetime.now(UTC)


def hash_token(token: str) -> bytes:
    return hashlib.sha256(token.encode()).digest()


def set_login_password(db: Session, password: str) -> int:
    """Store a new login password hash and end every session. Returns how many ended. The caller commits."""
    hashed = password_hasher.hash(password)
    login = db.get(AppLogin, 1)
    if login is None:
        db.add(AppLogin(id=1, password_hash=hashed))
    else:
        login.password_hash = hashed
        login.updated_at = utcnow()
    return db.execute(delete(AppSession)).rowcount


def _live_session(request: Request, db: Session) -> AppSession | None:
    token = request.cookies.get(SESSION_COOKIE)
    if not token:
        return None
    session = db.get(AppSession, hash_token(token))
    if session is None:
        return None
    now = utcnow()
    idle_limit = timedelta(hours=request.app.state.settings.session_idle_hours)
    if now >= session.expires_at or now >= session.last_seen_at + idle_limit:
        db.delete(session)
        db.commit()
        return None
    session.last_seen_at = now
    db.commit()
    return session


def require_login(request: Request, db: Db) -> AppSession:
    session = _live_session(request, db)
    if session is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Not logged in.")
    if request.method not in SAFE_METHODS:
        sent = request.headers.get(CSRF_HEADER, "")
        if not secrets.compare_digest(sent.encode(), session.csrf_token.encode()):
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Missing or wrong CSRF token.")
    return session


LoggedIn = Annotated[AppSession, Depends(require_login)]


@router.post("/login")
def login(body: LoginRequest, request: Request, response: Response, db: Db) -> SessionInfo:
    login_row = db.get(AppLogin, 1)
    if login_row is None:
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE,
            "No login password is set. Run: python -m app.cli set-password",
        )
    try:
        password_hasher.verify(login_row.password_hash, body.password)
    except VerificationError:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Wrong password.") from None
    if password_hasher.check_needs_rehash(login_row.password_hash):
        login_row.password_hash = password_hasher.hash(body.password)
        login_row.updated_at = utcnow()

    settings = request.app.state.settings
    now = utcnow()
    # Drop this browser's previous session and any that have expired.
    previous = request.cookies.get(SESSION_COOKIE)
    db.execute(
        delete(AppSession).where(
            or_(
                AppSession.token_hash == hash_token(previous or ""),
                AppSession.expires_at <= now,
                AppSession.last_seen_at <= now - timedelta(hours=settings.session_idle_hours),
            )
        )
    )
    token = secrets.token_urlsafe(32)
    session = AppSession(
        token_hash=hash_token(token),
        csrf_token=secrets.token_urlsafe(32),
        created_at=now,
        last_seen_at=now,
        expires_at=now + timedelta(days=settings.session_max_days),
    )
    db.add(session)
    db.commit()

    response.set_cookie(
        SESSION_COOKIE,
        token,
        max_age=settings.session_max_days * 24 * 3600,
        path="/",
        httponly=True,
        samesite="strict",
    )
    return SessionInfo(csrf_token=session.csrf_token)


@router.get("/session")
def get_session(session: LoggedIn) -> SessionInfo:
    return SessionInfo(csrf_token=session.csrf_token)


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(session: LoggedIn, response: Response, db: Db) -> None:
    db.delete(session)
    db.commit()
    response.delete_cookie(SESSION_COOKIE, path="/", httponly=True, samesite="strict")
