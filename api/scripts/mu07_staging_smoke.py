"""Live development Firebase and isolated pgvector staging rehearsal.

Requires the dedicated MU-07 database on the Neon testing branch. AI embedding
and categorization are deterministic for repeatable synthetic data only.
"""
import hashlib
import json
import os
import secrets
from pathlib import Path
from uuid import UUID, uuid4

import requests
import sqlalchemy as sa
from alembic import command
from alembic.config import Config
from sqlalchemy.engine import make_url
from firebase_admin import auth
from fastapi.testclient import TestClient
from mem0.configs.base import MemoryConfig
from mem0.utils.factory import VectorStoreFactory


def main():
    url = make_url(os.environ["DATABASE_URL"])
    if url.database != "recalldesk_mu07" or os.environ.get("FIREBASE_PROJECT_ID") != "recalldesk-development" or os.environ.get("RECALLDESK_AUTH_MODE") != "firebase":
        raise RuntimeError("Use the dedicated development staging database and Firebase project")

    from app.database import Base, SessionLocal, engine
    from app.models import Memory, User
    from app.schema import upgrade_database
    from app.utils.memory import get_default_memory_config
    from tests.test_multi_user_schema import seed_legacy_memory
    from tests.test_agent_keys import call, issue, register, rpc
    from manage_account import erase_account

    if not sa.inspect(engine).has_table("alembic_version"):
        with engine.begin() as connection:
            connection.execute(sa.text("CREATE EXTENSION IF NOT EXISTS vector"))
        config = Config(str(Path(__file__).resolve().parents[1] / "alembic.ini"))
        config.set_main_option("script_location", str(Path(__file__).resolve().parents[1] / "alembic"))
        command.upgrade(config, "afd00efbd06b")
        seed_legacy_memory(engine)
    upgrade_database(engine)
    with SessionLocal() as db:
        legacy = db.query(User).filter_by(user_id="portfolio-demo").one()
        assert legacy.auth_subject is None
        assert db.query(Memory).filter_by(user_id=legacy.id, content="Existing demo memory").count() == 1
    print("Legacy migration and synthetic demo preservation verified.", flush=True)

    from main import app
    from app import mcp_server, models
    from app.routers import memories, backup
    raw = get_default_memory_config()
    config = MemoryConfig(**raw).vector_store
    store = VectorStoreFactory.create(config.provider, config.config)

    class StagingMemory:
        vector_store = store
        def __init__(self):
            self.embedding_model = self
        def embed(self, text, operation):
            digest = hashlib.sha256(text.encode()).digest()
            return [float(n + 1) / 256 for n in digest] * 24
        def add(self, text, *, user_id, metadata, infer=True, prompt=None):
            mid = str(uuid4())
            store.insert(vectors=[self.embed(text, "add")], payloads=[{**metadata, "data": text, "user_id": user_id}], ids=[mid])
            return {"results": [{"id": mid, "memory": text, "event": "ADD"}]}
        def get(self, mid):
            row = store.get(vector_id=mid)
            return {"id": mid, "memory": row.payload["data"], "user_id": row.payload["user_id"]} if row else None
        def get_all(self, *, filters):
            return {"results": [self.get(str(row.id)) for row in store.list(filters=filters, top_k=100)[0]]}
        def update(self, mid, *, text):
            row = store.get(vector_id=mid)
            store.update(vector_id=mid, vector=self.embed(text, "add"), payload={**row.payload, "data": text})
        def delete(self, mid):
            store.delete(vector_id=mid)

    service = StagingMemory()
    for module in (mcp_server, memories, backup):
        module.get_memory_client = lambda: service
    models.get_categories_for_memory = lambda text: ["staging-synthetic"]
    created = []
    profiles = []
    clients = []
    origin = os.environ["RECALLDESK_DASHBOARD_ORIGIN"]
    try:
        for label in ("alpha", "beta"):
            email = f"mu07-{label}-{uuid4().hex}@example.invalid"
            password = secrets.token_urlsafe(24)
            identity = auth.create_user(email=email, password=password, email_verified=True, app=app.state.firebase_app)
            created.append(identity.uid)
            response = requests.post("https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword", params={"key": os.environ["RECALLDESK_FIREBASE_WEB_API_KEY"]}, json={"email": email, "password": password, "returnSecureToken": True}, timeout=30)
            assert response.status_code == 200
            client = TestClient(app, base_url=origin, headers={"Origin": origin})
            clients.append(client)
            exchanged = client.post("/api/v1/auth/session", headers={"Authorization": "Bearer " + response.json()["idToken"]})
            assert exchanged.status_code == 200, (exchanged.status_code, exchanged.json().get("detail"))
            profile = client.get("/api/v1/me")
            assert profile.status_code == 200
            profiles.append(profile.json())
        alice, bob = clients
        a = issue(alice, register(alice), can_write=True, can_delete=True)
        b = issue(bob, register(bob), can_write=True)
        for client, key, label in ((alice, a, "alpha"), (bob, b, "beta")):
            assert not call(client, key["secret"], "add_memories", text=f"{label} staging memory", infer=False)[0]
        mid = json.loads(call(alice, a["secret"], "list_memories")[1])[0]["id"]
        assert alice.get(f"/api/v1/memories/{mid}").json()["text"] == "alpha staging memory"
        assert bob.get(f"/api/v1/memories/{mid}").status_code == 404
        assert json.loads(call(alice, a["secret"], "search_memory", query="alpha staging memory")[1])["results"][0]["id"] == mid
        assert all(row["id"] != mid for row in json.loads(call(bob, b["secret"], "search_memory", query="alpha staging memory")[1])["results"])
        saved = alice.post("/api/v1/backup/export", json={})
        assert saved.status_code == 200
        assert alice.put(f"/api/v1/memories/{mid}", json={"memory_content": "alpha revised"}).status_code == 200
        assert json.loads(call(alice, a["secret"], "list_memories")[1])[0]["memory"] == "alpha revised"
        restored = alice.post("/api/v1/backup/import", files={"file": ("backup.zip", saved.content, "application/zip")})
        assert restored.status_code == 200, (restored.status_code, restored.json().get("detail"))
        assert json.loads(call(alice, a["secret"], "list_memories")[1])[0]["memory"] == "alpha staging memory"
        assert alice.delete(f"/api/v1/api-keys/{a['id']}").status_code == 200
        assert rpc(alice, a["secret"], "tools/list").status_code == 401
        print("Two live Firebase accounts, Neon relational storage, real pgvector search, cross-account refusal, edit and key revocation verified.", flush=True)
        with SessionLocal() as db:
            erase_account(db, UUID(profiles[0]["id"]), app.state.firebase_app, service)
        assert bob.get("/api/v1/stats/").json()["total_memories"] == 1
        assert store.list(filters={"user_id": profiles[0]["user_id"]}, top_k=1)[0] == []
        print("Offline erasure preserved the other account.", flush=True)
    finally:
        for client in clients:
            client.close()
        for profile in profiles:
            with SessionLocal() as db:
                if db.get(User, UUID(profile["id"])) is not None:
                    erase_account(db, UUID(profile["id"]), app.state.firebase_app, service)
        for subject in created:
            try:
                auth.delete_user(subject, app=app.state.firebase_app)
            except auth.UserNotFoundError:
                pass
        engine.dispose()
        print("Disposable personal accounts and vectors cleaned up; synthetic legacy fixture retained.", flush=True)


if __name__ == "__main__":
    main()
