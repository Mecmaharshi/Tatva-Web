"""Helpers shared by the work-item routes: versioned writes (ADR 0005), times and text fields."""

import uuid
from datetime import UTC, date, datetime, time
from typing import Annotated
from zoneinfo import ZoneInfo

from fastapi import HTTPException, status
from pydantic import BeforeValidator, StringConstraints
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models import SyncedRecord

KOLKATA = ZoneInfo("Asia/Kolkata")

STALE = "This was changed since you loaded it. Reload and try again."


def utcnow() -> datetime:
    return datetime.now(UTC)


def today_in_kolkata() -> date:
    return datetime.now(KOLKATA).date()


def start_of_today_in_kolkata() -> datetime:
    return datetime.combine(today_in_kolkata(), time.min, KOLKATA)


def _blank_to_none(value: object) -> object:
    if isinstance(value, str):
        return value.strip() or None
    return value


# Request fields. Names and titles are trimmed and must not be empty; optional text
# that is blank becomes null.
Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
OptionalShortText = Annotated[Annotated[str, StringConstraints(max_length=200)] | None, BeforeValidator(_blank_to_none)]
OptionalNotes = Annotated[Annotated[str, StringConstraints(max_length=20_000)] | None, BeforeValidator(_blank_to_none)]


def conflict(message: str) -> HTTPException:
    return HTTPException(status.HTTP_409_CONFLICT, message)


def not_found(model: type) -> HTTPException:
    return HTTPException(status.HTTP_404_NOT_FOUND, f"{model.__name__} not found.")


def get_live[T: SyncedRecord](db: Session, model: type[T], record_id: uuid.UUID) -> T:
    """A record that is not deleted, or 404."""
    record = db.get(model, record_id)
    if record is None or record.deleted_at is not None:
        raise not_found(model)
    return record


def load_for_write[T: SyncedRecord](db: Session, model: type[T], record_id: uuid.UUID, version: int) -> T:
    """Lock a record for this transaction, refuse a stale version (409), and count the write.

    The caller changes the record and commits. Raising before the commit rolls back
    everything, including the version increase.
    """
    record = db.scalars(
        select(model).where(model.id == record_id, model.deleted_at.is_(None)).with_for_update()
    ).one_or_none()
    if record is None:
        raise not_found(model)
    if record.version != version:
        raise conflict(STALE)
    record.version += 1
    record.updated_at = utcnow()
    return record


def archived_at(current: datetime | None, archived: bool) -> datetime | None:
    """The new archived_at for a record: kept if it stays archived, set now if newly archived."""
    if not archived:
        return None
    return current or utcnow()


def commit(db: Session, duplicate_name: str) -> None:
    """Commit, turning a clash with a unique name index into a 409 with the given message."""
    try:
        db.commit()
    except IntegrityError as error:
        db.rollback()
        constraint = getattr(getattr(error.orig, "diag", None), "constraint_name", None) or ""
        if constraint.startswith("uq_"):
            raise conflict(duplicate_name) from None
        raise


def plural(count: int, noun: str) -> str:
    return f"{count} {noun}" if count == 1 else f"{count} {noun}s"
