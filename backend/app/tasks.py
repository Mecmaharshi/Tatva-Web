"""Tasks: capture, edit, file, reorder and soft-delete, and the task views (ADR 0006)."""

import decimal
import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Literal

from fastapi import APIRouter, HTTPException, Response, status
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import ColumnElement, func, select
from sqlalchemy.orm import Session

from app.db import Db
from app.models import Project, Task
from app.records import (
    STALE,
    Name,
    OptionalNotes,
    OptionalShortText,
    conflict,
    get_live,
    load_for_write,
    start_of_today_in_kolkata,
    today_in_kolkata,
    utcnow,
)

router = APIRouter(prefix="/api/tasks", tags=["tasks"])

Status = Literal["todo", "in_progress", "waiting", "done"]
View = Literal["inbox", "due", "waiting", "done_today"]


class TaskOut(BaseModel):
    """A task. Its position stays on the server; lists come back in order."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    project_id: uuid.UUID | None
    title: str
    notes: str | None
    status: Status
    due_date: date | None
    completed_at: datetime | None
    waiting_on: str | None
    version: int
    created_at: datetime
    updated_at: datetime


class TaskFields(BaseModel):
    """Everything about a task the user sets. A write replaces all of it (ADR 0005)."""

    title: Name
    project_id: uuid.UUID | None = None
    notes: OptionalNotes = None
    status: Status = "todo"
    due_date: date | None = None
    waiting_on: OptionalShortText = None


class TaskUpdate(TaskFields):
    version: int


class TaskMove(BaseModel):
    """Where a dragged task lands: right after one task, right before another, or both."""

    version: int
    after_id: uuid.UUID | None = Field(default=None, description="The task it now follows.")
    before_id: uuid.UUID | None = Field(default=None, description="The task it now precedes.")


def apply_fields(db: Session, task: Task, fields: TaskFields) -> None:
    if fields.project_id is not None:
        project = get_live(db, Project, fields.project_id)
        moving_in = fields.project_id != task.project_id
        if project.archived_at is not None and (moving_in or fields.status != "done"):
            raise conflict(f"{project.name} is archived. Unarchive it first.")
    if fields.status == "done":
        task.completed_at = task.completed_at if task.status == "done" else utcnow()
    else:
        task.completed_at = None
    task.title = fields.title
    task.project_id = fields.project_id
    task.notes = fields.notes
    task.status = fields.status
    task.due_date = fields.due_date
    task.waiting_on = fields.waiting_on if fields.status == "waiting" else None


def live_position(db: Session, task_id: uuid.UUID) -> Decimal:
    return get_live(db, Task, task_id).position


@router.get("")
def list_tasks(
    db: Db,
    view: View | None = None,
    project_id: uuid.UUID | None = None,
    context_id: uuid.UUID | None = None,
) -> list[TaskOut]:
    """One view, one project's tasks, or the open tasks of a context's active projects."""
    if sum(choice is not None for choice in (view, project_id, context_id)) != 1:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Give exactly one of view, project_id or context_id.")
    is_open = Task.status != "done"
    query = select(Task).where(Task.deleted_at.is_(None))
    order = [Task.position, Task.id]
    if view == "inbox":
        query = query.where(Task.project_id.is_(None), is_open)
    elif view == "due":
        query = query.where(is_open, Task.due_date <= today_in_kolkata())
    elif view == "waiting":
        query = query.where(Task.status == "waiting")
    elif view == "done_today":
        query = query.where(Task.completed_at >= start_of_today_in_kolkata())
        order = [Task.completed_at.desc()]
    elif project_id is not None:
        query = query.where(Task.project_id == project_id)
    else:
        query = query.join(Project, Task.project_id == Project.id).where(
            Project.context_id == context_id,
            Project.deleted_at.is_(None),
            Project.archived_at.is_(None),
            is_open,
        )
    return [TaskOut.model_validate(task) for task in db.scalars(query.order_by(*order))]


class TaskCounts(BaseModel):
    """What Home's tiles and folders show (ADR 0011): the size of each view, and the open
    tasks of each project and of each context's active projects."""

    inbox: int
    due: int
    overdue: int
    waiting: int
    done_today: int
    projects: dict[uuid.UUID, int]
    contexts: dict[uuid.UUID, int]


@router.get("/counts")
def count_tasks(db: Db) -> TaskCounts:
    """Counted with the same filters as list_tasks, so a tile always matches its list."""
    live = Task.deleted_at.is_(None)
    is_open = Task.status != "done"
    today = today_in_kolkata()

    def count(*conditions: ColumnElement[bool]) -> int:
        return db.scalar(select(func.count()).select_from(Task).where(live, *conditions)) or 0

    per_project = db.execute(
        select(Task.project_id, func.count())
        .where(live, is_open, Task.project_id.is_not(None))
        .group_by(Task.project_id)
    )
    per_context = db.execute(
        select(Project.context_id, func.count())
        .select_from(Task)
        .join(Project, Task.project_id == Project.id)
        .where(live, is_open, Project.deleted_at.is_(None), Project.archived_at.is_(None))
        .group_by(Project.context_id)
    )
    return TaskCounts(
        inbox=count(Task.project_id.is_(None), is_open),
        due=count(is_open, Task.due_date <= today),
        overdue=count(is_open, Task.due_date < today),
        waiting=count(Task.status == "waiting"),
        done_today=count(Task.completed_at >= start_of_today_in_kolkata()),
        projects={project_id: n for project_id, n in per_project},
        contexts={context_id: n for context_id, n in per_context},
    )


@router.post("", status_code=status.HTTP_201_CREATED)
def create_task(body: TaskFields, db: Db) -> TaskOut:
    """Capture a task. With no project it lands in the inbox. New tasks go to the end."""
    task = Task(position=(db.scalar(select(func.max(Task.position))) or 0) + 1)
    apply_fields(db, task, body)
    db.add(task)
    db.commit()
    return TaskOut.model_validate(task)


@router.put("/{task_id}")
def update_task(task_id: uuid.UUID, body: TaskUpdate, db: Db) -> TaskOut:
    task = load_for_write(db, Task, task_id, body.version)
    apply_fields(db, task, body)
    db.commit()
    return TaskOut.model_validate(task)


@router.post("/{task_id}/move")
def move_task(task_id: uuid.UUID, body: TaskMove, db: Db) -> TaskOut:
    """Reorder by dragging. Only the moved task changes (ADR 0006)."""
    if task_id in (body.after_id, body.before_id):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "A task cannot move next to itself.")
    task = load_for_write(db, Task, task_id, body.version)
    after = live_position(db, body.after_id) if body.after_id else None
    before = live_position(db, body.before_id) if body.before_id else None
    if after is not None and before is not None:
        if after >= before:
            raise conflict(STALE)  # the client's list is out of date
        # Exact while positions stay under 2,000 digits, which takes thousands of moves at one spot.
        with decimal.localcontext(prec=2000):
            task.position = (after + before) / 2
    elif after is not None:
        task.position = db.scalar(select(func.max(Task.position))) + 1
    elif before is not None:
        task.position = db.scalar(select(func.min(Task.position))) - 1
    else:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Give after_id, before_id or both.")
    db.commit()
    return TaskOut.model_validate(task)


@router.delete("/{task_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_task(task_id: uuid.UUID, version: int, db: Db) -> Response:
    """Soft delete: the row stays, marked deleted (ADR 0005)."""
    task = load_for_write(db, Task, task_id, version)
    task.deleted_at = utcnow()
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
