"""Deterministic stand-ins at the external AI/vector-service boundary."""

from types import SimpleNamespace
from uuid import uuid4


class MemoryService:
    def __init__(self):
        self.records = {}
        self.embedding_model = self
        self.vector_store = self

    def add(self, text, *, user_id, metadata, infer=True):
        record = {"id": str(uuid4()), "memory": text, "event": "ADD"}
        self.records[record["id"]] = (user_id, record)
        return {"results": [record]}

    def get_all(self, *, filters):
        return {"results": [record for owner, record in self.records.values()
                            if owner == filters["user_id"]]}

    def delete(self, memory_id):
        self.records.pop(memory_id, None)

    def update(self, memory_id, *, text):
        owner, record = self.records[memory_id]
        self.records[memory_id] = (owner, {**record, "memory": text})

    def get(self, memory_id):
        return self.records.get(memory_id)

    def insert(self, *, vectors, payloads, ids):
        for vector, payload, memory_id in zip(vectors, payloads, ids, strict=True):
            assert vector == payload["data"]
            self.records[memory_id] = (payload["user_id"], {"id": memory_id, "memory": vector})

    def embed(self, text, operation):
        return text

    def search(self, *, query, vectors, top_k, filters):
        assert query == vectors
        return [SimpleNamespace(id=record["id"], score=1.0,
                                payload={"data": record["memory"]})
                for record in self.get_all(filters=filters)["results"]][:top_k]


def install_memory_service(patch):
    from app import mcp_server, models
    from app.routers import memories, backup

    service = MemoryService()
    patch(models, "get_categories_for_memory", lambda text: ["test-category"])
    for module in (memories, backup, mcp_server):
        patch(module, "get_memory_client", lambda: service)
    return service
