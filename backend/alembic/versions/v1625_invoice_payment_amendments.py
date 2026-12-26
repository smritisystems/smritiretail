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
Classification: Tenant Database Migration — Supervised Post-Bill Invoice Payment Amendments

Revision ID: v1625_invoice_payment_amendments
Revises: v1624_till_accountability_controls
# @migration_target('tenant')
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy import text

from alembic import context, op
from alembic.migration_contract import validate_migration_execution

revision: str = "v1625_invoice_payment_amendments"
down_revision: str | Sequence[str] | None = "v1624_till_accountability_controls"
branch_labels: str | Sequence[str] | None = None
depends_on = None


def upgrade() -> None:
    if not context.is_offline_mode():
        database = op.get_bind().execute(text("SELECT current_database()")).scalar_one()
        validate_migration_execution("tenant", database)

    op.create_table(
        "invoice_payment_amendments",
        sa.Column("id", sa.String(50), primary_key=True),
        sa.Column("company_id", sa.String(50), sa.ForeignKey("companies.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("branch_id", sa.String(50), sa.ForeignKey("branches.id", ondelete="RESTRICT"), nullable=True),
        sa.Column("invoice_id", sa.String(50), sa.ForeignKey("sales_invoices.id", ondelete="RESTRICT"), nullable=False),
        sa.Column(
            "original_payment_tx_id",
            sa.String(50),
            sa.ForeignKey("payment_transactions.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column(
            "reversal_payment_tx_id",
            sa.String(50),
            sa.ForeignKey("payment_transactions.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column(
            "new_payment_tx_id",
            sa.String(50),
            sa.ForeignKey("payment_transactions.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column(
            "old_payment_mode_id",
            sa.String(50),
            sa.ForeignKey("payment_modes.id", ondelete="RESTRICT"),
            nullable=True,
        ),
        sa.Column(
            "new_payment_mode_id",
            sa.String(50),
            sa.ForeignKey("payment_modes.id", ondelete="RESTRICT"),
            nullable=True,
        ),
        sa.Column("old_payment_mode", sa.String(40), nullable=False),
        sa.Column("new_payment_mode", sa.String(40), nullable=False),
        sa.Column("amount", sa.Numeric(15, 2), nullable=False),
        sa.Column("reason", sa.Text(), nullable=False),
        sa.Column("amended_by", sa.String(50), sa.ForeignKey("users.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("supervisor_auth_id", sa.String(50), sa.ForeignKey("users.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=text("now()")),
        sa.CheckConstraint("amount > 0", name="ck_inv_pmt_amend_positive_amount"),
        sa.CheckConstraint("length(trim(reason)) > 0", name="ck_inv_pmt_amend_nonempty_reason"),
    )
    op.create_index(
        "idx_inv_pmt_amend_comp_inv",
        "invoice_payment_amendments",
        ["company_id", "invoice_id"],
    )
    op.create_index(
        "idx_inv_pmt_amend_comp_dt",
        "invoice_payment_amendments",
        ["company_id", "created_at"],
    )


def downgrade() -> None:
    if not context.is_offline_mode():
        database = op.get_bind().execute(text("SELECT current_database()")).scalar_one()
        validate_migration_execution("tenant", database)

    op.drop_index("idx_inv_pmt_amend_comp_dt", table_name="invoice_payment_amendments")
    op.drop_index("idx_inv_pmt_amend_comp_inv", table_name="invoice_payment_amendments")
    op.drop_table("invoice_payment_amendments")
