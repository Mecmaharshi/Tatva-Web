"""Study sessions (ADR 0008): start, pause, resume and stop on the server; afterwards change the
subject or note, trim, or delete. Sessions are never entered by hand."""

import uuid
from datetime import date, datetime, time, timedelta
from typing import Literal

from fastapi import APIRouter, HTTPException, Response, status
from pydantic import BaseModel, Field, model_validator
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.db import Db
from app.models import StudySession, Subject
from app.records import KOLKATA, OptionalNotes, conflict, get_live, load_for_write, today_in_kolkata, utcnow

router = APIRouter(prefix="/api/study", tags=["study"])

Mode = Literal["countdown", "stopwatch"]


def actual_seconds(session: StudySession, now: datetime) -> int:
    """Time studied: from start to end (or now), minus every pause, the current one included."""
    paused = session.paused_seconds + (int((now - session.paused_at).total_seconds()) if session.paused_at else 0)
    return max(0, int(((session.ended_at or now) - session.started_at).total_seconds()) - paused)


class SessionOut(BaseModel):
    id: uuid.UUID
    subject_id: uuid.UUID
    mode: Mode
    planned_seconds: int | None
    started_at: datetime
    paused_at: datetime | None
    paused_seconds: int
    pause_count: int
    ended_at: datetime | None
    note: str | None
    status: Literal["running", "paused", "finished"]
    actual_seconds: int  # as of the response; the page keeps counting from the fields above
    version: int
    created_at: datetime
    updated_at: datetime


def session_out(session: StudySession) -> SessionOut:
    state = "finished" if session.ended_at else "paused" if session.paused_at else "running"
    fields = {name: getattr(session, name) for name in SessionOut.model_fields if hasattr(session, name)}
    return SessionOut(**fields, status=state, actual_seconds=actual_seconds(session, utcnow()))


class SessionStart(BaseModel):
    subject_id: uuid.UUID
    mode: Mode
    planned_minutes: int | None = Field(default=None, ge=1, le=24 * 60)
    note: OptionalNotes = None

    @model_validator(mode="after")
    def planned_only_for_countdown(self) -> "SessionStart":
        if (self.mode == "countdown") != (self.planned_minutes is not None):
            raise ValueError("A countdown needs its length in minutes; a stopwatch has none.")
        return self


class SessionWrite(BaseModel):
    version: int


class SessionUpdate(SessionWrite):
    subject_id: uuid.UUID
    note: OptionalNotes = None


class SessionTrim(SessionWrite):
    actual_minutes: int = Field(ge=0)


def active_subject(db: Session, subject_id: uuid.UUID) -> Subject:
    subject = get_live(db, Subject, subject_id)
    if subject.archived_at is not None:
        raise conflict(f"{subject.name} is archived. Unarchive it first.")
    return subject


def open_session(db: Session, session_id: uuid.UUID, version: int) -> StudySession:
    session = load_for_write(db, StudySession, session_id, version)
    if session.ended_at is not None:
        raise conflict("This session has already ended.")
    return session


@router.get("/current")
def current_session(db: Db) -> SessionOut | None:
    """The open session, if there is one."""
    session = db.scalar(
        select(StudySession).where(StudySession.ended_at.is_(None), StudySession.deleted_at.is_(None))
    )
    return session_out(session) if session else None


@router.get("/sessions")
def list_sessions(db: Db, day: date | None = None) -> list[SessionOut]:
    """The sessions that started on one Asia/Kolkata day (today by default), newest first."""
    start = datetime.combine(day or today_in_kolkata(), time.min, KOLKATA)
    query = (
        select(StudySession)
        .where(
            StudySession.deleted_at.is_(None),
            StudySession.started_at >= start,
            StudySession.started_at < start + timedelta(days=1),
        )
        .order_by(StudySession.started_at.desc())
    )
    return [session_out(session) for session in db.scalars(query)]


@router.post("/sessions", status_code=status.HTTP_201_CREATED)
def start_session(body: SessionStart, db: Db) -> SessionOut:
    active_subject(db, body.subject_id)
    session = StudySession(
        subject_id=body.subject_id,
        mode=body.mode,
        planned_seconds=body.planned_minutes * 60 if body.planned_minutes else None,
        started_at=utcnow(),
        note=body.note,
    )
    db.add(session)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise conflict("A session is already open. Stop it first.") from None
    return session_out(session)


@router.post("/sessions/{session_id}/pause")
def pause_session(session_id: uuid.UUID, body: SessionWrite, db: Db) -> SessionOut:
    session = open_session(db, session_id, body.version)
    if session.paused_at is not None:
        raise conflict("This session is already paused.")
    session.paused_at = utcnow()
    session.pause_count += 1
    db.commit()
    return session_out(session)


@router.post("/sessions/{session_id}/resume")
def resume_session(session_id: uuid.UUID, body: SessionWrite, db: Db) -> SessionOut:
    session = open_session(db, session_id, body.version)
    if session.paused_at is None:
        raise conflict("This session isn't paused.")
    session.paused_seconds += int((utcnow() - session.paused_at).total_seconds())
    session.paused_at = None
    db.commit()
    return session_out(session)


@router.post("/sessions/{session_id}/stop")
def stop_session(session_id: uuid.UUID, body: SessionWrite, db: Db) -> SessionOut:
    session = open_session(db, session_id, body.version)
    now = utcnow()
    if session.paused_at is not None:  # stopping while paused ends the pause too
        session.paused_seconds += int((now - session.paused_at).total_seconds())
        session.paused_at = None
    session.ended_at = now
    db.commit()
    return session_out(session)


@router.put("/sessions/{session_id}")
def update_session(session_id: uuid.UUID, body: SessionUpdate, db: Db) -> SessionOut:
    """Change the subject or the note, during or after a session."""
    session = load_for_write(db, StudySession, session_id, body.version)
    if body.subject_id != session.subject_id:
        active_subject(db, body.subject_id)
    session.subject_id = body.subject_id
    session.note = body.note
    db.commit()
    return session_out(session)


@router.post("/sessions/{session_id}/trim")
def trim_session(session_id: uuid.UUID, body: SessionTrim, db: Db) -> SessionOut:
    """Cut a finished session's actual time shorter by moving its end earlier (ADR 0008)."""
    session = load_for_write(db, StudySession, session_id, body.version)
    if session.ended_at is None:
        raise conflict("Stop the session before trimming it.")
    actual = body.actual_minutes * 60
    if actual > actual_seconds(session, utcnow()):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Trimming can only make a session shorter.")
    session.ended_at = session.started_at + timedelta(seconds=session.paused_seconds + actual)
    db.commit()
    return session_out(session)


@router.delete("/sessions/{session_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_session(session_id: uuid.UUID, version: int, db: Db) -> Response:
    """Soft delete. Deleting an open session discards it."""
    session = load_for_write(db, StudySession, session_id, version)
    session.deleted_at = utcnow()
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
