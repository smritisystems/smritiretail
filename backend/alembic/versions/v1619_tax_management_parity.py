"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 7.4.0
Created      : 2026-12-25
Modified     : 2026-12-25
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Tenant Database Migration — Duties & Taxes Parity (Cess, ITC, HSN Rules & Revisions)

Revision ID: v1619_tax_management_parity
Revises: v1618_system_parameter_lookups_and_order
# @migration_target('tenant')
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import context, op
from alembic.migration_contract import validate_migration_execution
from alembic.tax_management_backfill import (
    downgrade_tenant_tax_management,
    upgrade_tenant_tax_management,
)

revision: str = "v1619_tax_management_parity"
down_revision: str | Sequence[str] | None = "v1618_system_parameter_lookups_and_order"
branch_labels: str | Sequence[str] | None = None
depends_on = None


def upgrade() -> None:
    if not context.is_offline_mode():
        database = op.get_bind().execute(sa.text("SELECT current_database()")).scalar_one()
        validate_migration_execution("tenant", database)
    upgrade_tenant_tax_management(op.get_bind())


def downgrade() -> None:
    if not context.is_offline_mode():
        database = op.get_bind().execute(sa.text("SELECT current_database()")).scalar_one()
        validate_migration_execution("tenant", database)
    downgrade_tenant_tax_management(op.get_bind())
