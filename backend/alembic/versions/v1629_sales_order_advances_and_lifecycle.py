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
Classification: Alembic Tenant Migration — Sales Order Advance Receipts & Lifecycle Fields

Revision ID: v1629_sales_order_advances_and_lifecycle
Revises: v1628_cc_clearing_and_credit_sale_settlements
# @migration_target('tenant')
Create Date: 2026-12-26
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy import text
from sqlalchemy.dialects import postgresql

from alembic import context, op
from alembic.migration_contract import validate_migration_execution

revision: str = "v1629_sales_order_advances_and_lifecycle"
down_revision: str | Sequence[str] | None = "v1628_cc_clearing_and_credit_sale_settlements"
branch_labels: str | Sequence[str] | None = None
depends_on = None


def upgrade() -> None:
    if not context.is_offline_mode():
        database = op.get_bind().execute(text("SELECT current_database()")).scalar_one()
        validate_migration_execution("tenant", database)

    # 1. Extend sales_orders with retail booking & advance totals
    op.add_column("sales_orders", sa.Column("trial_date", sa.Date(), nullable=True))
    op.add_column(
        "sales_orders",
        sa.Column("advance_paid_total", sa.Numeric(15, 2), nullable=False, server_default="0.00"),
    )
    op.add_column(
        "sales_orders",
        sa.Column("advance_adjusted_total", sa.Numeric(15, 2), nullable=False, server_default="0.00"),
    )
    op.add_column("sales_orders", sa.Column("salesperson_id", sa.String(50), nullable=True))
    op.add_column("sales_orders", sa.Column("remarks", sa.Text(), nullable=True))
    op.add_column("sales_orders", sa.Column("delivery_terms", sa.String(100), nullable=True))
    op.add_column("sales_orders", sa.Column("payment_terms", sa.String(100), nullable=True))

    # 2. Extend sales_order_items with measurements, item remarks, and optional PO link
    op.add_column(
        "sales_order_items",
        sa.Column("measurements_json", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
    )
    op.add_column("sales_order_items", sa.Column("item_remarks", sa.String(500), nullable=True))
    op.add_column(
        "sales_order_items",
        sa.Column(
            "linked_purchase_order_id",
            sa.String(50),
            sa.ForeignKey("purchase_orders.id", ondelete="SET NULL"),
            nullable=True,
        ),
    )

    # 3. Create sales_order_advance_receipts table
    op.create_table(
        "sales_order_advance_receipts",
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
            "order_id",
            sa.String(50),
            sa.ForeignKey("sales_orders.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column(
            "customer_id",
            sa.String(50),
            sa.ForeignKey("customers.id", ondelete="RESTRICT"),
            nullable=True,
        ),
        sa.Column(
            "shift_id",
            sa.String(50),
            sa.ForeignKey("shifts.id", ondelete="RESTRICT"),
            nullable=True,
        ),
        sa.Column(
            "payment_mode_id",
            sa.String(50),
            sa.ForeignKey("payment_modes.id", ondelete="RESTRICT"),
            nullable=True,
        ),
        sa.Column("receipt_no", sa.String(60), nullable=False),
        sa.Column("reason_code", sa.String(50), nullable=False, server_default="ADV-RCPT"),
        sa.Column("tender_type", sa.String(30), nullable=False),
        sa.Column("amount", sa.Numeric(15, 2), nullable=False),
        sa.Column("adjusted_amount", sa.Numeric(15, 2), nullable=False, server_default="0.00"),
        sa.Column("refunded_amount", sa.Numeric(15, 2), nullable=False, server_default="0.00"),
        sa.Column("reference_no", sa.String(120), nullable=True),
        sa.Column("remarks", sa.Text(), nullable=True),
        sa.Column("status", sa.String(30), nullable=False, server_default="ACTIVE"),
        sa.Column("received_by", sa.String(50), nullable=True),
        sa.Column("received_at", sa.DateTime(timezone=True), nullable=False, server_default=text("now()")),
        sa.Column(
            "adjusted_invoice_id",
            sa.String(50),
            sa.ForeignKey("sales_invoices.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=text("now()")),
        sa.Column("modified_at", sa.DateTime(timezone=True), nullable=False, server_default=text("now()")),
        sa.Column("created_by", sa.String(100), nullable=True),
        sa.Column("updated_by", sa.String(100), nullable=True),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=text("true")),
        sa.Column("is_deleted", sa.Boolean(), nullable=False, server_default=text("false")),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("deleted_by", sa.String(100), nullable=True),
        sa.Column("version", sa.Integer(), nullable=False, server_default="1"),
        sa.UniqueConstraint("company_id", "receipt_no", name="uq_so_adv_company_receipt_no"),
        sa.CheckConstraint("amount > 0", name="ck_so_adv_positive_amount"),
        sa.CheckConstraint("adjusted_amount >= 0 AND adjusted_amount <= amount", name="ck_so_adv_adjusted_bounds"),
        sa.CheckConstraint("refunded_amount >= 0 AND refunded_amount <= amount", name="ck_so_adv_refunded_bounds"),
        sa.CheckConstraint("adjusted_amount + refunded_amount <= amount", name="ck_so_adv_total_settlement_bounds"),
        sa.CheckConstraint(
            "status IN ('ACTIVE', 'PARTIAL', 'ADJUSTED', 'REFUNDED', 'CANCELLED')",
            name="ck_so_adv_status",
        ),
    )
    op.create_index("idx_so_adv_company_order", "sales_order_advance_receipts", ["company_id", "order_id"])
    op.create_index("idx_so_adv_company_status", "sales_order_advance_receipts", ["company_id", "status"])

    # 4. Seed Sales Order policy parameters
    op.execute(
        sa.text(
            """
            INSERT INTO system_parameters (
                id, uuid, company_id, branch_id, terminal_id, param_code, canonical_code,
                category, category_name, description, data_type, mutability,
                profile_type, val_boolean, scope_level, is_locked, display_order,
                default_value, version, is_active, is_deleted, created_at, modified_at
            )
            VALUES
            (
                'SP-GLOBAL-PolicySoAllowRateEdit-COMMON',
                gen_random_uuid()::text,
                NULL, NULL, 'COMMON',
                'PolicySoAllowRateEdit',
                'SMRITI.SALES.SO.ALLOW_RATE_EDIT_ON_CONVERSION',
                '11. Billing',
                'Billing',
                'Allow authorized cashiers to edit unit prices when converting a Sales Order into an invoice.',
                'Boolean',
                'Variable',
                'COMMON',
                FALSE,
                'GLOBAL',
                FALSE,
                910,
                'false',
                1,
                TRUE,
                FALSE,
                NOW(),
                NOW()
            ),
            (
                'SP-GLOBAL-PolicySoAllowExtraScanOnRecall-COMMON',
                gen_random_uuid()::text,
                NULL, NULL, 'COMMON',
                'PolicySoAllowExtraScanOnRecall',
                'SMRITI.SALES.SO.ALLOW_EXTRA_ITEMS_WITH_RECALL',
                '11. Billing',
                'Billing',
                'Allow scanning additional walk-in items alongside recalled Sales Order lines on the counter bill.',
                'Boolean',
                'Variable',
                'COMMON',
                TRUE,
                'GLOBAL',
                FALSE,
                911,
                'true',
                1,
                TRUE,
                FALSE,
                NOW(),
                NOW()
            )
            ON CONFLICT (id) DO UPDATE SET
                canonical_code = EXCLUDED.canonical_code,
                description = EXCLUDED.description,
                default_value = EXCLUDED.default_value,
                val_boolean = COALESCE(system_parameters.val_boolean, EXCLUDED.val_boolean),
                modified_at = NOW();
            """
        )
    )


def downgrade() -> None:
    if not context.is_offline_mode():
        database = op.get_bind().execute(text("SELECT current_database()")).scalar_one()
        validate_migration_execution("tenant", database)

    op.execute(
        sa.text(
            "DELETE FROM system_parameters WHERE id IN ("
            "'SP-GLOBAL-PolicySoAllowRateEdit-COMMON', "
            "'SP-GLOBAL-PolicySoAllowExtraScanOnRecall-COMMON'"
            ")"
        )
    )
    op.drop_index("idx_so_adv_company_status", table_name="sales_order_advance_receipts")
    op.drop_index("idx_so_adv_company_order", table_name="sales_order_advance_receipts")
    op.drop_table("sales_order_advance_receipts")

    op.drop_column("sales_order_items", "linked_purchase_order_id")
    op.drop_column("sales_order_items", "item_remarks")
    op.drop_column("sales_order_items", "measurements_json")

    op.drop_column("sales_orders", "payment_terms")
    op.drop_column("sales_orders", "delivery_terms")
    op.drop_column("sales_orders", "remarks")
    op.drop_column("sales_orders", "salesperson_id")
    op.drop_column("sales_orders", "advance_adjusted_total")
    op.drop_column("sales_orders", "advance_paid_total")
    op.drop_column("sales_orders", "trial_date")
