"""Backups (ADR 0007): the backup key, Google accounts, backing up on a schedule or on demand,
retention, restore and export."""

import hashlib
import logging
import re
import secrets
import threading
import time
import uuid
from collections.abc import Iterable, Mapping
from datetime import UTC, datetime
from typing import Literal

from fastapi import APIRouter, FastAPI, HTTPException, Request, Response, status
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse, PlainTextResponse, RedirectResponse
from pydantic import BaseModel, ConfigDict
from sqlalchemy import func, select
from sqlalchemy.exc import DataError, IntegrityError
from sqlalchemy.orm import Session

from app import dpapi, gdrive, snapshot
from app.db import Db, SessionLocal
from app.gdrive import GoogleError
from app.models import BackupAccount, BackupRun
from app.records import KOLKATA, start_of_today_in_kolkata, today_in_kolkata, utcnow
from app.settings import Settings, get_settings
from app.snapshot import BackupError

logger = logging.getLogger(__name__)
router = APIRouter(tags=["backups"])

FOLDER_NAME = "Personal web app backups"
FILE_NAME = re.compile(r"backup-(\d{8}T\d{6}Z)\.enc")  # only files matching this are ever trashed
KEEP_DAYS = 14
KEEP_MONTHS = 6
FIRST_CHECK = 60  # seconds after the server starts
CHECK_EVERY = 30 * 60
SIGN_IN_TIME = 10 * 60
MAX_RESTORE_FILE = 100 * 1024 * 1024

# One backup or restore at a time.
_busy = threading.Lock()
# Sign-ins in progress: state -> (PKCE verifier, the app origin to return to, expiry on time.monotonic()).
_sign_ins: dict[str, tuple[str, str, float]] = {}


def install(app: FastAPI) -> None:
    """Turn backup and Google errors into JSON responses whose detail the page shows."""

    async def backup_error(request: Request, error: Exception) -> JSONResponse:
        return JSONResponse({"detail": str(error)}, status_code=status.HTTP_400_BAD_REQUEST)

    async def google_error(request: Request, error: Exception) -> JSONResponse:
        return JSONResponse({"detail": str(error)}, status_code=status.HTTP_502_BAD_GATEWAY)

    app.add_exception_handler(BackupError, backup_error)
    app.add_exception_handler(GoogleError, google_error)


def busy() -> HTTPException:
    return HTTPException(status.HTTP_409_CONFLICT, "A backup or restore is already running. Try again in a moment.")


def require_key(settings: Settings) -> bytes:
    key = snapshot.load_key(settings.backup_key_file)
    if key is None:
        raise HTTPException(
            status.HTTP_409_CONFLICT, "Create a backup key first, or enter the one from your emergency kit."
        )
    return key


def google_client(settings: Settings) -> tuple[str, str]:
    if not settings.google_client_id or not settings.google_client_secret:
        raise GoogleError(
            "Google isn't set up: add APP_GOOGLE_CLIENT_ID and APP_GOOGLE_CLIENT_SECRET to backend/.env "
            "(see README.md), then restart the server."
        )
    return settings.google_client_id, settings.google_client_secret


def redirect_uri(settings: Settings) -> str:
    """Google's loopback redirect for desktop apps: the bare origin, handled at / (main.py)."""
    return f"http://127.0.0.1:{settings.port}"


def access_token(settings: Settings, account: BackupAccount) -> str:
    client_id, client_secret = google_client(settings)
    return gdrive.access_token(client_id, client_secret, dpapi.unprotect(account.refresh_token).decode())


def get_account(db: Session, account_id: uuid.UUID) -> BackupAccount:
    account = db.get(BackupAccount, account_id)
    if account is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "That Google account is not connected.")
    return account


# Retention


def files_to_trash(names: Iterable[str]) -> list[str]:
    """This app's snapshots outside retention. Kept: the newest of each of the 14 most recent
    days that have one, and of each of the 6 most recent months that have one (Asia/Kolkata)."""
    stamped = []
    for name in names:
        if match := FILE_NAME.fullmatch(name):
            when = datetime.strptime(match[1], "%Y%m%dT%H%M%SZ").replace(tzinfo=UTC).astimezone(KOLKATA)
            stamped.append((when, name))
    stamped.sort(reverse=True)
    keep: set[str] = set()
    days: list[object] = []
    months: list[object] = []
    for when, name in stamped:
        if when.date() not in days and len(days) < KEEP_DAYS:
            days.append(when.date())
            keep.add(name)
        if (when.year, when.month) not in months and len(months) < KEEP_MONTHS:
            months.append((when.year, when.month))
            keep.add(name)
    return [name for _, name in stamped if name not in keep]


# Backing up


def backed_up_today(db: Session, email: str) -> bool:
    return bool(
        db.scalar(
            select(func.count())
            .select_from(BackupRun)
            .where(
                BackupRun.account_email == email,
                BackupRun.status == "ok",
                BackupRun.finished_at >= start_of_today_in_kolkata(),
            )
        )
    )


def back_up_to(
    db: Session, settings: Settings, account: BackupAccount, name: str, data: bytes, trigger: str
) -> BackupRun:
    run = BackupRun(
        account_email=account.email, trigger=trigger, started_at=utcnow(), file_name=name, size_bytes=len(data)
    )
    try:
        token = access_token(settings, account)
        if not account.folder_id or not gdrive.folder_usable(token, account.folder_id):
            account.folder_id = gdrive.create_folder(token, FOLDER_NAME)
        uploaded = gdrive.upload(token, account.folder_id, name, data)
        if uploaded.get("md5Checksum") != hashlib.md5(data, usedforsecurity=False).hexdigest():
            raise GoogleError("Drive's copy doesn't match what was sent. The next backup will try again.")
        run.status = "ok"
        try:
            files = gdrive.list_files(token, account.folder_id)
            ids = {file["name"]: file["id"] for file in files}
            for old in files_to_trash(ids):
                gdrive.trash(token, ids[old])
        except GoogleError as error:
            run.error = f"Backed up, but old backups weren't cleaned up: {error}"
    except GoogleError as error:
        run.status = "failed"
        run.error = str(error)
    except Exception:
        logger.exception("Backup to %s failed.", account.email)
        run.status = "failed"
        run.error = "Unexpected error; see backend/logs/server.log."
    run.finished_at = utcnow()
    db.add(run)
    return run


def run_backup(trigger: Literal["scheduled", "manual"], only_due: bool) -> list[BackupRun]:
    """Back up to every account, or with only_due to those with no backup yet today.
    The caller holds _busy."""
    settings = get_settings()
    key = require_key(settings)
    with SessionLocal() as db:
        accounts = list(db.scalars(select(BackupAccount).order_by(BackupAccount.email)))
        if only_due:
            accounts = [account for account in accounts if not backed_up_today(db, account.email)]
        if not accounts:
            return []
        db.commit()
        # One snapshot for every account, read in one consistent transaction.
        db.connection(execution_options={"isolation_level": "REPEATABLE READ"})
        data = snapshot.pack(db, key)
        db.rollback()
        name = f"backup-{utcnow():%Y%m%dT%H%M%SZ}.enc"
        runs = [back_up_to(db, settings, account, name, data, trigger) for account in accounts]
        db.commit()
        return runs


def scheduler(stop: threading.Event) -> None:
    """Runs in a thread while the server runs (main.py): a minute after start and then every
    30 minutes, back up to each account that has no successful backup yet today."""
    wait = FIRST_CHECK
    while not stop.wait(wait):
        wait = CHECK_EVERY
        if not get_settings().backup_key_file.exists() or not _busy.acquire(blocking=False):
            continue
        try:
            for run in run_backup("scheduled", only_due=True):
                logger.info("Scheduled backup to %s: %s %s", run.account_email, run.status, run.error or "")
        except Exception:
            logger.exception("Scheduled backup failed.")
        finally:
            _busy.release()


# Status, key and accounts


class AccountOut(BaseModel):
    id: uuid.UUID
    email: str
    created_at: datetime
    last_ok_at: datetime | None
    last_error: str | None


class RunOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    account_email: str
    trigger: str
    status: str
    started_at: datetime
    finished_at: datetime
    file_name: str | None
    size_bytes: int | None
    error: str | None


class BackupStatus(BaseModel):
    key_exists: bool
    google_configured: bool
    accounts: list[AccountOut]
    runs: list[RunOut]
    running: bool


@router.get("/api/backups")
def backup_status(db: Db) -> BackupStatus:
    settings = get_settings()
    accounts = []
    for account in db.scalars(select(BackupAccount).order_by(BackupAccount.email)):
        runs = select(BackupRun).where(BackupRun.account_email == account.email)
        last_ok = db.scalars(runs.where(BackupRun.status == "ok").order_by(BackupRun.finished_at.desc())).first()
        latest = db.scalars(runs.order_by(BackupRun.finished_at.desc())).first()
        accounts.append(
            AccountOut(
                id=account.id,
                email=account.email,
                created_at=account.created_at,
                last_ok_at=last_ok.finished_at if last_ok else None,
                last_error=latest.error if latest and latest.status == "failed" else None,
            )
        )
    runs = db.scalars(select(BackupRun).order_by(BackupRun.finished_at.desc()).limit(20))
    return BackupStatus(
        key_exists=settings.backup_key_file.exists(),
        google_configured=bool(settings.google_client_id and settings.google_client_secret),
        accounts=accounts,
        runs=[RunOut.model_validate(run) for run in runs],
        running=_busy.locked(),
    )


class KeyOut(BaseModel):
    key: str


class KeyIn(BaseModel):
    key: str


@router.post("/api/backups/key", status_code=status.HTTP_201_CREATED)
def create_key() -> KeyOut:
    key = secrets.token_bytes(32)
    snapshot.save_key(get_settings().backup_key_file, key)
    return KeyOut(key=snapshot.format_key(key))


@router.post("/api/backups/key/import", status_code=status.HTTP_204_NO_CONTENT)
def import_key(body: KeyIn) -> Response:
    """On a new laptop: the key from the emergency kit, so old backups can be restored."""
    snapshot.save_key(get_settings().backup_key_file, snapshot.parse_key(body.key))
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/api/backups/key")
def show_key() -> KeyOut:
    return KeyOut(key=snapshot.format_key(require_key(get_settings())))


@router.post("/api/backups/run")
def back_up_now(db: Db) -> list[RunOut]:
    settings = get_settings()
    require_key(settings)
    google_client(settings)
    if not db.scalar(select(func.count()).select_from(BackupAccount)):
        raise HTTPException(status.HTTP_409_CONFLICT, "Connect a Google account first.")
    if not _busy.acquire(blocking=False):
        raise busy()
    try:
        runs = run_backup("manual", only_due=False)
    finally:
        _busy.release()
    return [RunOut.model_validate(run) for run in runs]


class ConnectOut(BaseModel):
    auth_url: str


@router.post("/api/backups/connect")
def connect(request: Request) -> ConnectOut:
    """Start connecting a Google account. The page sends the browser to the returned URL."""
    settings = get_settings()
    client_id, _ = google_client(settings)
    now = time.monotonic()
    for expired in [state for state, (_, _, expires) in _sign_ins.items() if expires < now]:
        del _sign_ins[expired]
    state = secrets.token_urlsafe(32)
    verifier, challenge = gdrive.new_pkce()
    # The security middleware has checked that Origin is this app's own (127.0.0.1, or Vite in development).
    _sign_ins[state] = (verifier, request.headers["origin"], now + SIGN_IN_TIME)
    return ConnectOut(auth_url=gdrive.auth_url(client_id, redirect_uri(settings), state, challenge))


def finish_sign_in(params: Mapping[str, str]) -> Response:
    """Google sends the browser back to http://127.0.0.1:<port>/?state=…&code=… (main.py routes it here).
    A single-use state from connect() and the PKCE verifier tie it to a sign-in this app started."""
    pending = _sign_ins.pop(params.get("state", ""), None)
    if pending is None or pending[2] < time.monotonic():
        return sign_in_failed("This sign-in has expired or was already used.")
    verifier, return_to, _ = pending
    if "code" not in params:
        return sign_in_failed(f"Google did not connect the account ({params.get('error', 'no code')}).")
    settings = get_settings()
    try:
        client_id, client_secret = google_client(settings)
        tokens = gdrive.exchange_code(client_id, client_secret, params["code"], verifier, redirect_uri(settings))
        email = gdrive.account_email(tokens["access_token"])
    except GoogleError as error:
        return sign_in_failed(str(error))
    with SessionLocal() as db:
        account = db.scalar(select(BackupAccount).where(BackupAccount.email == email))
        if account is None:
            account = BackupAccount(email=email, refresh_token=b"")
            db.add(account)
        account.refresh_token = dpapi.protect(tokens["refresh_token"].encode())
        db.commit()
    return RedirectResponse(f"{return_to}/#/backups", status_code=status.HTTP_303_SEE_OTHER)


def sign_in_failed(reason: str) -> PlainTextResponse:
    return PlainTextResponse(
        f"{reason}\n\nClose this tab, go back to the app's Backups page and try again.",
        status_code=status.HTTP_400_BAD_REQUEST,
    )


@router.delete("/api/backups/accounts/{account_id}", status_code=status.HTTP_204_NO_CONTENT)
def disconnect(account_id: uuid.UUID, db: Db) -> Response:
    """Stop backing up to an account. Its backups stay in its Drive."""
    account = get_account(db, account_id)
    try:
        gdrive.revoke(dpapi.unprotect(account.refresh_token).decode())
    except GoogleError:
        pass  # already revoked, or Google is unreachable: forget the account anyway
    db.delete(account)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


class FileOut(BaseModel):
    id: str
    name: str
    size: int | None
    created_at: datetime


@router.get("/api/backups/accounts/{account_id}/files")
def list_backup_files(account_id: uuid.UUID, db: Db) -> list[FileOut]:
    """The snapshots in an account's backup folder, newest first."""
    account = get_account(db, account_id)
    if not account.folder_id:
        return []
    files = gdrive.list_files(access_token(get_settings(), account), account.folder_id)
    return [
        FileOut(id=f["id"], name=f["name"], size=int(f["size"]) if "size" in f else None, created_at=f["createdTime"])
        for f in files
        if FILE_NAME.fullmatch(f["name"])
    ]


# Restore and export


class RestoreIn(BaseModel):
    account_id: uuid.UUID
    file_id: str
    test: bool = False


class RestoreOut(BaseModel):
    tested: bool
    counts: dict[str, int]
    safety_copy: str | None


def restore(blob: bytes, test: bool) -> RestoreOut:
    """Restore a snapshot, or with test=True run the same restore and roll it back."""
    settings = get_settings()
    data = snapshot.unpack(blob, require_key(settings))
    if not _busy.acquire(blocking=False):
        raise busy()
    try:
        with SessionLocal() as db:
            snapshot.check_revision(db, data)
            safety_copy = None
            if not test:
                snapshot.lock(db)  # so the safety copy holds exactly what the restore replaces
                settings.safety_copy_dir.mkdir(parents=True, exist_ok=True)
                path = settings.safety_copy_dir / f"before-restore-{utcnow():%Y%m%dT%H%M%SZ}.enc"
                path.write_bytes(snapshot.pack(db, require_key(settings)))
                safety_copy = str(path)
            try:
                counts = snapshot.restore(db, data)
                db.flush()
            except (IntegrityError, DataError):
                db.rollback()
                raise BackupError("The backup's rows break this database's rules, so nothing was changed.") from None
            if test:
                db.rollback()
            else:
                db.commit()
    finally:
        _busy.release()
    return RestoreOut(tested=test, counts=counts, safety_copy=safety_copy)


@router.post("/api/backups/restore")
def restore_from_drive(body: RestoreIn, db: Db) -> RestoreOut:
    account = get_account(db, body.account_id)
    blob = gdrive.download(access_token(get_settings(), account), body.file_id)
    return restore(blob, body.test)


@router.post("/api/backups/restore-file")
async def restore_from_file(request: Request, test: bool = False) -> RestoreOut:
    """Restore a snapshot file downloaded from Drive by hand, or a safety copy."""
    blob = await request.body()
    if len(blob) > MAX_RESTORE_FILE:
        raise HTTPException(status.HTTP_413_CONTENT_TOO_LARGE, "That file is too large to be a backup.")
    return await run_in_threadpool(restore, blob, test)


@router.get("/api/export")
def export(db: Db) -> Response:
    """Every synced row as readable, unencrypted JSON (ADR 0007)."""
    db.connection(execution_options={"isolation_level": "REPEATABLE READ"})
    data = snapshot.to_json(snapshot.build(db), readable=True)
    name = f"personal-web-app-export-{today_in_kolkata()}.json"
    return Response(data, media_type="application/json", headers={"Content-Disposition": f'attachment; filename="{name}"'})
