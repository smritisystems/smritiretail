"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 7.1.0
Created      : 2026-12-25
Modified     : 2026-12-25
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Control Plane Migration — User Lockout Counters & Password Timestamp

Revision ID: v1603_user_lockout_and_pwd_timestamp
Revises: v1602_user_account_expiry
# @migration_target('control')
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import context, op
from alembic.migration_contract import validate_migration_execution

revision: str = "v1603_user_lockout_and_pwd_timestamp"
down_revision: str | Sequence[str] | None = "v1602_user_account_expiry"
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
        validate_migration_execution("control", database)

    _add_column_if_missing(
        "users",
        sa.Column("failed_login_attempts", sa.Integer(), nullable=False, server_default=sa.text("0")),
    )
    _add_column_if_missing("users", sa.Column("locked_until", sa.DateTime(timezone=True), nullable=True))
    _add_column_if_missing("users", sa.Column("password_updated_at", sa.DateTime(timezone=True), nullable=True))

    _add_column_if_missing("commission_participants", sa.Column("deactivation_reason", sa.String(length=255), nullable=True))
    _add_column_if_missing("commission_participants", sa.Column("deactivated_at", sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    tables = set(inspector.get_table_names())
    if "commission_participants" in tables:
        cols = {col["name"] for col in inspector.get_columns("commission_participants")}
        for col_name in ("deactivated_at", "deactivation_reason"):
            if col_name in cols:
                op.drop_column("commission_participants", col_name)
    if "users" in tables:
        cols = {col["name"] for col in inspector.get_columns("users")}
        for col_name in ("password_updated_at", "locked_until", "failed_login_attempts"):
            if col_name in cols:
                op.drop_column("users", col_name)
