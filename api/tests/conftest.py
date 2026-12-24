"""Pin all test database and provider settings before importing app modules."""

import os
import tempfile
from pathlib import Path

import pytest
from sqlalchemy.engine import make_url

_temporary = tempfile.TemporaryDirectory(prefix="recalldesk-pytest-")
postgres_url = os.getenv("RECALLDESK_TEST_DATABASE_URL")
if postgres_url:
    url = make_url(postgres_url)
    if (url.get_backend_name() != "postgresql" or url.host != "127.0.0.1"
            or url.database != "recalldesk_test" or url.username != "recalldesk_test"
            or url.port != 15432):
        raise RuntimeError("Tests require the dedicated local recalldesk_test database on port 15432")
os.environ["DATABASE_URL"] = postgres_url or "sqlite:///" + (Path(_temporary.name) / "test.db").as_posix()
os.environ["OPENAI_API_KEY"] = "test-key"
os.environ["RECALLDESK_USER_ID"] = "test-reviewer"
os.environ["RECALLDESK_API_TOKEN"] = "test-token-only-for-local-tests-123456"
os.environ["RECALLDESK_REQUIRE_AUTH"] = "1"
os.environ["RECALLDESK_AUTH_MODE"] = "reviewer"
os.environ["RECALLDESK_VECTOR_STORE"] = "pgvector" if postgres_url else "qdrant"
os.environ["LLM_PROVIDER"] = "openai"
os.environ["EMBEDDER_PROVIDER"] = "openai"
os.environ["MEM0_TELEMETRY"] = "false"


@pytest.fixture
def integrated_client(monkeypatch):
    from fastapi.testclient import TestClient
    from app.database import Base, engine
    from main import app, create_default_user, create_default_app
    from tests.support import install_memory_service

    service = install_memory_service(monkeypatch.setattr)
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    create_default_user()
    create_default_app()
    try:
        with TestClient(app, headers={"Authorization": "Bearer " + os.environ["RECALLDESK_API_TOKEN"]}) as client:
            yield client, service
    finally:
        Base.metadata.drop_all(engine)


@pytest.fixture(scope="session", autouse=True)
def close_test_database():
    yield
    from app.database import engine
    engine.dispose()
    _temporary.cleanup()
