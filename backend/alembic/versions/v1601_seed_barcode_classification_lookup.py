"""Seed the canonical barcode_classification MasterType in control plane.

Revision ID: v1601_seed_barcode_classification_lookup
Revises: v1600_seed_missing_manager_role
# @migration_target('control')
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import context, op
from alembic.migration_contract import validate_migration_execution

revision: str = "v1601_seed_barcode_classification_lookup"
down_revision: str | Sequence[str] | None = "v1600_seed_missing_manager_role"
branch_labels: str | Sequence[str] | None = None
depends_on = None


def upgrade() -> None:
    if not context.is_offline_mode():
        database = op.get_bind().execute(sa.text("SELECT current_database()")).scalar_one()
        validate_migration_execution("control", database)

    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if "master_types" not in set(inspector.get_table_names()):
        return

    bind.execute(
        sa.text(
            """
            INSERT INTO master_types (
                id, code, label, field_schema, ui_schema, used_in_modules,
                version, evidence_level, created_by, created_at
            )
            SELECT
                gen_random_uuid(),
                'barcode_classification',
                'Barcode Classification',
                '{"type": "object", "properties": {"description": {"type": "string"}, "is_gs1_verified": {"type": "boolean"}, "allow_in_sizewise_po": {"type": "boolean"}, "aliases": {"type": "array"}}}'::jsonb,
                '{"badgeField": "code"}'::jsonb,
                ARRAY['ITEM_MASTER', 'BARCODE_REGISTRY', 'PURCHASE']::varchar[],
                1,
                'A',
                'SYSTEM',
                CURRENT_TIMESTAMP
            WHERE NOT EXISTS (
                SELECT 1 FROM master_types WHERE UPPER(BTRIM(code)) = 'BARCODE_CLASSIFICATION'
            );
            """
        )
    )


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if "master_types" in set(inspector.get_table_names()):
        bind.execute(
            sa.text(
                "DELETE FROM master_types WHERE UPPER(BTRIM(code)) = 'BARCODE_CLASSIFICATION'"
            )
        )
