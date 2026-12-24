"""Exercise production pgvector configuration with fixed, hand-picked embeddings."""

import os
from uuid import uuid4

import pytest

from app.utils.memory import get_default_memory_config


def test_hosted_gemini_vector_configuration(monkeypatch):
    monkeypatch.setenv("RECALLDESK_VECTOR_STORE", "pgvector")
    monkeypatch.setenv("LLM_PROVIDER", "gemini")
    monkeypatch.setenv("LLM_MODEL", "gemini-3.5-flash-lite")
    monkeypatch.setenv("EMBEDDER_PROVIDER", "gemini")
    monkeypatch.setenv("EMBEDDER_MODEL", "gemini-embedding-2")
    config = get_default_memory_config()
    assert config["vector_store"]["provider"] == "pgvector"
    assert config["vector_store"]["config"]["embedding_model_dims"] == 768
    assert config["vector_store"]["config"]["connection_string"] == os.environ["DATABASE_URL"]
    assert config["llm"]["config"]["model"] == "gemini-3.5-flash-lite"
    assert config["embedder"]["config"]["model"] == "gemini-embedding-2"


@pytest.mark.skipif(not os.environ.get("RECALLDESK_TEST_DATABASE_URL"), reason="requires disposable pgvector database")
def test_pgvector_search_ranking_filter_and_deletion(monkeypatch):
    from mem0.configs.base import MemoryConfig
    from mem0.utils.factory import VectorStoreFactory

    monkeypatch.setenv("LLM_PROVIDER", "gemini")
    monkeypatch.setenv("LLM_MODEL", "gemini-3.5-flash-lite")
    monkeypatch.setenv("EMBEDDER_PROVIDER", "gemini")
    monkeypatch.setenv("EMBEDDER_MODEL", "gemini-embedding-2")
    raw_config = get_default_memory_config()
    raw_config["vector_store"]["config"]["collection_name"] = "test_vectors_" + uuid4().hex
    config = MemoryConfig(**raw_config).vector_store
    store = VectorStoreFactory.create(config.provider, config.config)
    try:
        ids = [str(uuid4()) for _ in range(3)]
        near = [1.0, 0.0] + [0.0] * 766
        distant = [0.0, 1.0] + [0.0] * 766
        store.insert(vectors=[near, distant, near], ids=ids, payloads=[
            {"user_id": "alice", "data": "near"},
            {"user_id": "alice", "data": "distant"},
            {"user_id": "bob", "data": "another user's memory"},
        ])
        hits = store.search(query="test", vectors=near, top_k=2, filters={"user_id": "alice"})
        assert [hit.id for hit in hits] == ids[:2]
        assert hits[0].score > hits[1].score
        store.delete(ids[0])
        assert [hit.id for hit in store.search(query="test", vectors=near, top_k=2, filters={"user_id": "alice"})] == [ids[1]]
    finally:
        store.delete_col()
