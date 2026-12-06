from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, LargeBinary, MetaData, SmallInteger, Text, func
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

# Stable constraint names, so migrations can refer to them.
NAMING_CONVENTION = {
    "ix": "ix_%(table_name)s_%(column_0_N_name)s",
    "uq": "uq_%(table_name)s_%(column_0_N_name)s",
    "ck": "ck_%(table_name)s_%(constraint_name)s",
    "fk": "fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s",
    "pk": "pk_%(table_name)s",
}


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention=NAMING_CONVENTION)
    type_annotation_map = {datetime: DateTime(timezone=True)}


# The auth tables below are the server's own state. They never sync, so they do
# not have the sync-ready columns of ADR 0005 (ADR 0004).


class AppLogin(Base):
    """The app login password's Argon2id hash: a single row, id 1."""

    __tablename__ = "app_login"
    __table_args__ = (CheckConstraint("id = 1", name="single_row"),)

    id: Mapped[int] = mapped_column(SmallInteger, primary_key=True, autoincrement=False)
    password_hash: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(server_default=func.now())


class AppSession(Base):
    """A logged-in browser session. Only the SHA-256 of the cookie's token is stored."""

    __tablename__ = "app_session"

    token_hash: Mapped[bytes] = mapped_column(LargeBinary, primary_key=True)
    csrf_token: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime]
    last_seen_at: Mapped[datetime]
    expires_at: Mapped[datetime]
