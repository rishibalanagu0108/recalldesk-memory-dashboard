"""Dashboard key management and verified agent credentials."""

from dataclasses import dataclass
from datetime import UTC, datetime
from hashlib import sha256
from secrets import compare_digest, token_urlsafe
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import JSONResponse
from fastapi.encoders import jsonable_encoder
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.authentication import require_dashboard_user
from app.database import get_db
from app.models import ApiKey, App, User

router = APIRouter(prefix="/api/v1/api-keys", tags=["agent keys"])
SCOPES = ("can_read", "can_write", "can_delete", "can_delete_all")


class IssueKeyRequest(BaseModel):
    app_id: UUID
    name: str = Field(min_length=1, max_length=128)
    can_read: bool = True
    can_write: bool = False
    can_delete: bool = False
    can_delete_all: bool = False
    expires_at: datetime | None = None


def utc(value: datetime) -> datetime:
    return value.replace(tzinfo=UTC) if value.tzinfo is None else value.astimezone(UTC)


def key_metadata(key: ApiKey) -> dict:
    data = {name: getattr(key, name) for name in ("id", "app_id", "name", *SCOPES)}
    for name in ("created_at", "expires_at", "last_used_at", "revoked_at"):
        value = getattr(key, name)
        data[name] = utc(value) if value is not None else None
    return data


def issue_key(db: Session, **values):
    key_id = uuid4()
    secret = f"rdk_{key_id.hex}.{token_urlsafe(32)}"
    key = ApiKey(id=key_id, secret_digest=sha256(secret.encode()).hexdigest(), **values)
    db.add(key)
    return key, secret


def owned_keys(db: Session, user: User):
    return db.query(ApiKey).join(App, App.id == ApiKey.app_id).filter(App.owner_id == user.id)


def owned_key(db: Session, user: User, key_id: UUID):
    key = owned_keys(db, user).filter(ApiKey.id == key_id).with_for_update().first()
    if key is None:
        raise HTTPException(status_code=404, detail="API key not found")
    return key


def created_response(key: ApiKey, secret: str):
    return JSONResponse(jsonable_encoder({**key_metadata(key), "secret": secret}), status_code=201,
                        headers={"Cache-Control": "no-store"})


@router.get("/")
def list_keys(db: Session = Depends(get_db), user: User = Depends(require_dashboard_user)):
    keys = owned_keys(db, user).order_by(ApiKey.created_at.desc()).all()
    return JSONResponse(jsonable_encoder([key_metadata(key) for key in keys]), headers={"Cache-Control": "no-store"})


@router.post("/", status_code=201)
def create_key(request: IssueKeyRequest, db: Session = Depends(get_db), user: User = Depends(require_dashboard_user)):
    app = db.query(App).filter_by(id=request.app_id, owner_id=user.id).first()
    if app is None:
        raise HTTPException(status_code=404, detail="Agent not found")
    name = request.name.strip()
    expiration = request.expires_at
    if not name or not any(getattr(request, scope) for scope in SCOPES):
        raise HTTPException(status_code=422, detail="Name and at least one permission are required")
    if expiration is not None and (expiration.tzinfo is None or utc(expiration) <= datetime.now(UTC)):
        raise HTTPException(status_code=422, detail="Expiration must be a future timestamp with timezone")
    key, secret = issue_key(db, **{**request.model_dump(), "name": name})
    db.commit()
    db.refresh(key)
    return created_response(key, secret)


@router.delete("/{key_id}")
def revoke_key(key_id: UUID, db: Session = Depends(get_db), user: User = Depends(require_dashboard_user)):
    key = owned_key(db, user, key_id)
    if key.revoked_at is None:
        key.revoked_at = datetime.now(UTC)
        db.commit()
    return JSONResponse(jsonable_encoder(key_metadata(key)), headers={"Cache-Control": "no-store"})


@router.post("/{key_id}/rotate", status_code=201)
def rotate_key(key_id: UUID, db: Session = Depends(get_db), user: User = Depends(require_dashboard_user)):
    old = owned_key(db, user, key_id)
    now = datetime.now(UTC)
    if old.revoked_at is not None or (old.expires_at is not None and utc(old.expires_at) <= now):
        raise HTTPException(status_code=409, detail="API key is no longer active")
    # The conditional update also makes rotation single-use on databases without row locks.
    changed = db.query(ApiKey).filter(ApiKey.id == old.id, ApiKey.revoked_at.is_(None)).update(
        {ApiKey.revoked_at: now}, synchronize_session=False
    )
    if changed != 1:
        db.rollback()
        raise HTTPException(status_code=409, detail="API key is no longer active")
    key, secret = issue_key(db, **{name: getattr(old, name) for name in ("app_id", "name", "expires_at", *SCOPES)})
    db.commit()
    db.refresh(key)
    return created_response(key, secret)


@dataclass(frozen=True)
class AgentIdentity:
    key_id: UUID
    owner_id: UUID
    app_id: UUID
    namespace: str
    app_name: str


def active_agent(db: Session, key_id: UUID):
    row = db.query(ApiKey, App, User).select_from(ApiKey).join(App, App.id == ApiKey.app_id).join(User, User.id == App.owner_id).filter(
        ApiKey.id == key_id, ApiKey.revoked_at.is_(None), User.auth_subject.is_not(None), App.is_active.is_(True)
    ).first()
    if row is None or (row[0].expires_at is not None and utc(row[0].expires_at) <= datetime.now(UTC)):
        return None
    return row


def authenticate_agent(request: Request, db: Session = Depends(get_db)) -> AgentIdentity:
    if not hasattr(request.app.state, "firebase_app"):
        raise HTTPException(status_code=403, detail="Agent keys require personal-account mode")
    # Parse only the public key identifier before looking up its constant-time digest.
    scheme, _, credential = request.headers.get("authorization", "").partition(" ")
    denied = HTTPException(status_code=401, detail="Invalid agent credential", headers={"WWW-Authenticate": "Bearer"})
    if scheme.lower() != "bearer" or len(credential) != 80 or not credential.startswith("rdk_"):
        raise denied
    public_id, separator, secret = credential[4:].partition(".")
    if not separator or len(public_id) != 32 or len(secret) != 43:
        raise denied
    try:
        key_id = UUID(hex=public_id)
    except ValueError:
        raise denied from None
    row = active_agent(db, key_id)
    if row is None or not compare_digest(row[0].secret_digest, sha256(credential.encode()).hexdigest()):
        raise denied
    key, app, owner = row
    request.app.state.rate_limits.check("agent", str(owner.id))
    identity = AgentIdentity(key.id, owner.id, app.id, owner.user_id, app.name)
    key.last_used_at = datetime.now(UTC)
    db.commit()
    return identity
