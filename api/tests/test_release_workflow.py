import json
from uuid import UUID

import pytest
from fastapi import HTTPException
from firebase_admin import auth

from app.database import SessionLocal
from app.models import ApiKey, Config, Memory, User
from app.rate_limits import RateLimits
from manage_account import erase_account, erase_namespace
from tests.test_agent_keys import call, issue, register, rpc
from tests.test_tenant_isolation import accounts


def test_agent_dashboard_workflow(accounts):
    alice, bob, service = accounts
    key = issue(alice, register(alice), can_write=True, can_delete=True)
    other = issue(bob, register(bob), can_write=True)
    result = call(alice, key["secret"], "add_memories", text="Alice original", infer=False)
    assert not result[0]
    memory_id = json.loads(result[1])["results"][0]["id"]
    assert alice.get(f"/api/v1/memories/{memory_id}").json()["text"] == "Alice original"
    assert bob.get(f"/api/v1/memories/{memory_id}").status_code == 404
    assert not json.loads(call(bob, other["secret"], "search_memory", query="Alice original")[1])["results"]
    assert alice.put(f"/api/v1/memories/{memory_id}", json={"memory_content": "Alice revised"}).status_code == 200
    assert json.loads(call(alice, key["secret"], "list_memories")[1])[0]["memory"] == "Alice revised"
    assert alice.post("/api/v1/memories/actions/pause", json={"memory_ids": [memory_id]}).status_code == 200
    assert json.loads(call(alice, key["secret"], "list_memories")[1]) == []
    assert alice.post("/api/v1/memories/actions/pause", json={"memory_ids": [memory_id], "state": "active"}).status_code == 200
    assert not call(alice, key["secret"], "delete_memories", memory_ids=[memory_id])[0]
    assert alice.get("/api/v1/stats/").json()["total_memories"] == 0
    assert memory_id not in service.records
    assert alice.delete(f"/api/v1/api-keys/{key['id']}").status_code == 200
    assert rpc(alice, key["secret"], "tools/list").status_code == 401


def test_owner_rate_limits_are_shared_across_keys(accounts):
    alice, bob, _ = accounts
    first = issue(alice, register(alice))
    second = issue(alice, first["app_id"])
    other = issue(bob, register(bob))
    limits = alice.app.state.rate_limits
    limits.clock = lambda: 120.0
    limits.limits["agent"] = 1
    assert rpc(alice, first["secret"], "tools/list").status_code == 200
    denied = rpc(alice, second["secret"], "tools/list")
    assert denied.status_code == 429 and denied.headers["retry-after"] == "60"
    assert rpc(bob, other["secret"], "tools/list").status_code == 200
    limits.clock = lambda: 180.0
    assert rpc(alice, second["secret"], "tools/list").status_code == 200
    limits.clock = lambda: 240.0
    limits.limits["dashboard"] = 1
    assert alice.get("/api/v1/me").status_code == 200
    assert alice.get("/api/v1/stats/").status_code == 429
    assert bob.get("/api/v1/me").status_code == 200


def test_rate_limit_state_is_bounded():
    limits = RateLimits(clock=lambda: 120.0, max_keys=1)
    limits.check("network", "one")
    with pytest.raises(HTTPException) as error:
        limits.check("network", "two")
    assert error.value.status_code == 429
    limits.clock = lambda: 180.0
    limits.check("network", "two")


def test_offline_erasure_preserves_other_account(accounts, monkeypatch):
    alice, bob, service = accounts
    a = issue(alice, register(alice), can_write=True)
    b = issue(bob, register(bob), can_write=True)
    aid = json.loads(call(alice, a["secret"], "add_memories", text="erase only me", infer=False)[1])["results"][0]["id"]
    bid = json.loads(call(bob, b["secret"], "add_memories", text="keep this", infer=False)[1])["results"][0]["id"]
    profile = alice.get("/api/v1/me").json()
    uid = UUID(profile["id"])
    alice.patch("/api/v1/config/", json={"openmemory": {"custom_instructions": "erase"}})
    operations = []
    monkeypatch.setattr(auth, "update_user", lambda subject, **kwargs: operations.append(("disable", subject)))
    monkeypatch.setattr(auth, "delete_user", lambda subject, **kwargs: operations.append(("delete", subject)))
    with SessionLocal() as db:
        erase_account(db, uid, alice.app.state.firebase_app, service)
        assert db.get(User, uid) is None
        assert db.get(Memory, UUID(aid)) is None
        assert db.get(ApiKey, UUID(a["id"])) is None
        assert db.query(Config).filter_by(key=f"user:{uid}").first() is None
        assert db.get(Memory, UUID(bid)).content == "keep this"
    assert operations == [("disable", "uid-alice"), ("delete", "uid-alice")]
    assert aid not in service.records and bid in service.records
    assert rpc(alice, a["secret"], "tools/list").status_code == 401
    assert rpc(bob, b["secret"], "tools/list").status_code == 200


def test_failed_bulk_delete_can_be_retried(accounts, monkeypatch):
    alice, _, service = accounts
    key = issue(alice, register(alice), can_write=True, can_delete=True)
    mids = [json.loads(call(alice, key["secret"], "add_memories", text=f"memory {i}", infer=False)[1])["results"][0]["id"] for i in range(2)]
    original_delete = service.delete
    def failed_delete(mid):
        if mid == mids[1]:
            raise RuntimeError("provider unavailable")
        original_delete(mid)
    monkeypatch.setattr(service, "delete", failed_delete)
    assert call(alice, key["secret"], "delete_memories", memory_ids=mids)[0]
    assert alice.get(f"/api/v1/memories/{mids[0]}").json()["state"] == "deleted"
    assert alice.get(f"/api/v1/memories/{mids[1]}").json()["state"] == "active"
    monkeypatch.setattr(service, "delete", original_delete)
    assert not call(alice, key["secret"], "delete_memories", memory_ids=mids)[0]
    assert alice.get("/api/v1/stats/").json()["total_memories"] == 0


def test_erasure_refuses_foreign_vector_payload():
    from types import SimpleNamespace
    deleted = []
    store = SimpleNamespace(list=lambda **kwargs: ([SimpleNamespace(id="foreign", payload={"user_id": "other"})], None), delete=lambda **kwargs: deleted.append(kwargs))
    with pytest.raises(RuntimeError):
        erase_namespace(store, "intended")
    assert deleted == []


def test_personal_backup_restores_existing_vector(accounts):
    alice, _, service = accounts
    key = issue(alice, register(alice), can_write=True)
    mid = json.loads(call(alice, key["secret"], "add_memories", text="saved", infer=False)[1])["results"][0]["id"]
    backup = alice.post("/api/v1/backup/export", json={})
    assert backup.status_code == 200
    assert alice.put(f"/api/v1/memories/{mid}", json={"memory_content": "changed"}).status_code == 200
    assert alice.post("/api/v1/backup/import", files={"file": ("backup.zip", backup.content, "application/zip")}).status_code == 200
    assert service.records[mid][1]["memory"] == "saved"
    assert alice.get(f"/api/v1/memories/{mid}").json()["text"] == "saved"
