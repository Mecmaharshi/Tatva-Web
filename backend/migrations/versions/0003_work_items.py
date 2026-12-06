"""Work items: contexts, projects and tasks, with the four starting contexts (ADR 0005, ADR 0006)

Revision ID: 0003
Revises: 0002
Create Date: 2026-12-07
"""

import uuid

import sqlalchemy as sa
from alembic import op

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None

STARTING_CONTEXTS = ("personal", "dentsu", "freelance", "LLP")
NOT_DELETED = sa.text("deleted_at IS NULL")
OPEN_AND_NOT_DELETED = sa.text("deleted_at IS NULL AND status <> 'done'")


def synced_columns() -> list[sa.Column]:
    """The columns every synced table has (ADR 0005)."""
    return [
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
    ]


def upgrade() -> None:
    context = op.create_table(
        "context",
        *synced_columns(),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("archived_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint("btrim(name) <> ''", name=op.f("ck_context_name_not_empty")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_context")),
    )
    op.create_index("uq_context_name", "context", [sa.text("lower(name)")], unique=True, postgresql_where=NOT_DELETED)

    op.create_table(
        "project",
        *synced_columns(),
        sa.Column("context_id", sa.Uuid(), nullable=False),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("archived_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint("btrim(name) <> ''", name=op.f("ck_project_name_not_empty")),
        sa.ForeignKeyConstraint(
            ["context_id"], ["context.id"], name=op.f("fk_project_context_id_context"), ondelete="RESTRICT"
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_project")),
    )
    op.create_index(
        "uq_project_context_id_name",
        "project",
        ["context_id", sa.text("lower(name)")],
        unique=True,
        postgresql_where=NOT_DELETED,
    )

    op.create_table(
        "task",
        *synced_columns(),
        sa.Column("project_id", sa.Uuid(), nullable=True),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("status", sa.Text(), server_default="todo", nullable=False),
        sa.Column("due_date", sa.Date(), nullable=True),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("waiting_on", sa.Text(), nullable=True),
        sa.Column("position", sa.Numeric(), nullable=False),
        sa.CheckConstraint("btrim(title) <> ''", name=op.f("ck_task_title_not_empty")),
        sa.CheckConstraint("status IN ('todo', 'in_progress', 'waiting', 'done')", name=op.f("ck_task_status")),
        sa.CheckConstraint(
            "(status = 'done') = (completed_at IS NOT NULL)", name=op.f("ck_task_completed_at_iff_done")
        ),
        sa.CheckConstraint(
            "status = 'waiting' OR waiting_on IS NULL", name=op.f("ck_task_waiting_on_only_when_waiting")
        ),
        sa.ForeignKeyConstraint(
            ["project_id"], ["project.id"], name=op.f("fk_task_project_id_project"), ondelete="RESTRICT"
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_task")),
    )
    op.create_index(
        "ix_task_open_project_id_status", "task", ["project_id", "status"], postgresql_where=OPEN_AND_NOT_DELETED
    )
    op.create_index("ix_task_open_due_date", "task", ["due_date"], postgresql_where=OPEN_AND_NOT_DELETED)

    op.bulk_insert(context, [{"id": uuid.uuid7(), "name": name, "version": 1} for name in STARTING_CONTEXTS])


def downgrade() -> None:
    op.drop_table("task")
    op.drop_table("project")
    op.drop_table("context")
