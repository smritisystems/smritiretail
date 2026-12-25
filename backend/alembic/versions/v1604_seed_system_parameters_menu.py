"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 7.1.1
Created      : 2026-12-25
Modified     : 2026-12-25
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Control Plane Migration — Register System Parameters in smriti_menus

Revision ID: v1604_seed_system_parameters_menu
Revises: v1603_user_lockout_and_pwd_timestamp
# @migration_target('control')
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import context, op
from alembic.migration_contract import validate_migration_execution

revision: str = "v1604_seed_system_parameters_menu"
down_revision: str | Sequence[str] | None = "v1603_user_lockout_and_pwd_timestamp"
branch_labels: str | Sequence[str] | None = None
depends_on = None


def upgrade() -> None:
    if not context.is_offline_mode():
        database = op.get_bind().execute(sa.text("SELECT current_database()")).scalar_one()
        validate_migration_execution("control", database)

    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if "smriti_menus" not in set(inspector.get_table_names()):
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
                'COMP-001',
                'BR-MAIN-001',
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
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if "smriti_menus" in set(inspector.get_table_names()):
        bind.execute(sa.text("DELETE FROM smriti_menus WHERE id = 'menu-system-parameters'"))
