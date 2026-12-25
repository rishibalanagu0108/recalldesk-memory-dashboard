"""Deterministic stand-ins at external service boundaries."""

import time
import base64
import json
from types import SimpleNamespace
from uuid import uuid4


class MemoryService:
    def __init__(self):
        self.records = {}
        self.embedding_model = self
        self.vector_store = self

    def add(self, text, *, user_id, metadata, infer=True, prompt=None):
        record = {"id": str(uuid4()), "memory": text, "event": "ADD"}
        self.records[record["id"]] = (user_id, record)
        return {"results": [record]}

    def get_all(self, *, filters):
        return {"results": [{**record, "user_id": owner} for owner, record in self.records.values()
                            if owner == filters["user_id"]]}

    def list(self, *, filters, top_k):
        return ([SimpleNamespace(id=record["id"], payload={"user_id": owner, "data": record["memory"]})
                 for owner, record in self.records.values() if owner == filters["user_id"]][:top_k], None)

    def delete(self, memory_id=None, *, vector_id=None):
        self.records.pop(memory_id or vector_id, None)

    def update(self, memory_id=None, *, text=None, vector_id=None, vector=None, payload=None):
        if vector_id is not None:
            assert vector == payload["data"]
            self.records[vector_id] = (payload["user_id"], {"id": vector_id, "memory": vector})
            return
        owner, record = self.records[memory_id]
        self.records[memory_id] = (owner, {**record, "memory": text})

    def get(self, memory_id):
        record = self.records.get(memory_id)
        return {**record[1], "user_id": record[0]} if record else None

    def insert(self, *, vectors, payloads, ids):
        for vector, payload, memory_id in zip(vectors, payloads, ids, strict=True):
            assert vector == payload["data"]
            self.records[memory_id] = (payload["user_id"], {"id": memory_id, "memory": vector})

    def embed(self, text, operation):
        return text

    def search(self, *, query, vectors, top_k, filters):
        assert query == vectors
        return [SimpleNamespace(id=record["id"], score=1.0,
                                payload={"data": record["memory"], "user_id": record["user_id"]})
                for record in self.get_all(filters=filters)["results"]][:top_k]


def install_memory_service(patch):
    from app import mcp_server, models
    from app.routers import memories, backup

    service = MemoryService()
    patch(models, "get_categories_for_memory", lambda text: ["test-category"])
    for module in (memories, backup, mcp_server):
        patch(module, "get_memory_client", lambda: service)
    return service


def install_firebase_service(patch):
    from firebase_admin import auth, exceptions
    from app import authentication

    project_id = "recalldesk-test"
    revoked = set()
    sessions = {}

    def verify_id_token(token, *, app, check_revoked, clock_skew_seconds=0):
        assert app.project_id == project_id and check_revoked
        if token.endswith(".synthetic"):
            payload = token.split(".")[1]
            claims = json.loads(base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4)))
            token = claims["sub"].removeprefix("uid-")
        if token == "expired":
            raise auth.ExpiredIdTokenError("expired", None)
        if token == "revoked":
            raise auth.RevokedIdTokenError("revoked")
        if token == "unavailable":
            raise exceptions.UnavailableError("unavailable")
        if token not in {"alice", "bob", "carol", "dave", "unverified", "old", "wrong-project", "clock-near", "clock-far"}:
            raise auth.InvalidIdTokenError("invalid")
        return {
            "iss": f"https://securetoken.google.com/{project_id}",
            "aud": "other-project" if token == "wrong-project" else project_id,
            "sub": f"uid-{token}",
            "email": f"{token}@example.test",
            "email_verified": token != "unverified",
            "auth_time": time.time() + {"clock-near": 3, "clock-far": 30, "old": -600}.get(token, -1),
        }

    def create_session_cookie(token, *, expires_in, app):
        claims = verify_id_token(token, app=app, check_revoked=True)
        claims["iss"] = f"https://session.firebase.google.com/{project_id}"
        cookie = f"synthetic-session-{uuid4()}"
        sessions[cookie] = claims
        return cookie

    def verify_session_cookie(cookie, *, app, check_revoked, clock_skew_seconds=0):
        assert app.project_id == project_id and check_revoked
        if cookie == "expired":
            raise auth.ExpiredSessionCookieError("expired", None)
        if cookie not in sessions:
            raise auth.InvalidSessionCookieError("invalid")
        claims = sessions[cookie]
        if claims["sub"] in revoked:
            raise auth.RevokedSessionCookieError("revoked")
        return claims

    def revoke_refresh_tokens(uid, *, app):
        assert app.project_id == project_id
        revoked.add(uid)

    patch(authentication, "initialize_firebase", lambda configured: SimpleNamespace(project_id=configured))
    patch(auth, "verify_id_token", verify_id_token)
    patch(auth, "create_session_cookie", create_session_cookie)
    patch(auth, "verify_session_cookie", verify_session_cookie)
    patch(auth, "revoke_refresh_tokens", revoke_refresh_tokens)
