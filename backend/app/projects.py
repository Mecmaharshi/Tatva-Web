"""Projects: created in a context, renamed, given notes, moved, archived and unarchived (ADR 0006)."""

import uuid
from datetime import datetime

from fastapi import APIRouter, status
from pydantic import BaseModel, ConfigDict
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.db import Db
from app.models import Context, Project, Task
from app.records import Name, OptionalNotes, archived_at, commit, conflict, get_live, load_for_write, plural

router = APIRouter(prefix="/api/projects", tags=["projects"])


class ProjectOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    context_id: uuid.UUID
    name: str
    notes: str | None
    archived_at: datetime | None
    version: int
    created_at: datetime
    updated_at: datetime


class ProjectCreate(BaseModel):
    context_id: uuid.UUID
    name: Name
    notes: OptionalNotes = None


class ProjectUpdate(ProjectCreate):
    version: int
    archived: bool


def duplicate(name: str) -> str:
    return f'This context already has a project named "{name}".'


def active_context(db: Session, context_id: uuid.UUID) -> Context:
    context = get_live(db, Context, context_id)
    if context.archived_at is not None:
        raise conflict(f"{context.name} is archived. Unarchive it first.")
    return context


@router.get("")
def list_projects(db: Db) -> list[ProjectOut]:
    """Every project that is not deleted, archived ones included, by name."""
    query = select(Project).where(Project.deleted_at.is_(None)).order_by(func.lower(Project.name))
    return [ProjectOut.model_validate(project) for project in db.scalars(query)]


@router.post("", status_code=status.HTTP_201_CREATED)
def create_project(body: ProjectCreate, db: Db) -> ProjectOut:
    active_context(db, body.context_id)
    project = Project(context_id=body.context_id, name=body.name, notes=body.notes)
    db.add(project)
    commit(db, duplicate(body.name))
    return ProjectOut.model_validate(project)


@router.put("/{project_id}")
def update_project(project_id: uuid.UUID, body: ProjectUpdate, db: Db) -> ProjectOut:
    project = load_for_write(db, Project, project_id, body.version)
    if not body.archived and (body.context_id != project.context_id or project.archived_at is not None):
        active_context(db, body.context_id)  # moving it, or unarchiving it
    if body.context_id != project.context_id:
        get_live(db, Context, body.context_id)
    if body.archived and project.archived_at is None:
        open_tasks = db.scalar(
            select(func.count())
            .select_from(Task)
            .where(Task.project_id == project.id, Task.deleted_at.is_(None), Task.status != "done")
        )
        if open_tasks:
            raise conflict(f"{project.name} has {plural(open_tasks, 'open task')}: finish, move or delete them first.")
    project.context_id = body.context_id
    project.name = body.name
    project.notes = body.notes
    project.archived_at = archived_at(project.archived_at, body.archived)
    commit(db, duplicate(body.name))
    return ProjectOut.model_validate(project)
