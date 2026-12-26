"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah <AITDL-Architect>
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 1.0.0
Created      : 2026-12-26
Modified     : 2026-12-26
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Alembic Tenant Migration — Card Acquirer Clearing Batches & Credit Settlement

Revision ID: v1628_cc_clearing_and_credit_sale_settlements
Revises: v1627_blind_returns_and_credit_notes
# @migration_target('tenant')
Create Date: 2026-12-26
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy import text

from alembic import context, op
from alembic.migration_contract import validate_migration_execution

revision: str = "v1628_cc_clearing_and_credit_sale_settlements"
down_revision: str | Sequence[str] | None = "v1627_blind_returns_and_credit_notes"
branch_labels: str | Sequence[str] | None = None
depends_on = None


def upgrade() -> None:
    if not context.is_offline_mode():
        database = op.get_bind().execute(text("SELECT current_database()")).scalar_one()
        validate_migration_execution("tenant", database)

    op.create_table(
        "card_clearing_batches",
        sa.Column("id", sa.String(50), primary_key=True),
        sa.Column(
            "uuid",
            sa.String(36),
            nullable=False,
            unique=True,
            server_default=text("gen_random_uuid()::text"),
        ),
        sa.Column(
            "company_id",
            sa.String(50),
            sa.ForeignKey("companies.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column(
            "branch_id",
            sa.String(50),
            sa.ForeignKey("branches.id", ondelete="RESTRICT"),
            nullable=True,
        ),
        sa.Column("batch_no", sa.String(80), nullable=False),
        sa.Column("acquirer_name", sa.String(120), nullable=False),
        sa.Column(
            "payment_mode_id",
            sa.String(50),
            sa.ForeignKey("payment_modes.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "submission_date",
            sa.Date(),
            nullable=False,
            server_default=text("CURRENT_DATE"),
        ),
        sa.Column(
            "submitted_by",
            sa.String(50),
            sa.ForeignKey("users.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column("total_gross_amount", sa.Numeric(15, 2), nullable=False),
        sa.Column(
            "expected_mdr_amount",
            sa.Numeric(15, 2),
            nullable=False,
            server_default="0.00",
        ),
        sa.Column("expected_net_amount", sa.Numeric(15, 2), nullable=False),
        sa.Column("realised_amount", sa.Numeric(15, 2), nullable=True),
        sa.Column(
            "mdr_variance_amount",
            sa.Numeric(15, 2),
            nullable=False,
            server_default="0.00",
        ),
        sa.Column("bank_reference_no", sa.String(100), nullable=True),
        sa.Column("realisation_date", sa.Date(), nullable=True),
        sa.Column(
            "realised_by",
            sa.String(50),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("status", sa.String(30), nullable=False, server_default="SUBMITTED"),
        sa.Column("remarks", sa.Text(), nullable=True),
        sa.Column("created_by", sa.String(100), nullable=True),
        sa.Column("updated_by", sa.String(100), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=text("now()"),
        ),
        sa.Column(
            "modified_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=text("now()"),
        ),
        sa.Column(
            "is_active",
            sa.Boolean(),
            nullable=False,
            server_default=text("true"),
        ),
        sa.Column(
            "is_deleted",
            sa.Boolean(),
            nullable=False,
            server_default=text("false"),
        ),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("deleted_by", sa.String(100), nullable=True),
        sa.Column("version", sa.Integer(), nullable=False, server_default="1"),
        sa.UniqueConstraint("company_id", "batch_no", name="uq_cc_batches_comp_no"),
        sa.CheckConstraint(
            "total_gross_amount > 0 AND expected_mdr_amount >= 0 AND expected_net_amount >= 0",
            name="ck_cc_batches_non_neg_amounts",
        ),
        sa.CheckConstraint(
            "status IN ('SUBMITTED', 'REALISED', 'DISPUTED', 'CANCELLED')",
            name="ck_cc_batches_status",
        ),
    )
    op.create_index("idx_cc_batches_comp_status", "card_clearing_batches", ["company_id", "status"])
    op.create_index("idx_cc_batches_comp_date", "card_clearing_batches", ["company_id", "submission_date"])

    op.create_table(
        "card_clearing_batch_items",
        sa.Column("id", sa.String(50), primary_key=True),
        sa.Column(
            "uuid",
            sa.String(36),
            nullable=False,
            unique=True,
            server_default=text("gen_random_uuid()::text"),
        ),
        sa.Column(
            "company_id",
            sa.String(50),
            sa.ForeignKey("companies.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column(
            "branch_id",
            sa.String(50),
            sa.ForeignKey("branches.id", ondelete="RESTRICT"),
            nullable=True,
        ),
        sa.Column(
            "batch_id",
            sa.String(50),
            sa.ForeignKey("card_clearing_batches.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "payment_tx_id",
            sa.String(50),
            sa.ForeignKey("payment_transactions.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column(
            "invoice_id",
            sa.String(50),
            sa.ForeignKey("sales_invoices.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("gross_amount", sa.Numeric(15, 2), nullable=False),
        sa.Column("mdr_pct", sa.Numeric(6, 4), nullable=False, server_default="0.0000"),
        sa.Column("mdr_amount", sa.Numeric(15, 2), nullable=False, server_default="0.00"),
        sa.Column("net_expected", sa.Numeric(15, 2), nullable=False),
        sa.Column("realised_amount", sa.Numeric(15, 2), nullable=True),
        sa.Column("line_status", sa.String(25), nullable=False, server_default="SUBMITTED"),
        sa.Column("remarks", sa.Text(), nullable=True),
        sa.Column("created_by", sa.String(100), nullable=True),
        sa.Column("updated_by", sa.String(100), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=text("now()"),
        ),
        sa.Column(
            "modified_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=text("now()"),
        ),
        sa.Column(
            "is_active",
            sa.Boolean(),
            nullable=False,
            server_default=text("true"),
        ),
        sa.Column(
            "is_deleted",
            sa.Boolean(),
            nullable=False,
            server_default=text("false"),
        ),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("deleted_by", sa.String(100), nullable=True),
        sa.Column("version", sa.Integer(), nullable=False, server_default="1"),
        sa.UniqueConstraint("batch_id", "payment_tx_id", name="uq_cc_batch_items_tx"),
        sa.CheckConstraint(
            "line_status IN ('SUBMITTED', 'REALISED', 'SHORT_PAID', 'HOLD')",
            name="ck_cc_batch_items_status",
        ),
    )
    op.create_index("idx_cc_batch_items_batch", "card_clearing_batch_items", ["batch_id"])
    op.create_index("idx_cc_batch_items_tx", "card_clearing_batch_items", ["payment_tx_id"])


def downgrade() -> None:
    if not context.is_offline_mode():
        database = op.get_bind().execute(text("SELECT current_database()")).scalar_one()
        validate_migration_execution("tenant", database)

    op.drop_index("idx_cc_batch_items_tx", table_name="card_clearing_batch_items")
    op.drop_index("idx_cc_batch_items_batch", table_name="card_clearing_batch_items")
    op.drop_table("card_clearing_batch_items")

    op.drop_index("idx_cc_batches_comp_date", table_name="card_clearing_batches")
    op.drop_index("idx_cc_batches_comp_status", table_name="card_clearing_batches")
    op.drop_table("card_clearing_batches")
