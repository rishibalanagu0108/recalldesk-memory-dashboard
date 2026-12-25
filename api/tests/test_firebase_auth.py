import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.authentication import SESSION_COOKIE
from app.database import Base, SessionLocal, engine
from app.hosting import configure_hosting
from app.models import User
from tests.support import install_firebase_service

ORIGIN = "https://dashboard.example.test"


@pytest.fixture
def firebase_client(monkeypatch):
    monkeypatch.setenv("RECALLDESK_AUTH_MODE", "firebase")
    monkeypatch.setenv("FIREBASE_PROJECT_ID", "recalldesk-test")
    monkeypatch.setenv("RECALLDESK_DASHBOARD_ORIGIN", ORIGIN)
    install_firebase_service(monkeypatch.setattr)
    app = FastAPI()
    configure_hosting(app)
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    try:
        with TestClient(app, base_url=ORIGIN) as client:
            yield client
    finally:
        Base.metadata.drop_all(engine)


def login(client, token, origin=ORIGIN):
    return client.post("/api/v1/auth/session", headers={"Origin": origin, "Authorization": f"Bearer {token}"})


def test_sessions_provision_separate_profiles_idempotently(firebase_client):
    client = firebase_client
    assert client.get("/api/v1/me").status_code == 401

    response = login(client, "alice")
    assert response.status_code == 200
    assert response.json() == {"status": "authenticated"}
    cookie = response.headers["set-cookie"].lower()
    assert "httponly" in cookie and "secure" in cookie and "samesite=lax" in cookie
    alice = client.get("/api/v1/me").json()
    assert alice["email"] == "alice@example.test"
    assert client.get("/api/v1/me").json() == alice

    client.cookies.clear()
    assert login(client, "bob").status_code == 200
    bob = client.get("/api/v1/me").json()
    assert bob["email"] == "bob@example.test"
    assert alice["id"] != bob["id"] and alice["user_id"] != bob["user_id"]
    # A caller-supplied user ID cannot influence the authenticated profile.
    assert client.get(f"/api/v1/me?user_id={alice['user_id']}").json() == bob
    with SessionLocal() as db:
        assert db.query(User).count() == 2


@pytest.mark.parametrize("token,expected", [
    ("bad-token", 401), ("expired", 401), ("revoked", 401), ("old", 401),
    ("wrong-project", 401), ("unverified", 403), ("unavailable", 503), ("clock-far", 401),
])
def test_invalid_identity_cannot_create_session(firebase_client, token, expected):
    response = login(firebase_client, token)
    assert response.status_code == expected
    assert "set-cookie" not in response.headers
    with SessionLocal() as db:
        assert db.query(User).count() == 0


def test_firebase_mode_rejects_legacy_secret_and_unscoped_routes(firebase_client):
    client = firebase_client
    assert client.get("/api/v1/me", headers={"Authorization": "Bearer test-token-only-for-local-tests-123456"}).status_code == 401
    assert login(client, "alice", origin="https://other.example.test").status_code == 403
    assert login(client, "alice").status_code == 200
    assert client.get("/api/v1/config/mem0/llm").status_code == 403
    assert client.get("/mcp/openmemory/http/portfolio-demo").status_code == 403


def test_logout_revokes_session_and_rejects_cross_origin(firebase_client):
    client = firebase_client
    assert login(client, "alice").status_code == 200
    prior_session = client.cookies.get(SESSION_COOKIE)
    assert client.post("/api/v1/auth/logout", headers={"Origin": "https://other.example.test"}).status_code == 403
    assert client.get("/api/v1/me").status_code == 200
    response = client.post("/api/v1/auth/logout", headers={"Origin": ORIGIN})
    assert response.status_code == 200
    assert "max-age=0" in response.headers["set-cookie"].lower()
    assert client.get("/api/v1/me", headers={"Cookie": f"{SESSION_COOKIE}={prior_session}"}).status_code == 401
    assert client.get("/api/v1/me", headers={"Cookie": f"{SESSION_COOKIE}=expired"}).status_code == 401


def test_verified_email_does_not_claim_legacy_account(firebase_client):
    with SessionLocal() as db:
        db.add(User(user_id="legacy", email="alice@example.test"))
        db.commit()
    assert login(firebase_client, "alice").status_code == 200
    assert firebase_client.get("/api/v1/me").status_code == 409
    with SessionLocal() as db:
        legacy = db.query(User).filter_by(user_id="legacy").one()
        assert legacy.auth_subject is None and legacy.auth_issuer is None
        assert db.query(User).count() == 1


def test_session_exchange_tolerates_small_clock_skew(firebase_client):
    assert login(firebase_client, "clock-near").status_code == 200
    assert firebase_client.get("/api/v1/me").status_code == 200
