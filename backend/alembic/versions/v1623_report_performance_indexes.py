"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 7.5.1
Created      : 2026-12-26
Modified     : 2026-12-26
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Tenant Database Migration — Report & Stock Movement Composite Indexes

Revision ID: v1623_report_performance_indexes
Revises: v1622_location_wms_simplification_params
# @migration_target('tenant')
"""

from collections.abc import Sequence

from sqlalchemy import text

from alembic import context, op
from alembic.migration_contract import validate_migration_execution

revision: str = "v1623_report_performance_indexes"
down_revision: str | Sequence[str] | None = "v1622_location_wms_simplification_params"
branch_labels: str | Sequence[str] | None = None
depends_on = None


def upgrade() -> None:
    if not context.is_offline_mode():
        database = op.get_bind().execute(text("SELECT current_database()")).scalar_one()
        validate_migration_execution("tenant", database)

    op.execute(
        text(
            "CREATE INDEX IF NOT EXISTS idx_stock_movements_company_deleted_prod "
            "ON stock_movements (company_id, is_deleted, product_id)"
        )
    )
    op.execute(
        text(
            "CREATE INDEX IF NOT EXISTS idx_stock_movements_company_wh_branch "
            "ON stock_movements (company_id, warehouse_id, branch_id)"
        )
    )
    op.execute(
        text(
            "CREATE INDEX IF NOT EXISTS idx_sales_invoices_company_deleted_date "
            "ON sales_invoices (company_id, is_deleted, date DESC)"
        )
    )
    op.execute(
        text(
            "CREATE INDEX IF NOT EXISTS idx_sales_invoice_items_company_deleted_inv "
            "ON sales_invoice_items (company_id, is_deleted, invoice_id)"
        )
    )


def downgrade() -> None:
    if not context.is_offline_mode():
        database = op.get_bind().execute(text("SELECT current_database()")).scalar_one()
        validate_migration_execution("tenant", database)

    op.execute(text("DROP INDEX IF EXISTS idx_sales_invoice_items_company_deleted_inv"))
    op.execute(text("DROP INDEX IF EXISTS idx_sales_invoices_company_deleted_date"))
    op.execute(text("DROP INDEX IF EXISTS idx_stock_movements_company_wh_branch"))
    op.execute(text("DROP INDEX IF EXISTS idx_stock_movements_company_deleted_prod"))
