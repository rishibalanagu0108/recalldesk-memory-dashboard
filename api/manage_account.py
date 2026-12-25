"""Offline, operator-authorized personal-account erasure."""

import argparse
import os
from datetime import UTC, datetime
from uuid import UUID

from firebase_admin import auth
from sqlalchemy import or_, select

from app.authentication import initialize_firebase
from app.database import SessionLocal
from app.models import (AccessControl, ApiKey, App, ArchivePolicy, Category, Config, Memory,
                        MemoryAccessLog, MemoryStatusHistory, User, memory_categories)
from app.utils.memory import get_memory_client


def erase_namespace(store, namespace: str):
    """Delete only rows whose returned payload confirms the intended namespace."""
    seen = set()
    while True:
        rows = store.list(filters={"user_id": namespace}, top_k=100)[0]
        if not rows:
            return
        ids = {str(row.id) for row in rows}
        if seen & ids or any(row.payload.get("user_id") != namespace for row in rows):
            raise RuntimeError("Vector ownership or deletion could not be verified")
        seen.update(ids)
        for row in rows:
            store.delete(vector_id=str(row.id))


def erase_account(db, user_id: UUID, firebase_app, memory_client):
    user = db.get(User, user_id)
    if user is None or user.auth_issuer != f"https://session.firebase.google.com/{firebase_app.project_id}" or not user.auth_subject:
        raise ValueError("No personal account for the configured identity project")
    if memory_client is None:
        raise RuntimeError("Memory service is unavailable")
    subject, namespace = user.auth_subject, user.user_id
    if not namespace:
        raise ValueError("Missing account namespace")

    # The operator stops request serving before running this command. Disable the
    # identity and revoke keys first so a failed removal can be safely retried.
    try:
        auth.update_user(subject, disabled=True, app=firebase_app)
        auth.revoke_refresh_tokens(subject, app=firebase_app)
    except auth.UserNotFoundError:
        pass
    app_ids = select(App.id).where(App.owner_id == user_id)
    memory_ids = select(Memory.id).where(Memory.user_id == user_id)
    db.query(ApiKey).filter(ApiKey.app_id.in_(app_ids), ApiKey.revoked_at.is_(None)).update(
        {ApiKey.revoked_at: datetime.now(UTC)}, synchronize_session=False)
    db.commit()

    erase_namespace(memory_client.vector_store, namespace)
    if getattr(memory_client, "entity_store", None) is not None:
        erase_namespace(memory_client.entity_store, namespace)
    # The personal-mode Mem0 history is in-memory and request serving is stopped.
    try:
        auth.delete_user(subject, app=firebase_app)
    except auth.UserNotFoundError:
        pass

    category_ids = list(db.execute(select(memory_categories.c.category_id).where(memory_categories.c.memory_id.in_(memory_ids))).scalars())
    db.execute(memory_categories.delete().where(memory_categories.c.memory_id.in_(memory_ids)))
    db.query(MemoryAccessLog).filter(or_(MemoryAccessLog.memory_id.in_(memory_ids), MemoryAccessLog.app_id.in_(app_ids))).delete(synchronize_session=False)
    db.query(MemoryStatusHistory).filter(or_(MemoryStatusHistory.memory_id.in_(memory_ids), MemoryStatusHistory.changed_by == user_id)).delete(synchronize_session=False)
    db.query(AccessControl).filter(or_(
        (AccessControl.subject_type == "user") & (AccessControl.subject_id == user_id),
        (AccessControl.subject_type == "app") & AccessControl.subject_id.in_(app_ids),
        (AccessControl.object_type == "memory") & AccessControl.object_id.in_(memory_ids),
    )).delete(synchronize_session=False)
    db.query(ArchivePolicy).filter(or_(
        (ArchivePolicy.criteria_type == "user") & (ArchivePolicy.criteria_id == user_id),
        (ArchivePolicy.criteria_type == "app") & ArchivePolicy.criteria_id.in_(app_ids),
        (ArchivePolicy.criteria_type == "memory") & ArchivePolicy.criteria_id.in_(memory_ids),
    )).delete(synchronize_session=False)
    db.query(ApiKey).filter(ApiKey.app_id.in_(app_ids)).delete(synchronize_session=False)
    db.query(Memory).filter(Memory.user_id == user_id).delete(synchronize_session=False)
    db.query(App).filter(App.owner_id == user_id).delete(synchronize_session=False)
    db.query(Config).filter(Config.key == f"user:{user_id}").delete(synchronize_session=False)
    db.query(Category).filter(Category.id.in_(category_ids), ~Category.id.in_(select(memory_categories.c.category_id))).delete(synchronize_session=False)
    db.query(User).filter(User.id == user_id).delete(synchronize_session=False)
    db.commit()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--user-id", type=UUID, required=True)
    parser.add_argument("--confirm", type=UUID, required=True, help="Repeat the verified internal account ID")
    parser.add_argument("--offline", action="store_true", help="Confirm all API workers are stopped")
    args = parser.parse_args()
    if (args.user_id != args.confirm or not args.offline or os.getenv("RECALLDESK_AUTH_MODE") != "firebase"
            or not os.getenv("FIREBASE_PROJECT_ID") or not os.getenv("DATABASE_URL")):
        parser.error("Require matching account IDs, offline maintenance, Firebase mode, project and database")
    app = initialize_firebase(os.environ["FIREBASE_PROJECT_ID"])
    with SessionLocal() as db:
        erase_account(db, args.user_id, app, get_memory_client())
    print("Personal account removed from live stores. Apply the documented backup retention policy.")


if __name__ == "__main__":
    main()
