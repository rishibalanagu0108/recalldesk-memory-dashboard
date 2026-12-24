import io
import json
from zipfile import ZipFile

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from fastapi_pagination import add_pagination

from app.database import Base, SessionLocal, engine
from app.hosting import configure_hosting
from app.mcp_server import setup_mcp_server
from app.routers.api_keys import router as api_keys_router
from app.models import Config
from app.routers import apps_router, backup_router, config_router, memories_router, stats_router
from tests.support import install_firebase_service, install_memory_service

ORIGIN = "https://dashboard.example.test"
MEMORIES = "/api/v1/memories"


@pytest.fixture
def accounts(monkeypatch):
    monkeypatch.setenv("RECALLDESK_AUTH_MODE", "firebase")
    monkeypatch.setenv("FIREBASE_PROJECT_ID", "recalldesk-test")
    monkeypatch.setenv("RECALLDESK_DASHBOARD_ORIGIN", ORIGIN)
    install_firebase_service(monkeypatch.setattr)
    service = install_memory_service(monkeypatch.setattr)
    app = FastAPI()
    configure_hosting(app)
    setup_mcp_server(app)
    for router in (apps_router, backup_router, config_router, memories_router, stats_router, api_keys_router):
        app.include_router(router)
    add_pagination(app)
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    try:
        with TestClient(app, base_url=ORIGIN, headers={"Origin": ORIGIN}) as alice, TestClient(app, base_url=ORIGIN, headers={"Origin": ORIGIN}) as bob:
            for client, name in ((alice, "alice"), (bob, "bob")):
                assert client.post("/api/v1/auth/session", headers={"Authorization": f"Bearer {name}"}).status_code == 200
            yield alice, bob, service
    finally:
        Base.metadata.drop_all(engine)


def create(client, text, spoofed_id):
    response = client.post(MEMORIES + "/", json={"text": text, "user_id": spoofed_id, "infer": False})
    assert response.status_code == 200, response.text
    return response.json()


def test_cross_account_memory_operations(accounts):
    alice, bob, service = accounts
    alice_profile = alice.get("/api/v1/me").json()
    bob_profile = bob.get("/api/v1/me").json()
    a = create(alice, "Alice private", bob_profile["user_id"])
    b = create(bob, "Bob private", alice_profile["user_id"])
    assert service.records[a["id"]][0] == alice_profile["user_id"]
    assert service.records[b["id"]][0] == bob_profile["user_id"]
    assert alice.get(MEMORIES + "/", params={"user_id": bob_profile["user_id"]}).json()["total"] == 1
    assert alice.get("/api/v1/stats/").json()["total_memories"] == 1
    assert [m["id"] for m in alice.post(MEMORIES + "/filter", json={}).json()["items"]] == [a["id"]]
    for suffix in ("", "/access-log", "/related"):
        assert alice.get(f"{MEMORIES}/{b['id']}{suffix}").status_code == 404
    assert alice.put(f"{MEMORIES}/{b['id']}", json={"memory_content": "tampered"}).status_code == 404
    ids = [a["id"], b["id"]]
    assert alice.request("DELETE", MEMORIES + "/", json={"memory_ids": ids}).status_code == 404
    assert alice.post(MEMORIES + "/actions/pause", json={"memory_ids": ids}).status_code == 404
    assert alice.post(MEMORIES + "/actions/archive", json=ids).status_code == 404
    assert alice.get(f"{MEMORIES}/{a['id']}").json()["state"] == "active"
    assert alice.post(MEMORIES + "/actions/pause", json={"global_pause": True}).status_code == 200
    assert bob.get(f"{MEMORIES}/{b['id']}").json()["state"] == "active"
    assert service.records[b["id"]][1]["memory"] == "Bob private"
    assert alice.post(MEMORIES + "/", headers={"Origin": "https://wrong.example"}, json={"text": "bad"}).status_code == 403
    alice.cookies.clear()
    assert alice.get(MEMORIES + "/").status_code == 401


def test_apps_settings_and_backup_isolation(accounts):
    alice, bob, service = accounts
    a = create(alice, "Alice private", "wrong")
    b = create(bob, "Bob private", "wrong")
    assert [app["id"] for app in alice.get("/api/v1/apps/").json()["apps"]] == [a["app_id"]]
    for suffix in ("", "/memories", "/accessed"):
        assert alice.get(f"/api/v1/apps/{b['app_id']}{suffix}").status_code == 404
    assert alice.put(f"/api/v1/apps/{b['app_id']}", params={"is_active": False}).status_code == 404
    with SessionLocal() as db:
        db.add(Config(key="main", value={"mem0": {"secret": "platform-secret"}}))
        db.commit()
    assert alice.patch("/api/v1/config/", json={"openmemory": {"custom_instructions": "Alice preference"}}).status_code == 200
    assert bob.get("/api/v1/config/").json()["openmemory"]["custom_instructions"] is None
    assert "platform-secret" not in alice.get("/api/v1/config/").text
    assert alice.patch("/api/v1/config/", json={"mem0": {}}).status_code == 403
    assert alice.get("/api/v1/config/mem0/llm").status_code == 403
    response = alice.post("/api/v1/backup/export", json={"user_id": bob.get("/api/v1/me").json()["user_id"]})
    assert response.status_code == 200
    with ZipFile(io.BytesIO(response.content)) as archive:
        payload = json.loads(archive.read("memories.json"))
    assert [memory["id"] for memory in payload["memories"]] == [a["id"]]
    payload["memories"][0]["id"] = b["id"]
    payload["status_history"][0]["memory_id"] = b["id"]
    attack = io.BytesIO()
    with ZipFile(attack, "w") as archive:
        archive.writestr("memories.json", json.dumps(payload))
    result = alice.post("/api/v1/backup/import", files={"file": ("backup.zip", attack.getvalue(), "application/zip")})
    assert result.status_code == 200, result.text
    assert bob.get(f"{MEMORIES}/{b['id']}").json()["text"] == "Bob private"
    assert service.records[b["id"]][1]["memory"] == "Bob private"
    assert alice.get("/api/v1/stats/").json()["total_memories"] == 2


def test_foreign_vector_is_never_edited_or_deleted(accounts):
    alice, bob, service = accounts
    a = create(alice, "Alice private", "wrong")
    b = create(bob, "Bob private", "wrong")
    # Simulate a mismatched vector payload even though the relational row is owned.
    service.records[a["id"]] = service.records[b["id"]]
    assert alice.put(f"{MEMORIES}/{a['id']}", json={"memory_content": "tampered"}).status_code == 409
    assert alice.request("DELETE", MEMORIES + "/", json={"memory_ids": [a["id"]]}).status_code == 409
    assert service.records[a["id"]][1]["memory"] == "Bob private"
    assert alice.get(f"{MEMORIES}/{a['id']}").json()["text"] == "Alice private"
    assert bob.put(f"{MEMORIES}/{b['id']}", json={"memory_content": "Bob updated"}).status_code == 200
    assert bob.request("DELETE", MEMORIES + "/", json={"memory_ids": [b["id"]]}).status_code == 200
    assert b["id"] not in service.records
