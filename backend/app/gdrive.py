"""Google sign-in (OAuth for a desktop app, with PKCE) and the few Drive calls backups need
(ADR 0007). Plain HTTPS through the standard library: no Google client library."""

import base64
import hashlib
import json
import secrets
import urllib.error
import urllib.parse
import urllib.request
from email.message import Message
from typing import Any

AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
TOKEN_URL = "https://oauth2.googleapis.com/token"
REVOKE_URL = "https://oauth2.googleapis.com/revoke"
DRIVE = "https://www.googleapis.com/drive/v3"
UPLOAD = "https://www.googleapis.com/upload/drive/v3"
SCOPE = "https://www.googleapis.com/auth/drive.file"  # only files this app creates
FOLDER_TYPE = "application/vnd.google-apps.folder"
TIMEOUT = 60


class GoogleError(Exception):
    """A failed call to Google. The message is for the user."""


def _call(
    method: str,
    url: str,
    *,
    token: str | None = None,
    body: bytes | None = None,
    content_type: str | None = None,
) -> tuple[bytes, Message]:
    request = urllib.request.Request(url, data=body, method=method)
    if token:
        request.add_header("Authorization", f"Bearer {token}")
    if content_type:
        request.add_header("Content-Type", content_type)
    try:
        with urllib.request.urlopen(request, timeout=TIMEOUT) as response:
            return response.read(), response.headers
    except urllib.error.HTTPError as error:
        raise GoogleError(_describe(error)) from None
    except (urllib.error.URLError, TimeoutError) as error:
        raise GoogleError(f"Could not reach Google: {getattr(error, 'reason', error)}") from None


def _describe(error: urllib.error.HTTPError) -> str:
    try:
        data = json.loads(error.read())
    except ValueError:
        data = {}
    if data.get("error") == "invalid_grant":
        return "Google no longer accepts this account's sign-in. Disconnect it and connect it again."
    detail = data.get("error")
    if isinstance(detail, dict):
        detail = detail.get("message")
    detail = data.get("error_description") or detail
    return f"Google refused the request ({error.code}): {detail}" if detail else f"Google refused the request ({error.code})."


def _json(method: str, url: str, token: str | None = None, payload: dict[str, Any] | None = None) -> dict[str, Any]:
    body = None if payload is None else json.dumps(payload).encode()
    data, _ = _call(method, url, token=token, body=body, content_type="application/json" if body else None)
    return json.loads(data) if data else {}


def _form(url: str, fields: dict[str, str]) -> dict[str, Any]:
    body = urllib.parse.urlencode(fields).encode()
    data, _ = _call("POST", url, body=body, content_type="application/x-www-form-urlencoded")
    return json.loads(data)


# Sign-in


def new_pkce() -> tuple[str, str]:
    """A PKCE verifier and its S256 challenge."""
    verifier = secrets.token_urlsafe(64)
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip("=")
    return verifier, challenge


def auth_url(client_id: str, redirect_uri: str, state: str, challenge: str) -> str:
    return AUTH_URL + "?" + urllib.parse.urlencode(
        {
            "client_id": client_id,
            "redirect_uri": redirect_uri,
            "response_type": "code",
            "scope": SCOPE,
            "state": state,
            "code_challenge": challenge,
            "code_challenge_method": "S256",
            "access_type": "offline",  # a refresh token, for unattended backups
            "prompt": "consent select_account",  # always return a refresh token; let the user pick the account
        }
    )


def exchange_code(client_id: str, client_secret: str, code: str, verifier: str, redirect_uri: str) -> dict[str, Any]:
    tokens = _form(
        TOKEN_URL,
        {
            "client_id": client_id,
            "client_secret": client_secret,
            "code": code,
            "code_verifier": verifier,
            "redirect_uri": redirect_uri,
            "grant_type": "authorization_code",
        },
    )
    if not tokens.get("refresh_token") or not tokens.get("access_token"):
        raise GoogleError("Google did not return the tokens unattended backups need. Try connecting again.")
    return tokens


def access_token(client_id: str, client_secret: str, refresh_token: str) -> str:
    tokens = _form(
        TOKEN_URL,
        {
            "client_id": client_id,
            "client_secret": client_secret,
            "refresh_token": refresh_token,
            "grant_type": "refresh_token",
        },
    )
    return tokens["access_token"]


def revoke(token: str) -> None:
    _form(REVOKE_URL, {"token": token})


# Drive


def account_email(token: str) -> str:
    return _json("GET", f"{DRIVE}/about?fields=user(emailAddress)", token)["user"]["emailAddress"]


def folder_usable(token: str, folder_id: str) -> bool:
    try:
        folder = _json("GET", f"{DRIVE}/files/{folder_id}?fields=id,trashed", token)
    except GoogleError:
        return False
    return not folder.get("trashed")


def create_folder(token: str, name: str) -> str:
    return _json("POST", f"{DRIVE}/files?fields=id", token, {"name": name, "mimeType": FOLDER_TYPE})["id"]


def upload(token: str, folder_id: str, name: str, data: bytes) -> dict[str, Any]:
    """Upload a file (resumable upload, so size is no concern). Returns its id, size and MD5."""
    metadata = json.dumps({"name": name, "parents": [folder_id], "mimeType": "application/octet-stream"}).encode()
    _, headers = _call(
        "POST",
        f"{UPLOAD}/files?uploadType=resumable",
        token=token,
        body=metadata,
        content_type="application/json; charset=UTF-8",
    )
    session_url = headers.get("Location")
    if not session_url:
        raise GoogleError("Google did not start the upload.")
    uploaded, _ = _call("PUT", session_url, token=token, body=data, content_type="application/octet-stream")
    file_id = json.loads(uploaded)["id"]
    return _json("GET", f"{DRIVE}/files/{file_id}?fields=id,name,size,md5Checksum", token)


def list_files(token: str, folder_id: str) -> list[dict[str, Any]]:
    """The files in a folder that are not in the trash, newest name first."""
    query = urllib.parse.urlencode(
        {
            "q": f"'{folder_id}' in parents and trashed = false",
            "fields": "files(id,name,size,createdTime)",
            "orderBy": "name desc",
            "pageSize": "1000",
        }
    )
    return _json("GET", f"{DRIVE}/files?{query}", token).get("files", [])


def download(token: str, file_id: str) -> bytes:
    data, _ = _call("GET", f"{DRIVE}/files/{file_id}?alt=media", token=token)
    return data


def trash(token: str, file_id: str) -> None:
    """Move a file to Drive's trash, where Google keeps it for 30 days."""
    _json("PATCH", f"{DRIVE}/files/{file_id}", token, {"trashed": True})
