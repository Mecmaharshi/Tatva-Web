from collections.abc import Iterator
from typing import Annotated

from fastapi import Depends, Request
from sqlalchemy import Engine, create_engine
from sqlalchemy.orm import Session


def make_engine(url: str) -> Engine:
    # Every connection works in UTC: timestamps are stored and compared in UTC.
    return create_engine(url, connect_args={"options": "-c timezone=UTC"}, pool_pre_ping=True)


def get_db(request: Request) -> Iterator[Session]:
    with request.app.state.sessionmaker() as db:
        yield db


Db = Annotated[Session, Depends(get_db)]
