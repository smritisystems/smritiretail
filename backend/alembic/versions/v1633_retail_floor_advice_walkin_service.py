"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah <AITDL-Architect>
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 1.0.0
Created      : 2026-12-27
Modified     : 2026-12-27
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Alembic Tenant Migration — Sales Advice Slips, Walk-in Register & Service Orders

Revision ID: v1633_retail_floor_advice_walkin_service
Revises: v1631_rebrand_legacy_shoper_to_smrt
# @migration_target('tenant')
Create Date: 2026-12-27
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy import text
from sqlalchemy.dialects import postgresql

from alembic import context, op
from alembic.migration_contract import validate_migration_execution

revision: str = "v1633_retail_floor_advice_walkin_service"
down_revision: str | Sequence[str] | None = "v1631_rebrand_legacy_shoper_to_smrt"
branch_labels: str | Sequence[str] | None = None
depends_on = None


def _base_columns() -> list[sa.Column]:
    return [
        sa.Column("id", sa.String(50), primary_key=True),
        sa.Column("uuid", sa.String(36), nullable=False, unique=True, server_default=text("gen_random_uuid()::text")),
        sa.Column("company_id", sa.String(50), sa.ForeignKey("companies.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("branch_id", sa.String(50), sa.ForeignKey("branches.id", ondelete="RESTRICT"), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=text("CURRENT_TIMESTAMP")),
        sa.Column("modified_at", sa.DateTime(timezone=True), nullable=False, server_default=text("CURRENT_TIMESTAMP")),
        sa.Column("created_by", sa.String(100), nullable=True),
        sa.Column("updated_by", sa.String(100), nullable=True),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=text("true")),
        sa.Column("is_deleted", sa.Boolean(), nullable=False, server_default=text("false")),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("deleted_by", sa.String(100), nullable=True),
        sa.Column("version", sa.Integer(), nullable=False, server_default="1"),
    ]


def upgrade() -> None:
    if not context.is_offline_mode():
        database = op.get_bind().execute(text("SELECT current_database()")).scalar_one()
        validate_migration_execution("tenant", database)

    # 1. sales_advice_slips — floor salesperson token slips scanned at billing desk
    op.create_table(
        "sales_advice_slips",
        *_base_columns(),
        sa.Column("advice_no", sa.String(40), nullable=False),
        sa.Column("advice_date", sa.Date(), nullable=False, server_default=text("CURRENT_DATE")),
        sa.Column("salesperson_id", sa.String(50), nullable=True),
        sa.Column("salesperson_name", sa.String(120), nullable=True),
        sa.Column("customer_id", sa.String(50), sa.ForeignKey("customers.id", ondelete="SET NULL"), nullable=True),
        sa.Column("customer_name", sa.String(200), nullable=True),
        sa.Column("customer_phone", sa.String(30), nullable=True),
        sa.Column("status", sa.String(20), nullable=False, server_default="OPEN"),
        sa.Column(
            "linked_invoice_id",
            sa.String(50),
            sa.ForeignKey("sales_invoices.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("billed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("total_qty", sa.Numeric(15, 3), nullable=False, server_default="0.000"),
        sa.Column("net_amount", sa.Numeric(15, 2), nullable=False, server_default="0.00"),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.CheckConstraint("status IN ('OPEN', 'BILLED', 'CANCELLED')", name="ck_sales_advice_slips_status"),
        sa.UniqueConstraint("company_id", "advice_no", name="uq_sales_advice_slips_company_no"),
    )
    op.create_index("idx_sales_advice_slips_company_date", "sales_advice_slips", ["company_id", "advice_date"])
    op.create_index("idx_sales_advice_slips_status", "sales_advice_slips", ["company_id", "status"])

    # 2. sales_advice_slip_items
    op.create_table(
        "sales_advice_slip_items",
        sa.Column("id", sa.String(50), primary_key=True),
        sa.Column(
            "advice_slip_id",
            sa.String(50),
            sa.ForeignKey("sales_advice_slips.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("product_id", sa.String(50), sa.ForeignKey("products.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("sku_code", sa.String(100), nullable=False),
        sa.Column("barcode", sa.String(100), nullable=True),
        sa.Column("item_name", sa.String(255), nullable=False),
        sa.Column("size_label", sa.String(40), nullable=True),
        sa.Column("color_label", sa.String(60), nullable=True),
        sa.Column("quantity", sa.Numeric(15, 3), nullable=False),
        sa.Column("unit_price", sa.Numeric(15, 2), nullable=False),
        sa.Column("gst_rate", sa.Numeric(5, 2), nullable=False, server_default="18.00"),
        sa.Column("line_total", sa.Numeric(15, 2), nullable=False),
        sa.Column("salesperson_id", sa.String(50), nullable=True),
        sa.CheckConstraint("quantity > 0", name="ck_sales_advice_slip_items_qty_pos"),
    )
    op.create_index("idx_sales_advice_slip_items_parent", "sales_advice_slip_items", ["advice_slip_id"])

    # 3. walkin_registers — floor footfall & lost-sale size/article demand log
    op.create_table(
        "walkin_registers",
        *_base_columns(),
        sa.Column("entry_no", sa.String(40), nullable=False),
        sa.Column("entry_date", sa.Date(), nullable=False, server_default=text("CURRENT_DATE")),
        sa.Column("visitor_name", sa.String(160), nullable=True),
        sa.Column("visitor_phone", sa.String(30), nullable=True),
        sa.Column("party_size", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("salesperson_id", sa.String(50), nullable=True),
        sa.Column("salesperson_name", sa.String(120), nullable=True),
        sa.Column("interest_category", sa.String(120), nullable=True),
        sa.Column("requested_article", sa.String(120), nullable=True),
        sa.Column("requested_size", sa.String(40), nullable=True),
        sa.Column("requested_color", sa.String(60), nullable=True),
        sa.Column("converted_to_sale", sa.Boolean(), nullable=False, server_default=text("false")),
        sa.Column(
            "linked_invoice_id",
            sa.String(50),
            sa.ForeignKey("sales_invoices.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("lost_sale_reason", sa.String(120), nullable=True),
        sa.Column("remarks", sa.Text(), nullable=True),
        sa.CheckConstraint("party_size >= 1", name="ck_walkin_registers_party_size"),
        sa.UniqueConstraint("company_id", "entry_no", name="uq_walkin_registers_company_no"),
    )
    op.create_index("idx_walkin_registers_company_date", "walkin_registers", ["company_id", "entry_date"])
    op.create_index(
        "idx_walkin_registers_lost",
        "walkin_registers",
        ["company_id", "converted_to_sale", "lost_sale_reason"],
    )

    # 4. service_orders — footwear repair & garment alteration / custom fitting jobs
    op.create_table(
        "service_orders",
        *_base_columns(),
        sa.Column("service_no", sa.String(40), nullable=False),
        sa.Column("order_date", sa.Date(), nullable=False, server_default=text("CURRENT_DATE")),
        sa.Column("promised_date", sa.Date(), nullable=True),
        sa.Column("customer_id", sa.String(50), sa.ForeignKey("customers.id", ondelete="SET NULL"), nullable=True),
        sa.Column("customer_name", sa.String(200), nullable=False),
        sa.Column("customer_phone", sa.String(30), nullable=True),
        sa.Column(
            "source_invoice_id",
            sa.String(50),
            sa.ForeignKey("sales_invoices.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("article_code", sa.String(100), nullable=True),
        sa.Column("item_description", sa.String(255), nullable=False),
        sa.Column("work_type", sa.String(40), nullable=False, server_default="ALTERATION"),
        sa.Column("measurements_json", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("issue_notes", sa.Text(), nullable=True),
        sa.Column("estimated_charge", sa.Numeric(15, 2), nullable=False, server_default="0.00"),
        sa.Column("advance_paid", sa.Numeric(15, 2), nullable=False, server_default="0.00"),
        sa.Column("assigned_staff_id", sa.String(50), nullable=True),
        sa.Column("assigned_staff_name", sa.String(120), nullable=True),
        sa.Column("status", sa.String(20), nullable=False, server_default="RECEIVED"),
        sa.Column("ready_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("delivered_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint(
            "work_type IN ('ALTERATION', 'SOLE_REPAIR', 'STITCHING', 'CUSTOM_FITTING', 'WARRANTY_CLAIM')",
            name="ck_service_orders_work_type",
        ),
        sa.CheckConstraint(
            "status IN ('RECEIVED', 'IN_PROCESS', 'READY', 'DELIVERED', 'CANCELLED')",
            name="ck_service_orders_status",
        ),
        sa.UniqueConstraint("company_id", "service_no", name="uq_service_orders_company_no"),
    )
    op.create_index("idx_service_orders_company_status", "service_orders", ["company_id", "status"])
    op.create_index("idx_service_orders_promised", "service_orders", ["company_id", "promised_date"])


def downgrade() -> None:
    if not context.is_offline_mode():
        database = op.get_bind().execute(text("SELECT current_database()")).scalar_one()
        validate_migration_execution("tenant", database)

    op.drop_index("idx_service_orders_promised", table_name="service_orders")
    op.drop_index("idx_service_orders_company_status", table_name="service_orders")
    op.drop_table("service_orders")

    op.drop_index("idx_walkin_registers_lost", table_name="walkin_registers")
    op.drop_index("idx_walkin_registers_company_date", table_name="walkin_registers")
    op.drop_table("walkin_registers")

    op.drop_index("idx_sales_advice_slip_items_parent", table_name="sales_advice_slip_items")
    op.drop_table("sales_advice_slip_items")

    op.drop_index("idx_sales_advice_slips_status", table_name="sales_advice_slips")
    op.drop_index("idx_sales_advice_slips_company_date", table_name="sales_advice_slips")
    op.drop_table("sales_advice_slips")
