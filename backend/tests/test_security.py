import pytest

from app.security import CONTENT_SECURITY_POLICY, host_allowed

from .conftest import ORIGIN


@pytest.mark.parametrize(
    ("host", "allowed"),
    [
        ("127.0.0.1:8765", True),
        ("localhost:5173", True),
        ("LOCALHOST", True),
        ("evil.example", False),
        ("evil.example:8765", False),
        ("127.0.0.1.evil.example", False),
        ("[::1]:8765", False),
        ("127.0.0.1:x", False),
        ("", False),
    ],
)
def test_host_allow_list(host, allowed):
    assert host_allowed(host) is allowed


def test_unknown_host_is_refused(client):
    response = client.get("/api/health", headers={"Host": "rebound.example:8765"})
    assert response.status_code == 400


def test_security_headers_on_api_and_page(client):
    for path in ("/api/health", "/"):
        response = client.get(path)
        assert response.status_code == 200, path
        assert response.headers["Content-Security-Policy"] == CONTENT_SECURITY_POLICY
        assert "'unsafe-inline'" not in CONTENT_SECURITY_POLICY
        assert response.headers["X-Content-Type-Options"] == "nosniff"
        assert response.headers["X-Frame-Options"] == "DENY"
        assert response.headers["Referrer-Policy"] == "no-referrer"


def test_api_responses_are_not_cached(client):
    assert client.get("/api/health").headers["Cache-Control"] == "no-store"


def test_page_is_served(client):
    response = client.get("/")
    assert response.status_code == 200
    assert "<title>test</title>" in response.text


def test_no_cors_headers(client):
    response = client.get("/api/health")
    assert "Access-Control-Allow-Origin" not in response.headers


@pytest.mark.parametrize("fetch_site", ["cross-site", "same-site"])
def test_cross_site_fetch_is_refused(client, fetch_site):
    response = client.get("/api/health", headers={"Sec-Fetch-Site": fetch_site})
    assert response.status_code == 403


@pytest.mark.parametrize("origin", ["https://evil.example", "http://localhost:3000", "null"])
def test_foreign_origin_is_refused(client, origin):
    assert client.get("/api/health", headers={"Origin": origin}).status_code == 403
    assert client.post("/api/auth/login", headers={"Origin": origin}, json={"password": "x"}).status_code == 403


def test_preflight_is_refused(client):
    response = client.options(
        "/api/auth/login",
        headers={"Origin": "https://evil.example", "Access-Control-Request-Method": "POST"},
    )
    assert response.status_code == 403


def test_write_without_origin_is_refused(bare_client):
    response = bare_client.post("/api/auth/login", json={"password": "x"})
    assert response.status_code == 403


def test_get_without_origin_is_allowed(bare_client):
    assert bare_client.get("/api/health").status_code == 200


def test_same_origin_write_reaches_the_route(client):
    # 503 (no password set yet) comes from the route, so the request got past the origin checks.
    response = client.post("/api/auth/login", headers={"Origin": ORIGIN}, json={"password": "x"})
    assert response.status_code == 503
