from datetime import timedelta

from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.auth import CSRF_HEADER, SESSION_COOKIE, hash_token, set_login_password, utcnow
from app.models import AppLogin, AppSession

from .conftest import PASSWORD, log_in


def test_login_without_a_password_set(client):
    response = client.post("/api/auth/login", json={"password": PASSWORD})
    assert response.status_code == 503
    assert "set-password" in response.json()["detail"]


def test_password_is_stored_as_argon2id(clean_db, login_password):
    with Session(clean_db) as db:
        stored = db.get(AppLogin, 1).password_hash
    assert stored.startswith("$argon2id$")
    assert PASSWORD not in stored


def test_wrong_password(client, login_password):
    response = client.post("/api/auth/login", json={"password": "wrong"})
    assert response.status_code == 401
    assert SESSION_COOKIE not in response.cookies


def test_login_sets_a_strict_http_only_cookie(client, login_password):
    response = client.post("/api/auth/login", json={"password": PASSWORD})
    assert response.status_code == 200
    assert response.json()["csrf_token"]
    cookie = response.headers["set-cookie"].lower()
    assert cookie.startswith(f"{SESSION_COOKIE}=")
    assert "httponly" in cookie
    assert "samesite=strict" in cookie
    assert "path=/" in cookie


def test_only_the_token_hash_is_stored(client, clean_db, login_password):
    log_in(client)
    token = client.cookies[SESSION_COOKIE]
    with Session(clean_db) as db:
        hashes = db.scalars(select(AppSession.token_hash)).all()
    assert hashes == [hash_token(token)]


def test_session_endpoint(client, login_password):
    assert client.get("/api/auth/session").status_code == 401
    csrf = log_in(client)
    response = client.get("/api/auth/session")
    assert response.status_code == 200
    assert response.json() == {"csrf_token": csrf}


def test_logging_in_again_replaces_the_session(client, clean_db, login_password):
    log_in(client)
    log_in(client)
    with Session(clean_db) as db:
        assert len(db.scalars(select(AppSession)).all()) == 1


def test_logout_needs_the_csrf_token(client, login_password):
    log_in(client)
    assert client.post("/api/auth/logout").status_code == 403
    assert client.post("/api/auth/logout", headers={CSRF_HEADER: "wrong"}).status_code == 403
    assert client.get("/api/auth/session").status_code == 200


def test_logout(client, clean_db, login_password):
    csrf = log_in(client)
    response = client.post("/api/auth/logout", headers={CSRF_HEADER: csrf})
    assert response.status_code == 204
    assert client.get("/api/auth/session").status_code == 401
    with Session(clean_db) as db:
        assert db.scalars(select(AppSession)).all() == []


def test_idle_session_expires(client, clean_db, login_password):
    log_in(client)
    with Session(clean_db) as db:
        db.execute(update(AppSession).values(last_seen_at=utcnow() - timedelta(hours=13)))
        db.commit()
    assert client.get("/api/auth/session").status_code == 401
    with Session(clean_db) as db:
        assert db.scalars(select(AppSession)).all() == []


def test_session_expires_after_its_maximum_age(client, clean_db, login_password):
    log_in(client)
    with Session(clean_db) as db:
        db.execute(update(AppSession).values(expires_at=utcnow() - timedelta(seconds=1)))
        db.commit()
    assert client.get("/api/auth/session").status_code == 401


def test_using_a_session_keeps_it_alive(client, clean_db, login_password):
    log_in(client)
    earlier = utcnow() - timedelta(hours=11)
    with Session(clean_db) as db:
        db.execute(update(AppSession).values(last_seen_at=earlier))
        db.commit()
    assert client.get("/api/auth/session").status_code == 200
    with Session(clean_db) as db:
        assert db.scalars(select(AppSession.last_seen_at)).one() > earlier


def test_changing_the_password_ends_every_session(client, clean_db, login_password):
    log_in(client)
    with Session(clean_db) as db:
        assert set_login_password(db, "a different long password") == 1
        db.commit()
    assert client.get("/api/auth/session").status_code == 401
    assert client.post("/api/auth/login", json={"password": PASSWORD}).status_code == 401
