"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 7.2.0
Created      : 2026-12-25
Modified     : 2026-12-25
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Tenant Database Migration — System Parameters Lookups, Order & Default Tracking

Revision ID: v1618_system_parameter_lookups_and_order
Revises: v1617_personnel_code_unique_placement_and_invoice_code
# @migration_target('tenant')
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import context, op
from alembic.migration_contract import validate_migration_execution
from alembic.sysparam_lookup_backfill import (
    downgrade_system_parameter_lookups,
    upgrade_system_parameter_lookups,
)

revision: str = "v1618_system_parameter_lookups_and_order"
down_revision: str | Sequence[str] | None = "v1617_personnel_code_unique_placement_and_invoice_code"
branch_labels: str | Sequence[str] | None = None
depends_on = None


def upgrade() -> None:
    if not context.is_offline_mode():
        database = op.get_bind().execute(sa.text("SELECT current_database()")).scalar_one()
        validate_migration_execution("tenant", database)
    upgrade_system_parameter_lookups(op.get_bind())


def downgrade() -> None:
    if not context.is_offline_mode():
        database = op.get_bind().execute(sa.text("SELECT current_database()")).scalar_one()
        validate_migration_execution("tenant", database)
    downgrade_system_parameter_lookups(op.get_bind())
