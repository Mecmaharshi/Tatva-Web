import pytest

from app import cli

from .conftest import log_in


@pytest.fixture
def answers(monkeypatch, settings):
    """Feed the given answers to getpass prompts, and point the CLI at the test database."""
    monkeypatch.setattr(cli, "get_settings", lambda: settings)

    def feed(*values: str) -> None:
        replies = iter(values)
        monkeypatch.setattr(cli.getpass, "getpass", lambda prompt="": next(replies))

    return feed


def test_set_password(answers, client):
    answers("correct horse battery staple", "correct horse battery staple")
    assert cli.main(["set-password"]) == 0
    log_in(client)


def test_set_password_rejects_a_short_password(answers, client):
    answers("short", "short")
    assert cli.main(["set-password"]) == 1
    assert client.post("/api/auth/login", json={"password": "short"}).status_code == 503


def test_set_password_rejects_a_mismatch(answers, client):
    answers("correct horse battery staple", "correct horse battery stapler")
    assert cli.main(["set-password"]) == 1
    assert client.post("/api/auth/login", json={"password": "correct horse battery staple"}).status_code == 503
