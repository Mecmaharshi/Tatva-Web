"""Backup snapshots (ADR 0007): the backup key, what a snapshot holds, its encryption, and restore."""

import base64
import binascii
import gzip
import hashlib
import json
import os
import uuid
from collections.abc import Callable
from datetime import date, datetime
from decimal import Decimal
from pathlib import Path
from typing import Any

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from sqlalchemy import Table, delete, insert, select, text
from sqlalchemy.orm import Session

from app import dpapi
from app.models import Context, Project, StudySession, Subject, Task
from app.records import utcnow

FORMAT = 1
# Every synced table, parents before children.
TABLES: list[Table] = [  # type: ignore[assignment]
    Context.__table__,
    Project.__table__,
    Task.__table__,
    Subject.__table__,
    StudySession.__table__,
]

# Reading snapshots made before a migration: each entry takes a snapshot's tables from one
# schema revision to the next. A migration that changes a synced table adds an entry here.
UPGRADES: dict[str, tuple[str, Callable[[dict[str, Any]], dict[str, Any]]]] = {
    "0004": ("0005", lambda tables: {**tables, "subject": [], "study_session": []}),  # 0005: the study timer
}

MAGIC = b"PWAB"  # "personal web app backup"
HEADER_VERSION = 1
HEADER_SIZE = len(MAGIC) + 1 + 8
NONCE_SIZE = 12


class BackupError(Exception):
    """A key or snapshot that can't be used. The message is for the user."""


# The backup key


def key_fingerprint(key: bytes) -> bytes:
    return hashlib.sha256(key).digest()[:8]


def format_key(key: bytes) -> str:
    """The key as groups of four base32 characters, for the emergency kit."""
    encoded = base64.b32encode(key).decode().rstrip("=")
    return "-".join(encoded[i : i + 4] for i in range(0, len(encoded), 4))


def parse_key(typed: str) -> bytes:
    cleaned = "".join(typed.split()).replace("-", "").upper()
    try:
        key = base64.b32decode(cleaned + "=" * (-len(cleaned) % 8))
    except binascii.Error:
        raise BackupError("That is not a backup key. Check it against your emergency kit.") from None
    if len(key) != 32:
        raise BackupError("That key has the wrong length. Check it against your emergency kit.")
    return key


def load_key(path: Path) -> bytes | None:
    return dpapi.unprotect(path.read_bytes()) if path.exists() else None


def save_key(path: Path, key: bytes) -> None:
    """Store the key, encrypted for this Windows account. Never overwrites an existing key."""
    try:
        with path.open("xb") as file:
            file.write(dpapi.protect(key))
    except FileExistsError:
        raise BackupError("A backup key already exists.") from None


# Encryption


def encrypt(data: bytes, key: bytes) -> bytes:
    header = MAGIC + bytes([HEADER_VERSION]) + key_fingerprint(key)
    nonce = os.urandom(NONCE_SIZE)
    return header + nonce + AESGCM(key).encrypt(nonce, data, header)


def decrypt(blob: bytes, key: bytes) -> bytes:
    header, nonce, ciphertext = blob[:HEADER_SIZE], blob[HEADER_SIZE : HEADER_SIZE + NONCE_SIZE], blob[HEADER_SIZE + NONCE_SIZE :]
    if not blob.startswith(MAGIC) or len(ciphertext) < 16:
        raise BackupError("This is not a backup file from this app.")
    if header[len(MAGIC)] != HEADER_VERSION:
        raise BackupError("This backup file has a format this version of the app can't read.")
    if header[len(MAGIC) + 1 :] != key_fingerprint(key):
        raise BackupError("This backup was made with a different backup key.")
    try:
        return AESGCM(key).decrypt(nonce, ciphertext, header)
    except InvalidTag:
        raise BackupError("This backup file is damaged.") from None


# Snapshots


def schema_revision(db: Session) -> str:
    return db.scalar(text("SELECT version_num FROM alembic_version")) or ""


def build(db: Session) -> dict[str, Any]:
    """Every row of the synced tables, deleted ones included. Run it in one transaction."""
    return {
        "format": FORMAT,
        "schema_revision": schema_revision(db),
        "created_at": utcnow(),
        "tables": {table.name: [dict(row) for row in db.execute(select(table).order_by(table.c.id)).mappings()] for table in TABLES},
    }


def _encode(value: object) -> str:
    if isinstance(value, (uuid.UUID, Decimal)):
        return str(value)
    if isinstance(value, (datetime, date)):
        return value.isoformat()
    raise TypeError(f"Can't put {type(value).__name__} in a snapshot.")


def to_json(snapshot: dict[str, Any], readable: bool = False) -> bytes:
    return json.dumps(snapshot, default=_encode, ensure_ascii=False, indent=2 if readable else None).encode()


def pack(db: Session, key: bytes) -> bytes:
    return encrypt(gzip.compress(to_json(build(db))), key)


def unpack(blob: bytes, key: bytes) -> dict[str, Any]:
    try:
        snapshot = json.loads(gzip.decompress(decrypt(blob, key)))
    except (OSError, EOFError, ValueError):
        raise BackupError("This backup file is damaged.") from None
    if not isinstance(snapshot, dict) or snapshot.get("format") != FORMAT:
        raise BackupError("This backup has a format this version of the app can't read.")
    while step := UPGRADES.get(snapshot.get("schema_revision")):
        revision, upgrade_tables = step
        snapshot = {**snapshot, "schema_revision": revision, "tables": upgrade_tables(snapshot.get("tables") or {})}
    return snapshot


_PARSERS = {uuid.UUID: uuid.UUID, datetime: datetime.fromisoformat, date: date.fromisoformat, Decimal: Decimal}


def _decode_row(table: Table, row: object) -> dict[str, Any]:
    if not isinstance(row, dict) or not set(row) <= set(table.c.keys()):
        raise BackupError(f"The backup's {table.name} rows don't match this database.")
    decoded = {}
    for column in table.c:
        value = row.get(column.name)
        parse = _PARSERS.get(column.type.python_type)
        decoded[column.name] = parse(value) if parse and value is not None else value
    return decoded


def check_revision(db: Session, snapshot: dict[str, Any]) -> None:
    current = schema_revision(db)
    if snapshot.get("schema_revision") != current:
        raise BackupError(
            f"This backup is from database version {snapshot.get('schema_revision')}, "
            f"and the app is at {current}. Restoring across versions isn't supported yet."
        )


def lock(db: Session) -> None:
    """Block other writes to the synced tables until this transaction ends."""
    db.execute(text("LOCK TABLE " + ", ".join(table.name for table in TABLES) + " IN EXCLUSIVE MODE"))


def restore(db: Session, snapshot: dict[str, Any]) -> dict[str, int]:
    """Replace every synced row with the snapshot's. The caller commits, or rolls back for a test."""
    check_revision(db, snapshot)
    tables = snapshot.get("tables")
    if not isinstance(tables, dict):
        raise BackupError("This backup file is damaged.")
    lock(db)
    for table in reversed(TABLES):
        db.execute(delete(table))
    counts = {}
    for table in TABLES:
        try:
            rows = [_decode_row(table, row) for row in tables.get(table.name, [])]
        except (TypeError, ValueError):
            raise BackupError(f"The backup's {table.name} rows don't match this database.") from None
        if rows:
            db.execute(insert(table), rows)
        counts[table.name] = len(rows)
    return counts
