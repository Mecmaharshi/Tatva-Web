import uuid
from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, LargeBinary, MetaData, Numeric, Text, func, text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

# Stable constraint names, so migrations can refer to them.
NAMING_CONVENTION = {
    "ix": "ix_%(table_name)s_%(column_0_N_name)s",
    "uq": "uq_%(table_name)s_%(column_0_N_name)s",
    "ck": "ck_%(table_name)s_%(constraint_name)s",
    "fk": "fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s",
    "pk": "pk_%(table_name)s",
}

TASK_STATUSES = ("todo", "in_progress", "waiting", "done")
NOT_DELETED = text("deleted_at IS NULL")


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention=NAMING_CONVENTION)
    type_annotation_map = {datetime: DateTime(timezone=True), str: Text}


class SyncedRecord:
    """The columns every synced table has (ADR 0005)."""

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid7)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(server_default=func.now())
    version: Mapped[int] = mapped_column(default=1)
    deleted_at: Mapped[datetime | None]


class Context(SyncedRecord, Base):
    __tablename__ = "context"
    __table_args__ = (
        CheckConstraint("btrim(name) <> ''", name="name_not_empty"),
        Index("uq_context_name", func.lower(text("name")), unique=True, postgresql_where=NOT_DELETED),
    )

    name: Mapped[str]
    archived_at: Mapped[datetime | None]


class Project(SyncedRecord, Base):
    __tablename__ = "project"
    __table_args__ = (
        CheckConstraint("btrim(name) <> ''", name="name_not_empty"),
        Index(
            "uq_project_context_id_name",
            "context_id",
            func.lower(text("name")),
            unique=True,
            postgresql_where=NOT_DELETED,
        ),
    )

    context_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("context.id", ondelete="RESTRICT"))
    name: Mapped[str]
    notes: Mapped[str | None]
    archived_at: Mapped[datetime | None]


class Task(SyncedRecord, Base):
    __tablename__ = "task"
    __table_args__ = (
        CheckConstraint("btrim(title) <> ''", name="title_not_empty"),
        CheckConstraint(f"status IN {TASK_STATUSES}", name="status"),
        CheckConstraint("(status = 'done') = (completed_at IS NOT NULL)", name="completed_at_iff_done"),
        CheckConstraint("status = 'waiting' OR waiting_on IS NULL", name="waiting_on_only_when_waiting"),
        # Open tasks only, skipping deleted rows: these serve the views (ADR 0006).
        Index(
            "ix_task_open_project_id_status",
            "project_id",
            "status",
            postgresql_where=text("deleted_at IS NULL AND status <> 'done'"),
        ),
        Index("ix_task_open_due_date", "due_date", postgresql_where=text("deleted_at IS NULL AND status <> 'done'")),
    )

    project_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("project.id", ondelete="RESTRICT"))
    title: Mapped[str]
    notes: Mapped[str | None]
    status: Mapped[str] = mapped_column(default="todo", server_default="todo")
    due_date: Mapped[date | None]
    completed_at: Mapped[datetime | None]
    waiting_on: Mapped[str | None]
    position: Mapped[Decimal] = mapped_column(Numeric)


STUDY_MODES = ("countdown", "stopwatch")


class Subject(SyncedRecord, Base):
    """A study subject (ADR 0008). Managed like a context: archived, never deleted."""

    __tablename__ = "subject"
    __table_args__ = (
        CheckConstraint("btrim(name) <> ''", name="name_not_empty"),
        Index("uq_subject_name", func.lower(text("name")), unique=True, postgresql_where=NOT_DELETED),
    )

    name: Mapped[str]
    archived_at: Mapped[datetime | None]


class StudySession(SyncedRecord, Base):
    """One timed block of study (ADR 0008). Actual time = ended_at - started_at - paused_seconds."""

    __tablename__ = "study_session"
    __table_args__ = (
        CheckConstraint(f"mode IN {STUDY_MODES}", name="mode"),
        CheckConstraint("(mode = 'countdown') = (planned_seconds IS NOT NULL)", name="planned_only_for_countdown"),
        CheckConstraint("planned_seconds IS NULL OR planned_seconds > 0", name="planned_positive"),
        CheckConstraint("paused_seconds >= 0 AND pause_count >= 0", name="pauses_not_negative"),
        CheckConstraint("ended_at IS NULL OR paused_at IS NULL", name="not_paused_once_ended"),
        CheckConstraint("ended_at IS NULL OR ended_at >= started_at", name="ends_after_start"),
        # At most one open session: not ended and not deleted.
        Index(
            "uq_study_session_one_open",
            text("(true)"),
            unique=True,
            postgresql_where=text("ended_at IS NULL AND deleted_at IS NULL"),
        ),
    )

    subject_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("subject.id", ondelete="RESTRICT"))
    mode: Mapped[str]
    planned_seconds: Mapped[int | None]
    started_at: Mapped[datetime]
    paused_at: Mapped[datetime | None]
    paused_seconds: Mapped[int] = mapped_column(default=0, server_default="0")
    pause_count: Mapped[int] = mapped_column(default=0, server_default="0")
    ended_at: Mapped[datetime | None]
    note: Mapped[str | None]


# The server's own state for backups (ADR 0007): never synced and never backed up.


class BackupAccount(Base):
    """A Google account that receives backups."""

    __tablename__ = "backup_account"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid7)
    email: Mapped[str] = mapped_column(unique=True)
    refresh_token: Mapped[bytes] = mapped_column(LargeBinary)  # encrypted with Windows DPAPI
    folder_id: Mapped[str | None]  # the Drive folder the app created for backups
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


class BackupRun(Base):
    """One backup to one account, kept as a log."""

    __tablename__ = "backup_run"
    __table_args__ = (
        CheckConstraint("trigger IN ('scheduled', 'manual')", name="trigger"),
        CheckConstraint("status IN ('ok', 'failed')", name="status"),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid7)
    account_email: Mapped[str]
    trigger: Mapped[str]
    status: Mapped[str]
    started_at: Mapped[datetime]
    finished_at: Mapped[datetime]
    file_name: Mapped[str | None]
    size_bytes: Mapped[int | None]
    error: Mapped[str | None]
