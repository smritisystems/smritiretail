"""Promote verified legacy 13-digit 890* EAN barcodes to GS1 classification.

Revision ID: v1610_promote_legacy_890_ean_to_gs1
Revises: v1609_remediate_zero_null_footwear_gst
# @migration_target('tenant')
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import context, op
from alembic.migration_contract import validate_migration_execution

revision: str = "v1610_promote_legacy_890_ean_to_gs1"
down_revision: str | Sequence[str] | None = "v1609_remediate_zero_null_footwear_gst"
branch_labels: str | Sequence[str] | None = None
depends_on = None


def upgrade() -> None:
    if not context.is_offline_mode():
        database = op.get_bind().execute(sa.text("SELECT current_database()")).scalar_one()
        validate_migration_execution("tenant", database)

    bind = op.get_bind()
    inspector = sa.inspect(bind)
    tables = set(inspector.get_table_names())

    if "item_barcodes" not in tables:
        return

    # Promote active 13-digit 890* barcodes currently tagged as EAN to GS1
    # when the variant does not already have an active GS1 barcode.
    op.execute(
        """
        UPDATE item_barcodes AS ib
        SET classification_code = 'GS1',
            encoding_standard = 'GS1'
        WHERE ib.is_deleted IS NOT TRUE
          AND ib.is_active IS TRUE
          AND UPPER(COALESCE(ib.classification_code, '')) = 'EAN'
          AND ib.barcode ~ '^890[0-9]{10}$'
          AND NOT EXISTS (
              SELECT 1
              FROM item_barcodes AS existing_gs1
              WHERE existing_gs1.company_id = ib.company_id
                AND existing_gs1.variant_id = ib.variant_id
                AND existing_gs1.id <> ib.id
                AND existing_gs1.is_deleted IS NOT TRUE
                AND existing_gs1.is_active IS TRUE
                AND UPPER(COALESCE(existing_gs1.classification_code, '')) = 'GS1'
          )
        """
    )


def downgrade() -> None:
    raise RuntimeError(
        "Revision v1610 is a forward-only barcode classification promotion. "
        "Restore a verified database backup instead of reverting it."
    )
