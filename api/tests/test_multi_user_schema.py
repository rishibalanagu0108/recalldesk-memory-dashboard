"""Exercise the additive identity migration on fresh and populated databases."""

import hashlib
import os
from pathlib import Path
from uuid import uuid4

import pytest
import sqlalchemy as sa
from alembic import command
from alembic.config import Config
from sqlalchemy.engine import make_url
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from sqlalchemy.schema import CreateSchema, DropSchema

from app.models import ApiKey, App, Memory, User
from app.schema import upgrade_database

LEGACY_REVISION = "afd00efbd06b"
ISSUER = "https://session.firebase.google.com/recalldesk-test"


@pytest.fixture
def migration_database(tmp_path, monkeypatch):
    postgres_url = os.getenv("RECALLDESK_TEST_DATABASE_URL")
    admin_engine = None
    schema = None
    if postgres_url:
        # conftest restricts this URL to the dedicated disposable test database.
        test_url = make_url(postgres_url).set(drivername="postgresql+psycopg2")
        admin_engine = sa.create_engine(test_url)
        schema = "recalldesk_migration_" + uuid4().hex
        with admin_engine.begin() as connection:
            connection.execute(CreateSchema(schema))
        url = test_url.update_query_dict({"options": f"-csearch_path={schema}"})
    else:
        url = make_url("sqlite:///" + (tmp_path / "migration.db").as_posix())

    engine = sa.create_engine(url)
    if engine.dialect.name == "sqlite":
        @sa.event.listens_for(engine, "connect")
        def enforce_foreign_keys(connection, _):
            connection.execute("PRAGMA foreign_keys=ON")

    migration_url = url.set(drivername="postgresql") if postgres_url else url
    monkeypatch.setenv("DATABASE_URL", migration_url.render_as_string(hide_password=False))
    api_dir = Path(__file__).resolve().parents[1]
    config = Config(str(api_dir / "alembic.ini"))
    config.set_main_option("script_location", str(api_dir / "alembic"))

    try:
        yield engine, config
    finally:
        engine.dispose()
        if admin_engine is not None:
            with admin_engine.begin() as connection:
                connection.execute(DropSchema(schema, cascade=True))
            admin_engine.dispose()


def seed_legacy_memory(engine):
    user_id, app_id, memory_id = uuid4(), uuid4(), uuid4()

    def database_id(value):
        return value.hex if engine.dialect.name == "sqlite" else str(value)

    with engine.begin() as connection:
        connection.execute(sa.text("INSERT INTO users (id, user_id) VALUES (:id, :name)"),
                           {"id": database_id(user_id), "name": "portfolio-demo"})
        connection.execute(sa.text("INSERT INTO apps (id, owner_id, name) VALUES (:id, :owner, :name)"),
                           {"id": database_id(app_id), "owner": database_id(user_id), "name": "openmemory"})
        connection.execute(sa.text("INSERT INTO memories (id, user_id, app_id, content, state) "
                                   "VALUES (:id, :user, :app, :content, 'active')"),
                           {"id": database_id(memory_id), "user": database_id(user_id),
                            "app": database_id(app_id), "content": "Existing demo memory"})
    return user_id, app_id, memory_id


def test_upgrade_preserves_existing_demo_data(migration_database):
    engine, config = migration_database
    command.upgrade(config, LEGACY_REVISION)
    user_id, app_id, memory_id = seed_legacy_memory(engine)
    command.upgrade(config, "head")

    with Session(engine) as db:
        demo = db.get(User, user_id)
        assert demo.user_id == "portfolio-demo"
        assert demo.auth_subject is None and demo.auth_issuer is None
        assert db.get(App, app_id).owner_id == user_id
        memory = db.get(Memory, memory_id)
        assert (memory.user_id, memory.app_id, memory.content) == (user_id, app_id, "Existing demo memory")
        assert db.query(ApiKey).count() == 0


def test_fresh_schema_enforces_identity_and_agent_key_constraints(migration_database):
    engine, config = migration_database
    command.upgrade(config, "head")

    with Session(engine) as db:
        alice = User(user_id="alice-namespace", auth_issuer=ISSUER, auth_subject="alice")
        bob = User(user_id="bob-namespace", auth_issuer=ISSUER, auth_subject="bob")
        db.add_all([alice, bob])
        db.commit()
        agent = App(name="Alice's agent", owner_id=alice.id)
        db.add(agent)
        db.commit()
        agent_id = agent.id
        digest = hashlib.sha256(b"synthetic-test-secret").hexdigest()
        key = ApiKey(app_id=agent_id, name="Test key", secret_digest=digest)
        db.add(key)
        db.commit()

        assert key.can_read is True
        assert key.can_write is False
        assert key.can_delete is False
        assert key.can_delete_all is False
        assert key.revoked_at is None
        assert db.query(ApiKey).join(App, ApiKey.app_id == App.id).filter(App.owner_id == bob.id).count() == 0

        invalid_records = [
            User(user_id="duplicate-identity", auth_issuer=ISSUER, auth_subject="alice"),
            User(user_id="incomplete-identity", auth_issuer=ISSUER),
            ApiKey(app_id=agent_id, name="Duplicate digest", secret_digest=digest),
            ApiKey(app_id=agent_id, name="Invalid digest", secret_digest="too-short"),
            ApiKey(app_id=uuid4(), name="Missing app", secret_digest="b" * 64),
        ]
        for record in invalid_records:
            db.add(record)
            with pytest.raises(IntegrityError):
                db.commit()
            db.rollback()

        assert db.query(User).count() == 2
        assert db.query(ApiKey).count() == 1


def test_startup_upgrades_unversioned_legacy_database(migration_database):
    engine, config = migration_database
    command.upgrade(config, LEGACY_REVISION)
    user_id, app_id, memory_id = seed_legacy_memory(engine)
    with engine.begin() as connection:
        connection.execute(sa.text("DROP TABLE alembic_version"))

    # Match application engine settings for the SQLite batch migration.
    migration_engine = sa.create_engine(engine.url)
    try:
        upgrade_database(migration_engine)
        upgrade_database(migration_engine)
    finally:
        migration_engine.dispose()

    with Session(engine) as db:
        assert db.get(User, user_id).auth_subject is None
        assert db.get(App, app_id).owner_id == user_id
        assert db.get(Memory, memory_id).content == "Existing demo memory"
        assert db.execute(sa.text("SELECT version_num FROM alembic_version")).scalar_one() == "multi_user_identity"


def test_startup_rejects_partial_unversioned_schema(migration_database):
    engine, _ = migration_database
    with engine.begin() as connection:
        connection.execute(sa.text("CREATE TABLE users (id VARCHAR(36) PRIMARY KEY)"))
    with pytest.raises(RuntimeError, match="does not match"):
        upgrade_database(engine)
    assert "api_keys" not in sa.inspect(engine).get_table_names()
