"""Upgrade the application schema before serving requests."""

from pathlib import Path

from alembic import command
from alembic.config import Config
from alembic.migration import MigrationContext
from sqlalchemy import inspect, text

from app.database import Base


LEGACY_REVISION = "afd00efbd06b"


def _validate_legacy_schema(inspector):
    """Only stamp an unversioned database matching the pre-identity schema."""
    expected = {
        name: table for name, table in Base.metadata.tables.items() if name != "api_keys"
    }
    existing = set(inspector.get_table_names())
    if not set(expected).issubset(existing) or "api_keys" in existing:
        raise RuntimeError("Unversioned database does not match the RecallDesk legacy schema")

    for name, table in expected.items():
        columns = set(table.columns.keys())
        if name == "users":
            columns -= {"auth_issuer", "auth_subject"}
        actual_columns = {column["name"] for column in inspector.get_columns(name)}
        if actual_columns != columns:
            raise RuntimeError(f"Unversioned database has unexpected columns in {name}")
        actual_pk = set(inspector.get_pk_constraint(name)["constrained_columns"])
        expected_pk = {column.name for column in table.primary_key.columns}
        if actual_pk != expected_pk:
            raise RuntimeError(f"Unversioned database has an unexpected primary key in {name}")

    for table, required in (("users", {"user_id"}), ("apps", {"owner_id", "name"})):
        unique_columns = [
            set(constraint["column_names"]) for constraint in inspector.get_unique_constraints(table)
        ]
        unique_columns.extend(
            set(index["column_names"]) for index in inspector.get_indexes(table) if index["unique"]
        )
        if required not in unique_columns:
            raise RuntimeError(f"Unversioned database is missing an ownership constraint in {table}")


def upgrade_database(engine):
    api_dir = Path(__file__).resolve().parents[1]
    config = Config(str(api_dir / "alembic.ini"))
    config.set_main_option("script_location", str(api_dir / "alembic"))

    with engine.begin() as connection:
        if connection.dialect.name == "postgresql":
            connection.execute(text("SELECT pg_advisory_xact_lock(hashtext('recalldesk:schema-migrations'))"))
        config.attributes["connection"] = connection
        inspector = inspect(connection)
        if not MigrationContext.configure(connection).get_current_heads():
            if set(inspector.get_table_names()) & set(Base.metadata.tables):
                _validate_legacy_schema(inspector)
                command.stamp(config, LEGACY_REVISION)
        command.upgrade(config, "head")
