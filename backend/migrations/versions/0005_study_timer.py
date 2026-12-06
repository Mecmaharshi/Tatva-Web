"""Study timer: subjects and study sessions (ADR 0005, ADR 0008)

Revision ID: 0005
Revises: 0004
Create Date: 2026-12-07
"""

import sqlalchemy as sa
from alembic import op

revision = "0005"
down_revision = "0004"
branch_labels = None
depends_on = None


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
    op.create_table(
        "subject",
        *synced_columns(),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("archived_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint("btrim(name) <> ''", name=op.f("ck_subject_name_not_empty")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_subject")),
    )
    op.create_index(
        "uq_subject_name", "subject", [sa.text("lower(name)")], unique=True, postgresql_where=sa.text("deleted_at IS NULL")
    )

    op.create_table(
        "study_session",
        *synced_columns(),
        sa.Column("subject_id", sa.Uuid(), nullable=False),
        sa.Column("mode", sa.Text(), nullable=False),
        sa.Column("planned_seconds", sa.Integer(), nullable=True),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("paused_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("paused_seconds", sa.Integer(), server_default="0", nullable=False),
        sa.Column("pause_count", sa.Integer(), server_default="0", nullable=False),
        sa.Column("ended_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("note", sa.Text(), nullable=True),
        sa.CheckConstraint("mode IN ('countdown', 'stopwatch')", name=op.f("ck_study_session_mode")),
        sa.CheckConstraint(
            "(mode = 'countdown') = (planned_seconds IS NOT NULL)", name=op.f("ck_study_session_planned_only_for_countdown")
        ),
        sa.CheckConstraint(
            "planned_seconds IS NULL OR planned_seconds > 0", name=op.f("ck_study_session_planned_positive")
        ),
        sa.CheckConstraint(
            "paused_seconds >= 0 AND pause_count >= 0", name=op.f("ck_study_session_pauses_not_negative")
        ),
        sa.CheckConstraint(
            "ended_at IS NULL OR paused_at IS NULL", name=op.f("ck_study_session_not_paused_once_ended")
        ),
        sa.CheckConstraint("ended_at IS NULL OR ended_at >= started_at", name=op.f("ck_study_session_ends_after_start")),
        sa.ForeignKeyConstraint(
            ["subject_id"], ["subject.id"], name=op.f("fk_study_session_subject_id_subject"), ondelete="RESTRICT"
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_study_session")),
    )
    # At most one open session: not ended and not deleted.
    op.create_index(
        "uq_study_session_one_open",
        "study_session",
        [sa.text("(true)")],
        unique=True,
        postgresql_where=sa.text("ended_at IS NULL AND deleted_at IS NULL"),
    )


def downgrade() -> None:
    op.drop_table("study_session")
    op.drop_table("subject")
