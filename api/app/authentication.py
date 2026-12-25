"""Firebase session authentication and server-derived RecallDesk identities."""

import datetime
import json
import os
import time
from urllib.parse import urlsplit
from uuid import uuid4

import firebase_admin
from firebase_admin import auth, credentials, exceptions
from fastapi import APIRouter, Depends, FastAPI, HTTPException, Request
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from starlette.responses import JSONResponse

from app.database import get_db
from app.rate_limits import RateLimits
from app.models import User

SESSION_COOKIE = "recalldesk_session"
SESSION_SECONDS = 86400
CLOCK_SKEW_SECONDS = 5

router = APIRouter(prefix="/api/v1", tags=["authentication"])

INVALID_CREDENTIAL_ERRORS = (
    ValueError,
    auth.InvalidIdTokenError,
    auth.ExpiredIdTokenError,
    auth.RevokedIdTokenError,
    auth.InvalidSessionCookieError,
    auth.ExpiredSessionCookieError,
    auth.RevokedSessionCookieError,
    auth.UserDisabledError,
    auth.UserNotFoundError,
)


def initialize_firebase(project_id: str):
    if os.getenv("FIREBASE_AUTH_EMULATOR_HOST"):
        raise RuntimeError("Firebase authentication must use the configured real project")
    account_json = os.getenv("FIREBASE_SERVICE_ACCOUNT_JSON")
    if not account_json and not os.getenv("GOOGLE_APPLICATION_CREDENTIALS"):
        raise RuntimeError("Firebase authentication requires server-only Admin credentials")
    try:
        if account_json:
            account = json.loads(account_json)
            if account.get("project_id") != project_id:
                raise ValueError("Firebase project mismatch")
            credential = credentials.Certificate(account)
        else:
            credential = credentials.ApplicationDefault()
            if credential.project_id != project_id:
                raise ValueError("Firebase project mismatch")
        try:
            existing = firebase_admin.get_app("recalldesk")
        except ValueError:
            return firebase_admin.initialize_app(credential, {"projectId": project_id}, name="recalldesk")
        if existing.project_id != project_id:
            raise ValueError("Firebase project mismatch")
        return existing
    except (ValueError, AttributeError) as error:
        raise RuntimeError("Invalid Firebase Admin configuration") from error


def configure_firebase(app: FastAPI):
    project_id = os.getenv("FIREBASE_PROJECT_ID", "")
    origin = os.getenv("RECALLDESK_DASHBOARD_ORIGIN", "").rstrip("/")
    url = urlsplit(origin)
    if not project_id or url.scheme not in {"http", "https"} or not url.netloc or url.path or url.query or url.fragment or url.username:
        raise RuntimeError("Firebase authentication requires FIREBASE_PROJECT_ID and a dashboard origin")
    if url.scheme != "https" and url.hostname not in {"localhost", "127.0.0.1"}:
        raise RuntimeError("Firebase authentication requires HTTPS outside localhost")
    app.state.firebase_app = initialize_firebase(project_id)
    app.state.firebase_project_id = project_id
    app.state.dashboard_origin = origin
    app.state.rate_limits = RateLimits()
    app.add_middleware(FirebaseRouteGate)
    app.include_router(router)


class FirebaseRouteGate:
    """Expose the tenant-authorized dashboard routes and the authenticated agent transport."""

    ALLOWED = {
        ("GET", "/healthz"),
        ("GET", "/api/v1/me"),
        ("POST", "/api/v1/auth/session"),
        ("POST", "/api/v1/auth/logout"),
    }

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        path = scope.get("path", "").rstrip("/")
        dashboard_resource = (
            any(path == prefix or path.startswith(prefix + "/") for prefix in (
                "/api/v1/apps", "/api/v1/memories", "/api/v1/stats", "/api/v1/backup", "/api/v1/api-keys"
            )) or path in {"/api/v1/config", "/api/v1/config/openmemory", "/api/v1/config/reset"}
        )
        if scope["type"] != "http" or (scope["method"], scope["path"]) in self.ALLOWED or dashboard_resource or path == "/mcp/http":
            if scope["type"] == "http" and path != "/healthz":
                client = scope.get("client")
                try:
                    scope["app"].state.rate_limits.check("network", client[0] if client else "unknown")
                except HTTPException as error:
                    await JSONResponse({"detail": error.detail}, status_code=429, headers=error.headers)(scope, receive, send)
                    return
            await self.app(scope, receive, send)
            return
        response = JSONResponse({"detail": "Resource access is unavailable in Firebase identity mode"},
                                status_code=403, headers={"Cache-Control": "no-store"})
        await response(scope, receive, send)


def require_dashboard_origin(request: Request):
    if request.headers.get("origin") != request.app.state.dashboard_origin:
        raise HTTPException(status_code=403, detail="Expected an authorized dashboard origin")


def verified_claims(request: Request, token: str, *, session: bool):
    if not token:
        raise HTTPException(status_code=401, detail="Authentication required")
    verifier = auth.verify_session_cookie if session else auth.verify_id_token
    try:
        claims = verifier(token, app=request.app.state.firebase_app, check_revoked=True, clock_skew_seconds=CLOCK_SKEW_SECONDS)
    except INVALID_CREDENTIAL_ERRORS as error:
        raise HTTPException(status_code=401, detail="Invalid or expired authentication") from error
    except (auth.CertificateFetchError, exceptions.FirebaseError) as error:
        raise HTTPException(status_code=503, detail="Authentication service unavailable") from error

    project_id = request.app.state.firebase_project_id
    issuer = f"https://{'session.firebase.google' if session else 'securetoken.google'}.com/{project_id}"
    subject = claims.get("sub")
    if claims.get("iss") != issuer or claims.get("aud") != project_id or not isinstance(subject, str) or not subject:
        raise HTTPException(status_code=401, detail="Invalid authentication identity")
    if claims.get("email_verified") is not True or not claims.get("email"):
        raise HTTPException(status_code=403, detail="Email verification is required")
    return claims


def require_session(request: Request):
    return verified_claims(request, request.cookies.get(SESSION_COOKIE, ""), session=True)


def provision_user(db: Session, claims: dict) -> User:
    identity = {"auth_issuer": claims["iss"], "auth_subject": claims["sub"]}
    existing = db.query(User).filter_by(**identity).first()
    if existing:
        return existing

    # An identity from the provider must never claim a legacy account by email.
    user = User(user_id=str(uuid4()), email=claims["email"], name=claims.get("name"), **identity)
    db.add(user)
    try:
        db.commit()
    except IntegrityError as error:
        db.rollback()
        existing = db.query(User).filter_by(**identity).first()
        if existing:
            return existing
        raise HTTPException(status_code=409, detail="Account identity could not be provisioned") from error
    db.refresh(user)
    return user


def dashboard_user(request: Request, db: Session = Depends(get_db)) -> User | None:
    """Resolve the authenticated owner; reviewer mode retains its existing contract."""
    if not hasattr(request.app.state, "firebase_app"):
        return None
    if request.method not in {"GET", "HEAD"}:
        require_dashboard_origin(request)
    claims = require_session(request)
    request.app.state.rate_limits.check("dashboard", claims["sub"])
    return provision_user(db, claims)


def require_dashboard_user(principal: User | None = Depends(dashboard_user)) -> User:
    if principal is None:
        raise HTTPException(status_code=403, detail="A personal dashboard session is required")
    return principal


def resolve_user(db: Session, principal: User | None, user_id: str | None) -> User:
    if principal is not None:
        return principal
    user = db.query(User).filter(User.user_id == user_id).first()
    if user is None:
        raise HTTPException(status_code=404, detail="User not found")
    return user


@router.post("/auth/session")
def create_session(request: Request):
    require_dashboard_origin(request)
    scheme, _, token = request.headers.get("authorization", "").partition(" ")
    if scheme.lower() != "bearer" or not token:
        raise HTTPException(status_code=401, detail="Firebase ID token required")
    claims = verified_claims(request, token, session=False)
    request.app.state.rate_limits.check("session", claims["sub"])
    auth_time = claims.get("auth_time")
    if not isinstance(auth_time, (int, float)) or not -CLOCK_SKEW_SECONDS <= time.time() - auth_time <= 300:
        raise HTTPException(status_code=401, detail="Recent sign-in required")

    try:
        cookie = auth.create_session_cookie(token, expires_in=datetime.timedelta(seconds=SESSION_SECONDS),
                                            app=request.app.state.firebase_app)
    except INVALID_CREDENTIAL_ERRORS as error:
        raise HTTPException(status_code=401, detail="Invalid or expired authentication") from error
    except exceptions.FirebaseError as error:
        raise HTTPException(status_code=503, detail="Authentication service unavailable") from error

    response = JSONResponse({"status": "authenticated"}, headers={"Cache-Control": "no-store"})
    response.set_cookie(SESSION_COOKIE, cookie, max_age=SESSION_SECONDS, httponly=True,
                        secure=True, samesite="lax", path="/")
    return response


@router.get("/me")
def get_me(request: Request, db: Session = Depends(get_db)):
    user = dashboard_user(request, db)
    return JSONResponse({"id": str(user.id), "user_id": user.user_id, "email": user.email, "name": user.name},
                        headers={"Cache-Control": "no-store"})


@router.post("/auth/logout")
def logout(request: Request):
    require_dashboard_origin(request)
    status = 200
    body = {"status": "signed_out"}
    if request.cookies.get(SESSION_COOKIE):
        try:
            claims = require_session(request)
            auth.revoke_refresh_tokens(claims["sub"], app=request.app.state.firebase_app)
        except HTTPException as error:
            if error.status_code == 503:
                status, body = 503, {"detail": "Session revocation unavailable"}
        except exceptions.FirebaseError:
            status, body = 503, {"detail": "Session revocation unavailable"}
    response = JSONResponse(body, status_code=status, headers={"Cache-Control": "no-store"})
    response.delete_cookie(SESSION_COOKIE, path="/", secure=True, httponly=True, samesite="lax")
    return response
