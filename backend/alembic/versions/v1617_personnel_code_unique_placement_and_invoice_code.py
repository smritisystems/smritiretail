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
Classification: Tenant Database Migration — Personnel Code Unique, Deactivation Audit, Placement Participant & Invoice Salesperson Code

Revision ID: v1617_personnel_code_unique_placement_and_invoice_code
Revises: v1616_personnel_code_and_allow_in_billing
# @migration_target('tenant')
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import context, op
from alembic.migration_contract import validate_migration_execution

revision: str = "v1617_personnel_code_unique_placement_and_invoice_code"
down_revision: str | Sequence[str] | None = "v1616_personnel_code_and_allow_in_billing"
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

    _add_column_if_missing("commission_participants", sa.Column("deactivation_reason", sa.String(length=255), nullable=True))
    _add_column_if_missing("commission_participants", sa.Column("deactivated_at", sa.DateTime(timezone=True), nullable=True))

    _add_column_if_missing("sales_invoices", sa.Column("salesperson_code", sa.String(length=32), nullable=True))
    _add_column_if_missing("sales_invoice_items", sa.Column("salesperson_code", sa.String(length=32), nullable=True))

    _add_column_if_missing(
        "users",
        sa.Column("failed_login_attempts", sa.Integer(), nullable=False, server_default=sa.text("0")),
    )
    _add_column_if_missing("users", sa.Column("locked_until", sa.DateTime(timezone=True), nullable=True))
    _add_column_if_missing("users", sa.Column("password_updated_at", sa.DateTime(timezone=True), nullable=True))

    bind = op.get_bind()
    inspector = sa.inspect(bind)
    tables = set(inspector.get_table_names())

    if "commission_participants" in tables:
        bind.execute(
            sa.text(
                "CREATE UNIQUE INDEX IF NOT EXISTS uq_commission_participants_company_code "
                "ON commission_participants (company_id, upper(code)) "
                "WHERE is_deleted = false AND code IS NOT NULL"
            )
        )

    if "staff_placement_assignments" in tables:
        cols = {col["name"]: col for col in inspector.get_columns("staff_placement_assignments")}
        if "staff_user_id" in cols and not cols["staff_user_id"].get("nullable", True):
            op.alter_column(
                "staff_placement_assignments",
                "staff_user_id",
                existing_type=sa.String(length=50),
                nullable=True,
            )
        if "participant_id" not in cols:
            op.add_column(
                "staff_placement_assignments",
                sa.Column("participant_id", sa.String(length=50), nullable=True),
            )
            op.create_foreign_key(
                "fk_staff_placement_assignments_participant_id",
                "staff_placement_assignments",
                "commission_participants",
                ["participant_id"],
                ["id"],
                ondelete="RESTRICT",
            )
            op.create_index(
                "ix_staff_placement_assignments_participant_id",
                "staff_placement_assignments",
                ["participant_id"],
                unique=False,
            )
        bind.execute(
            sa.text(
                "CREATE UNIQUE INDEX IF NOT EXISTS uq_staff_placement_active_branch_participant "
                "ON staff_placement_assignments (company_id, participant_id, internal_branch_id) "
                "WHERE is_deleted = false AND status = 'ACTIVE' AND internal_branch_id IS NOT NULL AND participant_id IS NOT NULL"
            )
        )
        bind.execute(
            sa.text(
                "CREATE UNIQUE INDEX IF NOT EXISTS uq_staff_placement_active_cdl_participant "
                "ON staff_placement_assignments (company_id, participant_id, host_delivery_location_id) "
                "WHERE is_deleted = false AND status = 'ACTIVE' AND host_delivery_location_id IS NOT NULL AND participant_id IS NOT NULL"
            )
        )


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    tables = set(inspector.get_table_names())

    if "staff_placement_assignments" in tables:
        bind.execute(sa.text("DROP INDEX IF EXISTS uq_staff_placement_active_cdl_participant"))
        bind.execute(sa.text("DROP INDEX IF EXISTS uq_staff_placement_active_branch_participant"))
        cols = {col["name"] for col in inspector.get_columns("staff_placement_assignments")}
        if "participant_id" in cols:
            fks = {fk["name"] for fk in inspector.get_foreign_keys("staff_placement_assignments")}
            if "fk_staff_placement_assignments_participant_id" in fks:
                op.drop_constraint(
                    "fk_staff_placement_assignments_participant_id",
                    "staff_placement_assignments",
                    type_="foreignkey",
                )
            indexes = {idx["name"] for idx in inspector.get_indexes("staff_placement_assignments")}
            if "ix_staff_placement_assignments_participant_id" in indexes:
                op.drop_index("ix_staff_placement_assignments_participant_id", table_name="staff_placement_assignments")
            op.drop_column("staff_placement_assignments", "participant_id")

    if "commission_participants" in tables:
        bind.execute(sa.text("DROP INDEX IF EXISTS uq_commission_participants_company_code"))
        cols = {col["name"] for col in inspector.get_columns("commission_participants")}
        for col_name in ("deactivated_at", "deactivation_reason"):
            if col_name in cols:
                op.drop_column("commission_participants", col_name)

    for tbl in ("sales_invoice_items", "sales_invoices"):
        if tbl in tables:
            cols = {col["name"] for col in inspector.get_columns(tbl)}
            if "salesperson_code" in cols:
                op.drop_column(tbl, "salesperson_code")

    if "users" in tables:
        cols = {col["name"] for col in inspector.get_columns("users")}
        for col_name in ("password_updated_at", "locked_until", "failed_login_attempts"):
            if col_name in cols:
                op.drop_column("users", col_name)
