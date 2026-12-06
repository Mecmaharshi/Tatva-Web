from collections.abc import Iterator
from typing import Annotated

from fastapi import Depends
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker

from app.settings import get_settings

# Every connection works in UTC: timestamps are stored and compared in UTC.
engine = create_engine(
    get_settings().database_url, connect_args={"options": "-c timezone=UTC"}, pool_pre_ping=True
)
SessionLocal = sessionmaker(engine, expire_on_commit=False)


def get_db() -> Iterator[Session]:
    with SessionLocal() as db:
        yield db


Db = Annotated[Session, Depends(get_db)]
