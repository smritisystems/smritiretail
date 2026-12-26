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
Classification: Alembic Tenant Migration — Heal SalesOrderItem ORM Parity

Revision ID: v1630_heal_sales_order_items_drift
Revises: v1629_sales_order_advances_and_lifecycle
# @migration_target('tenant')
Create Date: 2026-12-26
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy import text

from alembic import context, op
from alembic.migration_contract import validate_migration_execution

revision: str = "v1630_heal_sales_order_items_drift"
down_revision: str | Sequence[str] | None = "v1629_sales_order_advances_and_lifecycle"
branch_labels: str | Sequence[str] | None = None
depends_on = None


def upgrade() -> None:
    if not context.is_offline_mode():
        database = op.get_bind().execute(text("SELECT current_database()")).scalar_one()
        validate_migration_execution("tenant", database)

    op.execute(sa.text("ALTER TABLE sales_order_items ADD COLUMN IF NOT EXISTS reason_code VARCHAR(50)"))
    op.execute(
        sa.text(
            "ALTER TABLE sales_order_items ADD COLUMN IF NOT EXISTS condition VARCHAR(20) NOT NULL DEFAULT 'GOOD'"
        )
    )
    op.execute(sa.text("ALTER TABLE sales_order_items ADD COLUMN IF NOT EXISTS salesperson_id VARCHAR(50)"))


def downgrade() -> None:
    if not context.is_offline_mode():
        database = op.get_bind().execute(text("SELECT current_database()")).scalar_one()
        validate_migration_execution("tenant", database)

    op.execute(sa.text("ALTER TABLE sales_order_items DROP COLUMN IF EXISTS salesperson_id"))
    op.execute(sa.text("ALTER TABLE sales_order_items DROP COLUMN IF EXISTS condition"))
    op.execute(sa.text("ALTER TABLE sales_order_items DROP COLUMN IF EXISTS reason_code"))
