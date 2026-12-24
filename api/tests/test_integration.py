import gzip
import io
import json
from uuid import UUID, uuid4
from zipfile import ZipFile

import pytest

from app.database import SessionLocal
from app.models import AccessControl, App, Memory, MemoryState, MemoryStatusHistory, User

USER = "test-reviewer"
MEMORIES = "/api/v1/memories"
MCP_HEADERS = {"Accept": "application/json, text/event-stream"}


def create(client, text="Learning FastAPI", user=USER):
    response = client.post(MEMORIES + "/", json={"user_id": user, "text": text, "infer": False})
    assert response.status_code == 200, response.text
    assert response.json()["content"] == text
    return response.json()["id"]


def tool(client, name, arguments=None, user=USER, app="openmemory", decode=True):
    response = client.post(f"/mcp/{app}/http/{user}", headers=MCP_HEADERS, json={
        "jsonrpc": "2.0", "id": 1, "method": "tools/call",
        "params": {"name": name, "arguments": arguments or {}},
    })
    assert response.status_code == 200, response.text
    result = response.json()["result"]
    assert not result.get("isError"), result
    text = result["content"][0]["text"]
    return json.loads(text) if decode else text


@pytest.mark.parametrize("path", ["/api/v1/stats/?user_id=test-reviewer", "/api/v1/config/", "/mcp/openmemory/http/test-reviewer"])
def test_backend_authentication(integrated_client, path):
    client, _ = integrated_client
    for header in ("", "Bearer wrong", "Basic wrong"):
        response = client.get(path, headers={"Authorization": header})
        assert response.status_code == 401
        assert response.headers["www-authenticate"] == "Bearer"
    assert client.get("/healthz", headers={"Authorization": ""}).json() == {"status": "ok"}


def test_memory_creation_filter_pagination_and_stats(integrated_client):
    client, _ = integrated_client
    first = create(client, "Python backend")
    second = create(client, "AWS cloud")
    with SessionLocal() as db:
        user = User(user_id="other-user")
        db.add(user)
        db.commit()
    create(client, "Python private", "other-user")
    payload = {"user_id": USER, "sort_column": "memory", "sort_direction": "asc", "size": 1}
    page = client.post(MEMORIES + "/filter", json=payload).json()
    assert (page["total"], page["pages"]) == (2, 2)
    assert page["items"][0]["id"] == second
    page = client.post(MEMORIES + "/filter", json={**payload, "page": 2}).json()
    assert page["items"][0]["id"] == first
    page = client.post(MEMORIES + "/filter", json={**payload, "search_query": "PYTHON"}).json()
    assert [item["id"] for item in page["items"]] == [first]
    categories = client.get(MEMORIES + "/categories", params={"user_id": USER}).json()
    assert [item["name"] for item in categories["categories"]] == ["test-category"]
    category_id = categories["categories"][0]["id"]
    app_id = client.get(f"{MEMORIES}/{first}").json()["app_id"]
    filtered = client.post(MEMORIES + "/filter", json={"user_id": USER, "app_ids": [app_id], "category_ids": [category_id]}).json()
    assert {item["id"] for item in filtered["items"]} == {first, second}
    related = client.get(f"{MEMORIES}/{first}/related", params={"user_id": USER}).json()
    assert [item["id"] for item in related["items"]] == [second]
    assert client.get("/api/v1/stats/", params={"user_id": USER}).json()["total_memories"] == 2


def test_memory_lifecycle_and_history(integrated_client):
    client, service = integrated_client
    mid = create(client)
    assert client.get(f"{MEMORIES}/{mid}").json()["text"] == "Learning FastAPI"
    response = client.put(f"{MEMORIES}/{mid}", json={"user_id": USER, "memory_content": "Updated"})
    assert response.status_code == 200
    assert client.get(f"{MEMORIES}/{mid}").json()["text"] == "Updated"
    assert [item["memory"] for item in tool(client, "list_memories")] == ["Updated"]
    for state in ("paused", "active", "archived"):
        response = client.post(MEMORIES + "/actions/pause", json={"user_id": USER, "memory_ids": [mid], "state": state})
        assert response.status_code == 200, response.text
        assert client.get(f"{MEMORIES}/{mid}").json()["state"] == state
    assert client.post(MEMORIES + "/filter", json={"user_id": USER}).json()["total"] == 0
    assert client.post(MEMORIES + "/filter", json={"user_id": USER, "show_archived": True}).json()["total"] == 1
    assert client.request("DELETE", MEMORIES + "/", json={"user_id": USER, "memory_ids": [mid]}).status_code == 200
    assert mid not in service.records
    with SessionLocal() as db:
        assert db.get(Memory, UUID(mid)).state == MemoryState.deleted
        assert db.query(MemoryStatusHistory).count() == 5


def test_mcp_search_list_permissions_and_access_log(integrated_client):
    client, _ = integrated_client
    mid = create(client)
    assert [item["id"] for item in tool(client, "list_memories")] == [mid]
    assert [item["id"] for item in tool(client, "search_memory", {"query": "backend"})["results"]] == [mid]
    logs = client.get(f"{MEMORIES}/{mid}/access-log").json()
    assert {log["access_type"] for log in logs["logs"]} == {"search", "list"}
    app_id = client.get("/api/v1/apps/").json()["apps"][0]["id"]
    assert client.get(f"/api/v1/apps/{app_id}").json()["total_memories_created"] == 1
    assert [memory["id"] for memory in client.get(f"/api/v1/apps/{app_id}/memories").json()["memories"]] == [mid]
    accessed = client.get(f"/api/v1/apps/{app_id}/accessed").json()["memories"]
    assert [(item["memory"]["id"], item["access_count"]) for item in accessed] == [(mid, 2)]
    assert client.put(f"/api/v1/apps/{app_id}", params={"is_active": False}).status_code == 200
    assert tool(client, "list_memories") == []
    assert tool(client, "search_memory", {"query": "backend"}) == {"results": []}
    assert client.post(MEMORIES + "/", json={"user_id": USER, "text": "blocked"}).status_code == 403


def test_mcp_add_and_delete_are_visible_in_dashboard(integrated_client):
    client, service = integrated_client
    result = tool(client, "add_memories", {"text": "Agent fact", "infer": False})
    mid = result["results"][0]["id"]
    other = tool(client, "add_memories", {"text": "Other fact", "infer": False}, user="other-user")["results"][0]["id"]
    assert client.get(f"{MEMORIES}/{mid}").json()["text"] == "Agent fact"
    assert [record["id"] for record in tool(client, "list_memories")] == [mid]
    assert tool(client, "delete_memories", {"memory_ids": [mid, other]}, decode=False) == "Successfully deleted 1 memories"
    assert mid not in service.records and other in service.records
    assert client.get(f"{MEMORIES}/{mid}").json()["state"] == "deleted"
    remaining = create(client, "Remaining fact")
    assert tool(client, "delete_all_memories", decode=False) == "Successfully deleted all memories"
    assert remaining not in service.records and other in service.records
    assert client.get(f"{MEMORIES}/{remaining}").json()["state"] == "deleted"


def test_mcp_respects_app_acl_and_paused_memories(integrated_client):
    client, _ = integrated_client
    allowed = create(client, "Allowed")
    blocked = create(client, "Blocked")
    with SessionLocal() as db:
        app = db.query(App).filter_by(name="openmemory").one()
        for mid, effect in ((allowed, "allow"), (blocked, "deny")):
            db.add(AccessControl(subject_type="app", subject_id=app.id,
                                 object_type="memory", object_id=UUID(mid), effect=effect))
        db.commit()
    assert [record["id"] for record in tool(client, "list_memories")] == [allowed]
    assert [record["id"] for record in tool(client, "search_memory", {"query": "fact"})["results"]] == [allowed]
    assert client.post(MEMORIES + "/actions/pause", json={"user_id": USER, "memory_ids": [allowed]}).status_code == 200
    assert tool(client, "list_memories") == []


def test_config_save_and_reset(integrated_client):
    client, _ = integrated_client
    default = client.get("/api/v1/config/").json()
    assert default["mem0"]["llm"]["provider"] == "openai"
    response = client.put("/api/v1/config/openmemory", json={"custom_instructions": "Keep preferences"})
    assert response.status_code == 200
    assert client.get("/api/v1/config/").json()["openmemory"]["custom_instructions"] == "Keep preferences"
    assert client.post("/api/v1/config/reset").json()["openmemory"]["custom_instructions"] is None


def test_backup_export_and_invalid_import(integrated_client):
    client, service = integrated_client
    mid = create(client)
    response = client.post("/api/v1/backup/export", json={"user_id": USER, "include_vectors": False})
    assert response.status_code == 200, response.text
    with ZipFile(io.BytesIO(response.content)) as archive:
        records = [json.loads(line) for line in gzip.decompress(archive.read("memories.jsonl.gz")).splitlines()]
        assert [(row["id"], row["content"]) for row in records] == [(mid, "Learning FastAPI")]
        assert json.loads(archive.read("memories.json"))
    saved_backup = response.content
    assert client.put(f"{MEMORIES}/{mid}", json={"user_id": USER, "memory_content": "Modified"}).status_code == 200
    imported = client.post("/api/v1/backup/import", data={"user_id": USER}, files={"file": ("backup.zip", saved_backup, "application/zip")})
    assert imported.status_code == 200, imported.text
    assert client.get(f"{MEMORIES}/{mid}").json()["text"] == "Learning FastAPI"
    assert service.records[mid][1]["memory"] == "Learning FastAPI"
    response = client.post("/api/v1/backup/import", data={"user_id": USER}, files={"file": ("bad.zip", b"bad", "application/zip")})
    assert response.status_code == 400


def test_invalid_inputs(integrated_client):
    client, _ = integrated_client
    assert client.get(f"{MEMORIES}/{uuid4()}").status_code == 404
    assert client.get(f"{MEMORIES}/not-a-uuid").status_code == 422
    assert client.post(MEMORIES + "/filter", json={"user_id": USER, "sort_column": "invalid", "sort_direction": "asc"}).status_code == 400
    assert client.post(MEMORIES + "/", json={"user_id": "missing", "text": "test"}).status_code == 404


def test_memory_provider_unavailable_returns_failure(integrated_client, monkeypatch):
    from app.routers import memories

    client, _ = integrated_client
    monkeypatch.setattr(memories, "get_memory_client", lambda: None)
    response = client.post(MEMORIES + "/", json={"user_id": USER, "text": "not persisted"})
    assert response.status_code == 503
    assert client.get("/api/v1/stats/", params={"user_id": USER}).json()["total_memories"] == 0


def test_vector_write_failure_returns_failure(integrated_client, monkeypatch):
    client, service = integrated_client

    def reject_write(*args, **kwargs):
        raise RuntimeError("Synthetic provider failure")

    monkeypatch.setattr(service, "add", reject_write)
    response = client.post(MEMORIES + "/", json={"user_id": USER, "text": "not persisted"})
    assert response.status_code == 502
    assert client.get("/api/v1/stats/", params={"user_id": USER}).json()["total_memories"] == 0


def test_vector_update_failure_preserves_previous_memory(integrated_client, monkeypatch):
    client, service = integrated_client
    mid = create(client, "Original fact")

    def reject_update(*args, **kwargs):
        raise RuntimeError("Synthetic provider update failure")

    monkeypatch.setattr(service, "update", reject_update)
    response = client.put(f"{MEMORIES}/{mid}", json={"user_id": USER, "memory_content": "Changed fact"})
    assert response.status_code == 502
    assert client.get(f"{MEMORIES}/{mid}").json()["text"] == "Original fact"
    assert [item["memory"] for item in tool(client, "list_memories")] == ["Original fact"]
