"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah <AITDL-Architect>
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 7.6.0
Created      : 2026-12-26
Modified     : 2026-12-26
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Tenant Database Migration — Strict Till Accountability Controls

Revision ID: v1624_till_accountability_controls
Revises: v1623_report_performance_indexes
# @migration_target('tenant')
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy import text
from sqlalchemy.dialects.postgresql import JSONB

from alembic import context, op
from alembic.migration_contract import validate_migration_execution

revision: str = "v1624_till_accountability_controls"
down_revision: str | Sequence[str] | None = "v1623_report_performance_indexes"
branch_labels: str | Sequence[str] | None = None
depends_on = None


def upgrade() -> None:
    if not context.is_offline_mode():
        database = op.get_bind().execute(text("SELECT current_database()")).scalar_one()
        validate_migration_execution("tenant", database)

    # 1. Extend cash_registers with ceiling, warning threshold, and center-cash safe designation
    op.add_column(
        "cash_registers",
        sa.Column("max_cash_limit", sa.Numeric(15, 2), nullable=True),
    )
    op.add_column(
        "cash_registers",
        sa.Column("alert_threshold_pct", sa.Integer(), nullable=False, server_default=text("85")),
    )
    op.add_column(
        "cash_registers",
        sa.Column("is_center_cash", sa.Boolean(), nullable=False, server_default=text("false")),
    )
    op.create_check_constraint(
        "ck_cash_registers_max_cash_limit_nonneg",
        "cash_registers",
        "max_cash_limit IS NULL OR max_cash_limit >= 0",
    )
    op.create_check_constraint(
        "ck_cash_registers_alert_threshold_pct",
        "cash_registers",
        "alert_threshold_pct >= 1 AND alert_threshold_pct <= 100",
    )

    # 2. Extend shift_cash_transactions with inter-till routing & denomination audit
    op.add_column(
        "shift_cash_transactions",
        sa.Column("from_register_id", sa.String(50), nullable=True),
    )
    op.add_column(
        "shift_cash_transactions",
        sa.Column("to_register_id", sa.String(50), nullable=True),
    )
    op.add_column(
        "shift_cash_transactions",
        sa.Column("denomination_breakdown_json", JSONB(), nullable=True),
    )
    op.add_column(
        "shift_cash_transactions",
        sa.Column("event_subtype", sa.String(50), nullable=True),
    )
    op.create_foreign_key(
        "fk_sct_from_register",
        "shift_cash_transactions",
        "cash_registers",
        ["from_register_id"],
        ["id"],
        ondelete="RESTRICT",
    )
    op.create_foreign_key(
        "fk_sct_to_register",
        "shift_cash_transactions",
        "cash_registers",
        ["to_register_id"],
        ["id"],
        ondelete="RESTRICT",
    )
    op.create_check_constraint(
        "ck_sct_event_subtype",
        "shift_cash_transactions",
        "event_subtype IS NULL OR event_subtype IN "
        "('OPENING_FLOAT', 'CASH_LIFT_TO_SAFE', 'TILL_TRANSFER', 'NO_SALE_DRAWER_OPEN', 'TILL_EXPENSE')",
    )

    # 3. Create immutable audit table till_drawer_events
    op.create_table(
        "till_drawer_events",
        sa.Column("id", sa.String(50), primary_key=True),
        sa.Column("company_id", sa.String(50), sa.ForeignKey("companies.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("branch_id", sa.String(50), sa.ForeignKey("branches.id", ondelete="RESTRICT"), nullable=True),
        sa.Column("register_id", sa.String(50), sa.ForeignKey("cash_registers.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("shift_id", sa.String(50), sa.ForeignKey("shifts.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("user_id", sa.String(50), sa.ForeignKey("users.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("reason_code", sa.String(50), nullable=False),
        sa.Column("reason_text", sa.Text(), nullable=False),
        sa.Column("hardware_command_sent", sa.Boolean(), nullable=False, server_default=text("false")),
        sa.Column("supervisor_auth_id", sa.String(50), sa.ForeignKey("users.id", ondelete="RESTRICT"), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=text("now()")),
        sa.CheckConstraint(
            "length(trim(reason_code)) > 0 AND length(trim(reason_text)) > 0",
            name="ck_till_drawer_events_nonempty_reason",
        ),
    )
    op.create_index(
        "idx_till_drawer_events_comp_shift",
        "till_drawer_events",
        ["company_id", "shift_id"],
    )
    op.create_index(
        "idx_till_drawer_events_comp_reg_dt",
        "till_drawer_events",
        ["company_id", "register_id", "created_at"],
    )


def downgrade() -> None:
    if not context.is_offline_mode():
        database = op.get_bind().execute(text("SELECT current_database()")).scalar_one()
        validate_migration_execution("tenant", database)

    op.drop_index("idx_till_drawer_events_comp_reg_dt", table_name="till_drawer_events")
    op.drop_index("idx_till_drawer_events_comp_shift", table_name="till_drawer_events")
    op.drop_table("till_drawer_events")

    op.drop_constraint("ck_sct_event_subtype", "shift_cash_transactions", type_="check")
    op.drop_constraint("fk_sct_to_register", "shift_cash_transactions", type_="foreignkey")
    op.drop_constraint("fk_sct_from_register", "shift_cash_transactions", type_="foreignkey")
    op.drop_column("shift_cash_transactions", "event_subtype")
    op.drop_column("shift_cash_transactions", "denomination_breakdown_json")
    op.drop_column("shift_cash_transactions", "to_register_id")
    op.drop_column("shift_cash_transactions", "from_register_id")

    op.drop_constraint("ck_cash_registers_alert_threshold_pct", "cash_registers", type_="check")
    op.drop_constraint("ck_cash_registers_max_cash_limit_nonneg", "cash_registers", type_="check")
    op.drop_column("cash_registers", "is_center_cash")
    op.drop_column("cash_registers", "alert_threshold_pct")
    op.drop_column("cash_registers", "max_cash_limit")
