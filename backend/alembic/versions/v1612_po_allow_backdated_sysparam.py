"""Seed SMRITI.PURCHASE.ORDER.ALLOW_BACKDATED_PO system parameter (False by default).

Revision ID: v1612_po_allow_backdated_sysparam
Revises: v1611_barcode_print_perm_and_sysparams
# @migration_target('tenant')
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import context, op
from alembic.migration_contract import validate_migration_execution

revision: str = "v1612_po_allow_backdated_sysparam"
down_revision: str | Sequence[str] | None = "v1611_barcode_print_perm_and_sysparams"
branch_labels: str | Sequence[str] | None = None
depends_on = None

_SEED_PARAM = {
    "id": "sp-po-allow-backdated",
    "uuid": "a1100001-0001-4000-8000-000000001618",
    "param_code": "ALLOW_BACKDATED_PO",
    "canonical_code": "SMRITI.PURCHASE.ORDER.ALLOW_BACKDATED_PO",
    "category": "07. Purchase Order",
    "category_name": "Purchase Order",
    "description": (
        "Allow creating backdated Purchase Orders with an order date other than today's current date "
        "(False = Purchase Order date must always be today's current date)."
    ),
    "data_type": "Boolean",
    "val_boolean": False,
    "val_text": "0",
}


def upgrade() -> None:
    if not context.is_offline_mode():
        database = op.get_bind().execute(sa.text("SELECT current_database()")).scalar_one()
        validate_migration_execution("tenant", database)

    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if "system_parameters" in set(inspector.get_table_names()):
        op.execute(
            sa.text(
                """
                INSERT INTO system_parameters (
                    id, uuid, company_id, branch_id, param_code, canonical_code,
                    category, category_name, description, data_type, mutability,
                    profile_type, scope_level, terminal_id, val_boolean, val_text,
                    is_active, is_deleted, is_locked, created_at, modified_at
                )
                SELECT
                    :id, :uuid, NULL, NULL, :param_code, :canonical_code,
                    :category, :category_name, :description, :data_type, 'Variable',
                    'COMMON', 'GLOBAL', 'COMMON', :val_boolean, :val_text,
                    TRUE, FALSE, FALSE, NOW(), NOW()
                WHERE NOT EXISTS (
                    SELECT 1
                    FROM system_parameters
                    WHERE canonical_code = :canonical_code
                      AND company_id IS NULL
                      AND is_deleted = FALSE
                )
                """
            ).bindparams(**_SEED_PARAM)
        )


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if "system_parameters" in set(inspector.get_table_names()):
        op.execute(
            sa.text(
                "DELETE FROM system_parameters WHERE id = :id AND company_id IS NULL"
            ).bindparams(id=_SEED_PARAM["id"])
        )
