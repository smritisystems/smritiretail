"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 7.4.1
Created      : 2026-12-25
Modified     : 2026-12-25
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Control Plane Migration — Register System Parameters Menu with NULL Control Scope

Revision ID: v1609_system_parameters_menu_control_scope
Revises: v1608_chain_stores_menu
# @migration_target('control')
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import context, op
from alembic.migration_contract import validate_migration_execution

revision: str = "v1609_system_parameters_menu_control_scope"
down_revision: str | Sequence[str] | None = "v1608_chain_stores_menu"
branch_labels: str | Sequence[str] | None = None
depends_on = None


def upgrade() -> None:
    if not context.is_offline_mode():
        database = op.get_bind().execute(sa.text("SELECT current_database()")).scalar_one()
        validate_migration_execution("control", database)

    bind = op.get_bind()
    tables = set(sa.inspect(bind).get_table_names())
    if "smriti_menus" not in tables:
        return

    bind.execute(
        sa.text(
            """
            INSERT INTO smriti_menus (
                id, uuid, company_id, branch_id,
                title, route, icon, module, parent_id, sequence,
                is_active, is_deleted, version, created_at, modified_at
            )
            SELECT
                'menu-system-parameters',
                gen_random_uuid()::text,
                NULL,
                NULL,
                'System Parameters Studio',
                '/system-parameters',
                'tune',
                'Configuration & Governance',
                'menu-masters',
                305,
                true,
                false,
                1,
                CURRENT_TIMESTAMP,
                CURRENT_TIMESTAMP
            WHERE NOT EXISTS (
                SELECT 1 FROM smriti_menus WHERE id = 'menu-system-parameters'
            );
            """
        )
    )


def downgrade() -> None:
    if not context.is_offline_mode():
        database = op.get_bind().execute(sa.text("SELECT current_database()")).scalar_one()
        validate_migration_execution("control", database)

    bind = op.get_bind()
    tables = set(sa.inspect(bind).get_table_names())
    if "smriti_menus" in tables:
        bind.execute(
            sa.text(
                "DELETE FROM smriti_menus "
                "WHERE id = 'menu-system-parameters' AND company_id IS NULL"
            )
        )
