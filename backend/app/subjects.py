"""Study subjects: created, renamed, archived and unarchived; never deleted (ADR 0008)."""

import uuid
from datetime import datetime

from fastapi import APIRouter, status
from pydantic import BaseModel, ConfigDict
from sqlalchemy import func, select

from app.db import Db
from app.models import StudySession, Subject
from app.records import Name, archived_at, commit, conflict, load_for_write

router = APIRouter(prefix="/api/subjects", tags=["study"])


class SubjectOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    archived_at: datetime | None
    version: int
    created_at: datetime
    updated_at: datetime


class SubjectCreate(BaseModel):
    name: Name


class SubjectUpdate(BaseModel):
    version: int
    name: Name
    archived: bool


def duplicate(name: str) -> str:
    return f'A subject named "{name}" already exists.'


@router.get("")
def list_subjects(db: Db) -> list[SubjectOut]:
    """Every subject that is not deleted, archived ones included, by name."""
    query = select(Subject).where(Subject.deleted_at.is_(None)).order_by(func.lower(Subject.name))
    return [SubjectOut.model_validate(subject) for subject in db.scalars(query)]


@router.post("", status_code=status.HTTP_201_CREATED)
def create_subject(body: SubjectCreate, db: Db) -> SubjectOut:
    subject = Subject(name=body.name)
    db.add(subject)
    commit(db, duplicate(body.name))
    return SubjectOut.model_validate(subject)


@router.put("/{subject_id}")
def update_subject(subject_id: uuid.UUID, body: SubjectUpdate, db: Db) -> SubjectOut:
    subject = load_for_write(db, Subject, subject_id, body.version)
    if body.archived and subject.archived_at is None:
        open_session = db.scalar(
            select(func.count())
            .select_from(StudySession)
            .where(
                StudySession.subject_id == subject.id,
                StudySession.ended_at.is_(None),
                StudySession.deleted_at.is_(None),
            )
        )
        if open_session:
            raise conflict(f"A {subject.name} session is still open. Stop it first.")
    subject.name = body.name
    subject.archived_at = archived_at(subject.archived_at, body.archived)
    commit(db, duplicate(body.name))
    return SubjectOut.model_validate(subject)
