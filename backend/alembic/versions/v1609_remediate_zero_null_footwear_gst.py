"""Remediate active items, variants, and products with NULL or 0% GST to 5% / 18% slab.

Revision ID: v1609_remediate_zero_null_footwear_gst
Revises: v1608_barcode_classification_registry
# @migration_target('tenant')
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import context, op
from alembic.migration_contract import validate_migration_execution

revision: str = "v1609_remediate_zero_null_footwear_gst"
down_revision: str | Sequence[str] | None = "v1608_barcode_classification_registry"
branch_labels: str | Sequence[str] | None = None
depends_on = None


def upgrade() -> None:
    if not context.is_offline_mode():
        database = op.get_bind().execute(sa.text("SELECT current_database()")).scalar_one()
        validate_migration_execution("tenant", database)

    bind = op.get_bind()
    inspector = sa.inspect(bind)
    tables = set(inspector.get_table_names())

    # 1. Remediate active items with NULL or 0.00% tax_rate (5% <= Rs.2,500; 18% > Rs.2,500)
    if "items" in tables:
        op.execute(
            """
            UPDATE items
            SET tax_rate = CASE
                WHEN COALESCE(NULLIF(selling_price, 0), mrp, 0) > 2500 THEN 18.00
                ELSE 5.00
            END,
            validation_status = CASE
                WHEN validation_status = 'REQUIRES_REVIEW' AND validation_message ILIKE '%Missing GST%' THEN 'PASS'
                ELSE validation_status
            END,
            validation_message = CASE
                WHEN validation_status = 'REQUIRES_REVIEW' AND validation_message ILIKE '%Missing GST%' THEN NULL
                ELSE validation_message
            END
            WHERE is_deleted IS NOT TRUE
              AND (tax_rate IS NULL OR tax_rate = 0)
              AND UPPER(COALESCE(item_code, '')) NOT LIKE 'QUAR-%'
            """
        )

    # 2. Sync and remediate item_variants with NULL or 0.00% tax_rate
    if "item_variants" in tables and "items" in tables:
        op.execute(
            """
            UPDATE item_variants iv
            SET tax_rate = CASE
                WHEN COALESCE(NULLIF(iv.selling_price, 0), iv.mrp, NULLIF(i.selling_price, 0), i.mrp, 0) > 2500 THEN 18.00
                WHEN COALESCE(NULLIF(iv.selling_price, 0), iv.mrp, 0) = 0
                     AND i.tax_rate IS NOT NULL AND i.tax_rate > 0 THEN i.tax_rate
                ELSE 5.00
            END
            FROM items i
            WHERE iv.item_id = i.id
              AND iv.is_deleted IS NOT TRUE
              AND i.is_deleted IS NOT TRUE
              AND (iv.tax_rate IS NULL OR iv.tax_rate = 0)
              AND UPPER(COALESCE(i.item_code, '')) NOT LIKE 'QUAR-%'
              AND UPPER(COALESCE(iv.variant_sku, '')) NOT LIKE 'QUAR%'
            """
        )

    # 3. Sync and remediate products projection cache with NULL or 0.00% gst_percentage
    if "products" in tables:
        if "item_variants" in tables and "items" in tables:
            op.execute(
                """
                UPDATE products p
                SET gst_percentage = COALESCE(
                    NULLIF(iv.tax_rate, 0),
                    NULLIF(i.tax_rate, 0),
                    CASE
                        WHEN COALESCE(NULLIF(p.price, 0), p.mrp, 0) > 2500 THEN 18.00
                        ELSE 5.00
                    END
                )
                FROM item_variants iv
                JOIN items i ON i.id = iv.item_id
                WHERE p.item_variant_id = iv.id
                  AND p.is_deleted IS NOT TRUE
                  AND (p.gst_percentage IS NULL OR p.gst_percentage = 0)
                  AND UPPER(COALESCE(p.code, p.sku, '')) NOT LIKE 'QUAR%'
                """
            )
        op.execute(
            """
            UPDATE products
            SET gst_percentage = CASE
                WHEN COALESCE(NULLIF(price, 0), mrp, 0) > 2500 THEN 18.00
                ELSE 5.00
            END
            WHERE is_deleted IS NOT TRUE
              AND (gst_percentage IS NULL OR gst_percentage = 0)
              AND UPPER(COALESCE(code, sku, '')) NOT LIKE 'QUAR%'
            """
        )

    # 4. Remediate item_tax_profiles where gst_rate is NULL or 0
    if "item_tax_profiles" in tables and "item_variants" in tables:
        op.execute(
            """
            UPDATE item_tax_profiles itp
            SET gst_rate = iv.tax_rate,
                sales_tax_rate = COALESCE(NULLIF(itp.sales_tax_rate, 0), iv.tax_rate),
                purchase_tax_rate = COALESCE(NULLIF(itp.purchase_tax_rate, 0), iv.tax_rate)
            FROM item_variants iv
            WHERE itp.item_variant_id = iv.id
              AND (itp.gst_rate IS NULL OR itp.gst_rate = 0)
              AND iv.tax_rate IS NOT NULL
              AND iv.tax_rate > 0
            """
        )


def downgrade() -> None:
    raise RuntimeError(
        "Revision v1609 is a forward-only compliance data remediation. "
        "Restore a verified database backup instead of reverting it."
    )
