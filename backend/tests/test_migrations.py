from alembic import command
from alembic.autogenerate import compare_metadata
from alembic.runtime.migration import MigrationContext
from sqlalchemy import inspect

from app.models import Base

from .conftest import alembic_config


def test_migrations_downgrade_and_upgrade(engine):
    with engine.begin() as conn:
        command.downgrade(alembic_config(conn), "base")
        assert set(inspect(conn).get_table_names()) <= {"alembic_version"}
        command.upgrade(alembic_config(conn), "head")
        assert {"app_login", "app_session"} <= set(inspect(conn).get_table_names())


def test_models_match_migrations(engine):
    """The SQLAlchemy models and the migrated schema must not drift apart."""
    with engine.connect() as conn:
        diff = compare_metadata(MigrationContext.configure(conn), Base.metadata)
    assert diff == []
