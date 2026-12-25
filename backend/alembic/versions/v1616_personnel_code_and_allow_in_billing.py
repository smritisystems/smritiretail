"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 7.0.0
Created      : 2026-12-25
Modified     : 2026-12-25
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Tenant Database Migration — Personnel Short Code & Allow-In-Billing Flag

Revision ID: v1616_personnel_code_and_allow_in_billing
Revises: v1615_seed_starter_sales_promotions
# @migration_target('tenant')
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import context, op
from alembic.migration_contract import validate_migration_execution

revision: str = "v1616_personnel_code_and_allow_in_billing"
down_revision: str | Sequence[str] | None = "v1615_seed_starter_sales_promotions"
branch_labels: str | Sequence[str] | None = None
depends_on = None


def _add_column_if_missing(table_name: str, column: sa.Column) -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if table_name not in set(inspector.get_table_names()):
        return
    cols = {col["name"] for col in inspector.get_columns(table_name)}
    if column.name not in cols:
        op.add_column(table_name, column)


def upgrade() -> None:
    if not context.is_offline_mode():
        database = op.get_bind().execute(sa.text("SELECT current_database()")).scalar_one()
        validate_migration_execution("tenant", database)

    _add_column_if_missing("commission_participants", sa.Column("code", sa.String(length=16), nullable=True))
    _add_column_if_missing(
        "commission_participants",
        sa.Column("allow_in_billing", sa.Boolean(), nullable=False, server_default=sa.text("true")),
    )
    _add_column_if_missing(
        "staff_profiles",
        sa.Column("allow_in_billing", sa.Boolean(), nullable=False, server_default=sa.text("true")),
    )
    _add_column_if_missing("users", sa.Column("account_expires_at", sa.DateTime(timezone=True), nullable=True))

    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if "commission_participants" in set(inspector.get_table_names()):
        indexes = {idx["name"] for idx in inspector.get_indexes("commission_participants")}
        if "ix_commission_participants_code" not in indexes:
            op.create_index("ix_commission_participants_code", "commission_participants", ["code"], unique=False)


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    tables = set(inspector.get_table_names())
    if "users" in tables:
        cols = {col["name"] for col in inspector.get_columns("users")}
        if "account_expires_at" in cols:
            op.drop_column("users", "account_expires_at")
    if "staff_profiles" in tables:
        cols = {col["name"] for col in inspector.get_columns("staff_profiles")}
        if "allow_in_billing" in cols:
            op.drop_column("staff_profiles", "allow_in_billing")
    if "commission_participants" in tables:
        indexes = {idx["name"] for idx in inspector.get_indexes("commission_participants")}
        if "ix_commission_participants_code" in indexes:
            op.drop_index("ix_commission_participants_code", table_name="commission_participants")
        cols = {col["name"] for col in inspector.get_columns("commission_participants")}
        if "allow_in_billing" in cols:
            op.drop_column("commission_participants", "allow_in_billing")
        if "code" in cols:
            op.drop_column("commission_participants", "code")
