import datetime
import os
from uuid import uuid4

from app.config import DEFAULT_APP_ID, USER_ID
from app.database import SessionLocal, engine
from app.hosting import configure_hosting
from app.mcp_server import setup_mcp_server
from app.models import App, User
from app.schema import upgrade_database
from app.routers.api_keys import router as api_keys_router
from app.routers import apps_router, backup_router, config_router, memories_router, stats_router
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi_pagination import add_pagination
from sqlalchemy import text

app = FastAPI(title="RecallDesk Memory API")

auth_mode = os.getenv("RECALLDESK_AUTH_MODE", "reviewer")
app.add_middleware(
    CORSMiddleware,
    allow_origins=[os.getenv("RECALLDESK_DASHBOARD_ORIGIN", "").rstrip("/")] if auth_mode == "firebase" else ["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
configure_hosting(app)


@app.get("/healthz", include_in_schema=False)
def health():
    with engine.connect() as connection:
        connection.execute(text("SELECT 1"))
    return {"status": "ok"}

if os.getenv("RECALLDESK_VECTOR_STORE") == "pgvector":
    if engine.dialect.name != "postgresql":
        raise RuntimeError("The pgvector store requires a PostgreSQL DATABASE_URL")
    with engine.begin() as connection:
        connection.execute(text("CREATE EXTENSION IF NOT EXISTS vector"))

# Upgrade the database before loading application records.
upgrade_database(engine)

# Check for USER_ID and create default user if needed
def create_default_user():
    db = SessionLocal()
    try:
        # Check if user exists
        user = db.query(User).filter(User.user_id == USER_ID).first()
        if not user:
            # Create default user
            user = User(
                id=uuid4(),
                user_id=USER_ID,
                name="Default User",
                created_at=datetime.datetime.now(datetime.UTC)
            )
            db.add(user)
            db.commit()
    finally:
        db.close()


def create_default_app():
    db = SessionLocal()
    try:
        user = db.query(User).filter(User.user_id == USER_ID).first()
        if not user:
            return

        # Check if app already exists
        existing_app = db.query(App).filter(
            App.name == DEFAULT_APP_ID,
            App.owner_id == user.id
        ).first()

        if existing_app:
            return

        app = App(
            id=uuid4(),
            name=DEFAULT_APP_ID,
            owner_id=user.id,
            created_at=datetime.datetime.now(datetime.UTC),
            updated_at=datetime.datetime.now(datetime.UTC),
        )
        db.add(app)
        db.commit()
    finally:
        db.close()

# The legacy demo account is only created in private reviewer mode.
if auth_mode == "reviewer":
    create_default_user()
    create_default_app()

# Setup MCP server
setup_mcp_server(app)

# Include routers
app.include_router(memories_router)
app.include_router(apps_router)
app.include_router(api_keys_router)
app.include_router(stats_router)
app.include_router(config_router)
app.include_router(backup_router)

# Add pagination support
add_pagination(app)
