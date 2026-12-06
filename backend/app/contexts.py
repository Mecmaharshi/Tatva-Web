"""Contexts: created, renamed, archived and unarchived; never deleted (ADR 0006)."""

import uuid
from datetime import datetime

from fastapi import APIRouter, status
from pydantic import BaseModel, ConfigDict
from sqlalchemy import func, select

from app.db import Db
from app.models import Context, Project
from app.records import Name, archived_at, commit, conflict, load_for_write, plural

router = APIRouter(prefix="/api/contexts", tags=["contexts"])


class ContextOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    archived_at: datetime | None
    version: int
    created_at: datetime
    updated_at: datetime


class ContextCreate(BaseModel):
    name: Name


class ContextUpdate(BaseModel):
    version: int
    name: Name
    archived: bool


def duplicate(name: str) -> str:
    return f'A context named "{name}" already exists.'


@router.get("")
def list_contexts(db: Db) -> list[ContextOut]:
    """Every context that is not deleted, archived ones included, by name."""
    query = select(Context).where(Context.deleted_at.is_(None)).order_by(func.lower(Context.name))
    return [ContextOut.model_validate(context) for context in db.scalars(query)]


@router.post("", status_code=status.HTTP_201_CREATED)
def create_context(body: ContextCreate, db: Db) -> ContextOut:
    context = Context(name=body.name)
    db.add(context)
    commit(db, duplicate(body.name))
    return ContextOut.model_validate(context)


@router.put("/{context_id}")
def update_context(context_id: uuid.UUID, body: ContextUpdate, db: Db) -> ContextOut:
    context = load_for_write(db, Context, context_id, body.version)
    if body.archived and context.archived_at is None:
        active = db.scalar(
            select(func.count())
            .select_from(Project)
            .where(Project.context_id == context.id, Project.deleted_at.is_(None), Project.archived_at.is_(None))
        )
        if active:
            raise conflict(f"{context.name} has {plural(active, 'active project')}: archive or move them first.")
    context.name = body.name
    context.archived_at = archived_at(context.archived_at, body.archived)
    commit(db, duplicate(body.name))
    return ContextOut.model_validate(context)
