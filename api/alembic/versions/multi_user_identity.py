"""Add verified identities and agent API key metadata.

Revision ID: multi_user_identity
Revises: afd00efbd06b
"""

import sqlalchemy as sa
from alembic import op

revision = "multi_user_identity"
down_revision = "afd00efbd06b"
branch_labels = None
depends_on = None


def upgrade():
    with op.batch_alter_table("users") as batch:
        batch.add_column(sa.Column("auth_issuer", sa.String(255), nullable=True))
        batch.add_column(sa.Column("auth_subject", sa.String(255), nullable=True))
        batch.create_unique_constraint("uq_users_auth_identity", ["auth_issuer", "auth_subject"])
        batch.create_check_constraint(
            "ck_users_auth_identity_pair",
            "(auth_issuer IS NULL AND auth_subject IS NULL) OR "
            "(auth_issuer IS NOT NULL AND auth_subject IS NOT NULL)",
        )

    op.create_table(
        "api_keys",
        sa.Column("id", sa.UUID(), primary_key=True),
        sa.Column("app_id", sa.UUID(), sa.ForeignKey("apps.id", ondelete="CASCADE"), nullable=False),
        sa.Column("name", sa.String(128), nullable=False),
        sa.Column("secret_digest", sa.String(64), nullable=False, unique=True),
        sa.Column("can_read", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("can_write", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("can_delete", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("can_delete_all", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_used_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint("length(secret_digest) = 64", name="ck_api_keys_digest_length"),
    )
    op.create_index("ix_api_keys_app_id", "api_keys", ["app_id"])


def downgrade():
    op.drop_index("ix_api_keys_app_id", table_name="api_keys")
    op.drop_table("api_keys")
    with op.batch_alter_table("users") as batch:
        batch.drop_constraint("ck_users_auth_identity_pair", type_="check")
        batch.drop_constraint("uq_users_auth_identity", type_="unique")
        batch.drop_column("auth_subject")
        batch.drop_column("auth_issuer")
