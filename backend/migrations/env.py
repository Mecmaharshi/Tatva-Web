"""Alembic environment.

The database comes from APP_DATABASE_URL, unless the caller (the tests) passes an
open connection in config.attributes["connection"].
"""

from logging.config import fileConfig

from alembic import context

from app.db import make_engine
from app.models import Base
from app.settings import get_settings

config = context.config
connection = config.attributes.get("connection")

if config.config_file_name is not None and connection is None:
    fileConfig(config.config_file_name, disable_existing_loggers=False)

target_metadata = Base.metadata


def run_offline() -> None:
    """`alembic upgrade head --sql`: print the SQL instead of running it."""
    context.configure(
        url=get_settings().database_url,
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
    )
    with context.begin_transaction():
        context.run_migrations()


def run_online(conn) -> None:
    context.configure(connection=conn, target_metadata=target_metadata)
    with context.begin_transaction():
        context.run_migrations()


if context.is_offline_mode():
    run_offline()
elif connection is not None:
    run_online(connection)
else:
    engine = make_engine(get_settings().database_url)
    try:
        with engine.connect() as conn:
            run_online(conn)
    finally:
        engine.dispose()
