import json
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from hashlib import sha256
from uuid import UUID

from fastapi.testclient import TestClient

from app.database import SessionLocal
from app.models import ApiKey, App, Memory, User
from tests.test_tenant_isolation import accounts, ORIGIN

KEYS = "/api/v1/api-keys"
MCP = "/mcp/http"
HEADERS = {"Accept": "application/json, text/event-stream"}


def register(client, name="agent"):
    response = client.post("/api/v1/apps/", json={"name": name})
    assert response.status_code == 201, response.text
    return response.json()["id"]


def issue(client, app_id, **scopes):
    response = client.post(KEYS + "/", json={"app_id": app_id, "name": "integration", **scopes})
    assert response.status_code == 201, response.text
    assert response.headers["cache-control"] == "no-store"
    return response.json()


def rpc(client, secret, method, params=None, **kwargs):
    return client.post(MCP, headers={**HEADERS, "Authorization": f"Bearer {secret}"},
                       json={"jsonrpc": "2.0", "id": 1, "method": method, "params": params or {}}, **kwargs)


def call(client, secret, tool, **arguments):
    response = rpc(client, secret, "tools/call", {"name": tool, "arguments": arguments})
    assert response.status_code == 200, response.text
    result = response.json()["result"]
    return result.get("isError", False), result["content"][0]["text"]


def test_key_lifecycle_and_human_only_management(accounts):
    alice, bob, _ = accounts
    app_id = register(alice)
    assert alice.post("/api/v1/apps/", json={"name": "agent"}).status_code == 409
    assert bob.post(KEYS + "/", json={"name": "attempt", "app_id": app_id}).status_code == 404
    key = issue(alice, app_id, can_read=True, can_write=True)
    secret = key["secret"]
    assert len(secret) == 80 and secret.startswith("rdk_")
    with SessionLocal() as db:
        stored = db.get(ApiKey, UUID(key["id"]))
        assert stored.secret_digest == sha256(secret.encode()).hexdigest()
        assert stored.secret_digest != secret
    listing = alice.get(KEYS + "/")
    assert listing.status_code == 200
    assert "secret" not in listing.text and "digest" not in listing.text
    assert listing.json()[0]["id"] == key["id"]
    assert bob.get(KEYS + "/").json() == []
    assert bob.delete(f"{KEYS}/{key['id']}").status_code == 404
    assert bob.post(f"{KEYS}/{key['id']}/rotate").status_code == 404
    with TestClient(alice.app, base_url=ORIGIN) as agent:
        assert agent.get(KEYS + "/", headers={"Authorization": f"Bearer {secret}"}).status_code == 401
        assert agent.post(MCP, headers=HEADERS, json={}).status_code == 401
        assert rpc(agent, "rdk_" + "a" * 76, "tools/list").status_code == 401
        wrong_secret = secret[:-1] + ("A" if secret[-1] != "A" else "B")
        assert rpc(agent, wrong_secret, "tools/list").status_code == 401
        assert rpc(agent, secret, "initialize", {"protocolVersion": "2025-03-26", "capabilities": {}, "clientInfo": {"name": "agent", "version": "1"}}).status_code == 200
        assert rpc(agent, secret, "tools/list").status_code == 200
        assert alice.get(KEYS + "/").json()[0]["last_used_at"] is not None
        assert agent.post("/mcp/agent/http/spoof", headers={**HEADERS, "Authorization": f"Bearer {secret}"}, json={}).status_code == 403
        assert alice.put(f"/api/v1/apps/{app_id}", params={"is_active": False}).status_code == 200
        assert rpc(agent, secret, "tools/list").status_code == 401
        assert alice.put(f"/api/v1/apps/{app_id}", params={"is_active": True}).status_code == 200
        rotated = alice.post(f"{KEYS}/{key['id']}/rotate")
        assert rotated.status_code == 201, rotated.text
        replacement = rotated.json()
        assert replacement["secret"] != secret and replacement["can_write"]
        assert rpc(agent, secret, "tools/list").status_code == 401
        assert rpc(agent, replacement["secret"], "tools/list").status_code == 200
        assert alice.post(f"{KEYS}/{key['id']}/rotate").status_code == 409
        assert alice.delete(f"{KEYS}/{replacement['id']}").status_code == 200
        assert rpc(agent, replacement["secret"], "tools/list").status_code == 401
        assert alice.delete(f"{KEYS}/{replacement['id']}").status_code == 200


def test_key_scope_and_owner_binding(accounts):
    alice, bob, service = accounts
    a_app, b_app = register(alice), register(bob)
    writer = issue(alice, a_app, can_read=False, can_write=True)["secret"]
    reader = issue(alice, a_app)["secret"]
    deleter = issue(alice, a_app, can_delete=True)["secret"]
    bulk = issue(alice, a_app, can_delete_all=True)["secret"]
    b_key = issue(bob, b_app, can_write=True)["secret"]
    assert call(alice, reader, "add_memories", text="blocked")[0]
    assert call(alice, writer, "list_memories")[0]
    error, result = call(alice, writer, "add_memories", text="Alice private", infer=False)
    assert not error, result
    aid = json.loads(result)["results"][0]["id"]
    error, result = call(bob, b_key, "add_memories", text="Bob private", infer=False)
    assert not error, result
    bid = json.loads(result)["results"][0]["id"]
    assert [record["id"] for record in json.loads(call(alice, reader, "list_memories")[1])] == [aid]
    assert [record["id"] for record in json.loads(call(alice, reader, "search_memory", query="private")[1])["results"]] == [aid]
    assert call(alice, reader, "delete_memories", memory_ids=[aid])[0]
    assert call(alice, deleter, "delete_all_memories")[0]
    assert call(alice, deleter, "delete_memories", memory_ids=[bid])[0]
    assert call(alice, deleter, "delete_memories", memory_ids=[aid, bid])[0]
    assert aid in service.records and bid in service.records
    assert not call(alice, deleter, "delete_memories", memory_ids=[aid])[0]
    assert aid not in service.records and bid in service.records
    assert not call(alice, bulk, "delete_all_memories")[0]
    assert bid in service.records
    assert alice.get("/api/v1/stats/").json()["total_memories"] == 0
    assert bob.get("/api/v1/stats/").json()["total_memories"] == 1
    with SessionLocal() as db:
        assert db.query(User).count() == 2
        assert db.query(App).count() == 2
        assert db.get(Memory, UUID(bid)).app_id == UUID(b_app)


def test_expired_key_and_concurrent_request_context(accounts):
    alice, bob, _ = accounts
    a_key = issue(alice, register(alice), expires_at=(datetime.now(UTC) + timedelta(hours=1)).isoformat())
    b_key = issue(bob, register(bob))
    with SessionLocal() as db:
        db.get(ApiKey, UUID(a_key["id"])).expires_at = datetime.now(UTC) - timedelta(seconds=1)
        db.commit()
    assert rpc(alice, a_key["secret"], "tools/list").status_code == 401
    fresh = issue(alice, alice.get("/api/v1/apps/").json()["apps"][0]["id"], can_write=True)
    b_fresh = issue(bob, b_key["app_id"], can_write=True)
    assert not call(alice, fresh["secret"], "add_memories", text="first", infer=False)[0]
    assert not call(bob, b_fresh["secret"], "add_memories", text="second", infer=False)[0]
    with ThreadPoolExecutor(max_workers=2) as pool:
        requests = [pool.submit(call, alice, fresh["secret"], "list_memories"), pool.submit(call, bob, b_fresh["secret"], "list_memories")]
        results = [json.loads(request.result()[1]) for request in requests]
    assert [[record["memory"] for record in result] for result in results] == [["first"], ["second"]]


def test_mcp_rejects_mismatched_vectors_and_respects_acl(accounts, monkeypatch):
    alice, bob, service = accounts
    a_app = register(alice)
    b_app = register(bob)
    a_key = issue(alice, a_app, can_write=True, can_delete=True, can_delete_all=True)["secret"]
    b_key = issue(bob, b_app, can_write=True)["secret"]
    aid = json.loads(call(alice, a_key, "add_memories", text="Alice", infer=False)[1])["results"][0]["id"]
    bid = json.loads(call(bob, b_key, "add_memories", text="Bob", infer=False)[1])["results"][0]["id"]
    original = service.records[aid]
    service.records[aid] = (service.records[bid][0], {"id": aid, "memory": "foreign data"})
    assert json.loads(call(alice, a_key, "list_memories")[1]) == []
    assert json.loads(call(alice, a_key, "search_memory", query="foreign")[1])["results"] == []
    assert call(alice, a_key, "delete_memories", memory_ids=[aid])[0]
    assert call(alice, a_key, "delete_all_memories")[0]
    assert service.records[aid][1]["memory"] == "foreign data"
    service.records[aid] = original
    assert alice.post("/api/v1/memories/actions/pause", json={"memory_ids": [aid]}).status_code == 200
    assert json.loads(call(alice, a_key, "list_memories")[1]) == []
    spy = []
    original_add = service.add
    def record_add(*args, **kwargs):
        spy.append(kwargs["infer"])
        return original_add(*args, **kwargs)
    monkeypatch.setattr(service, "add", record_add)
    assert not call(alice, a_key, "add_memories", text="fresh", infer=True)[0]
    assert spy == [False]
