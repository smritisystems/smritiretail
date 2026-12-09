"""Add System Lookup-driven barcode classification and GS1 uniqueness on item_barcodes.

Revision ID: v1608_barcode_classification_registry
Revises: v1607
# @migration_target('tenant')
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import context, op
from alembic.migration_contract import validate_migration_execution

revision: str = "v1608_barcode_classification_registry"
down_revision: str | Sequence[str] | None = "v1607"
branch_labels: str | Sequence[str] | None = None
depends_on = None


def upgrade() -> None:
    if not context.is_offline_mode():
        database = op.get_bind().execute(sa.text("SELECT current_database()")).scalar_one()
        validate_migration_execution("tenant", database)

    bind = op.get_bind()
    inspector = sa.inspect(bind)
    tables = set(inspector.get_table_names())

    # 1. Seed master_types & master_values for barcode_classification (extensible lookup)
    if "master_types" in tables:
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

    if "master_types" in tables and "master_values" in tables:
        bind.execute(
            sa.text(
                """
                CREATE INDEX IF NOT EXISTS ix_master_values_type_company_upper_code
                ON master_values (master_type_id, COALESCE(company_id, ''), UPPER(BTRIM(code)));
                """
            )
        )
        bc_type_id = bind.execute(
            sa.text("SELECT id FROM master_types WHERE UPPER(BTRIM(code)) = 'BARCODE_CLASSIFICATION' LIMIT 1")
        ).scalar()
        if bc_type_id is not None:
            bind.execute(
                sa.text(
                    f"""
                    CREATE UNIQUE INDEX IF NOT EXISTS uq_master_values_bc_class_upper_code
                    ON master_values (master_type_id, COALESCE(company_id, ''), UPPER(BTRIM(code)))
                    WHERE COALESCE(is_deleted, false) = false
                      AND master_type_id = '{str(bc_type_id)}'::uuid;
                    """
                )
            )
        bind.execute(
            sa.text(
                """
                WITH mt AS (
                    SELECT id FROM master_types WHERE UPPER(BTRIM(code)) = 'BARCODE_CLASSIFICATION' LIMIT 1
                ),
                seed_vals(code, name, sort_order, data_json) AS (
                    VALUES
                        ('GS1', 'Registered GS1 Barcode', 1, '{"description": "Verified GS1-registered company GTIN barcode", "is_gs1_verified": true, "allow_in_sizewise_po": true, "allow_multiple_per_variant": false, "aliases": ["GS1", "GS1_BARCODE", "GS1 REGISTERED", "GS1-REGISTERED"]}'::jsonb),
                        ('UNREGISTERED', 'Unregistered Barcode', 2, '{"description": "Internal or unverified vendor/temp barcode", "is_gs1_verified": false, "allow_in_sizewise_po": false, "allow_multiple_per_variant": true, "aliases": ["UNREGISTERED", "INTERNAL", "UNVERIFIED", "TEMP", "CUSTOM"]}'::jsonb),
                        ('EAN', 'Manufacturer EAN / UPC Barcode', 3, '{"description": "Manufacturer retail EAN/UPC barcode without GS1 registry proof", "is_gs1_verified": false, "allow_in_sizewise_po": false, "allow_multiple_per_variant": true, "aliases": ["EAN", "EAN13", "EAN-13", "EAN8", "UPC", "UPCA"]}'::jsonb)
                )
                INSERT INTO master_values (
                    id, master_type_id, company_id, branch_id, code, name, data, active, sort_order, updated_at, is_deleted
                )
                SELECT
                    gen_random_uuid(), mt.id, NULL, NULL, sv.code, sv.name, sv.data_json, true, sv.sort_order, CURRENT_TIMESTAMP, false
                FROM mt
                CROSS JOIN seed_vals sv
                WHERE NOT EXISTS (
                    SELECT 1 FROM master_values mv
                    WHERE mv.master_type_id = mt.id
                      AND mv.company_id IS NULL
                      AND UPPER(BTRIM(mv.code)) = sv.code
                      AND COALESCE(mv.is_deleted, false) = false
                );
                """
            )
        )

    if "item_barcodes" not in tables:
        return

    cols = {col["name"] for col in inspector.get_columns("item_barcodes")}
    if "classification_code" not in cols:
        op.add_column("item_barcodes", sa.Column("classification_code", sa.String(length=50), nullable=True))
    if "classification_value_id" not in cols:
        op.add_column("item_barcodes", sa.Column("classification_value_id", sa.UUID(), nullable=True))
    if "master_values" in tables:
        foreign_keys = inspector.get_foreign_keys("item_barcodes")
        has_classification_value_fk = any(
            fk.get("constrained_columns") == ["classification_value_id"]
            and fk.get("referred_table") == "master_values"
            for fk in foreign_keys
        )
        if not has_classification_value_fk:
            op.create_foreign_key(
                "fk_item_barcodes_classification_value_id_master_values",
                "item_barcodes",
                "master_values",
                ["classification_value_id"],
                ["id"],
                ondelete="SET NULL",
            )

    inspector = sa.inspect(bind)
    indexes = {idx["name"] for idx in inspector.get_indexes("item_barcodes")}
    if "ix_item_barcodes_classification_code" not in indexes:
        op.create_index("ix_item_barcodes_classification_code", "item_barcodes", ["classification_code"])
    if "ix_item_barcodes_classification_value_id" not in indexes:
        op.create_index("ix_item_barcodes_classification_value_id", "item_barcodes", ["classification_value_id"])

    # Normalize existing barcode_normalized safely
    bind.execute(
        sa.text(
            "UPDATE item_barcodes SET barcode_normalized = UPPER(BTRIM(barcode)) "
            "WHERE barcode IS NOT NULL AND (barcode_normalized IS NULL OR barcode_normalized <> UPPER(BTRIM(barcode)));"
        )
    )
    bind.execute(
        sa.text(
            "UPDATE item_barcodes SET classification_code = UPPER(BTRIM(classification_code)) "
            "WHERE classification_code IS NOT NULL "
            "AND classification_code <> UPPER(BTRIM(classification_code));"
        )
    )

    # Non-destructive classification backfill: NEVER promote unverified 13-digit numbers to GS1
    bind.execute(
        sa.text(
            """
            UPDATE item_barcodes
            SET classification_code = CASE
                WHEN UPPER(COALESCE(source, '')) = 'GS1_IMPORT' OR UPPER(COALESCE(encoding_standard, '')) = 'GS1' THEN 'GS1'
                WHEN UPPER(COALESCE(barcode_type, '')) IN ('EAN13', 'EAN8', 'UPCA', 'UPCE') THEN 'EAN'
                ELSE 'UNREGISTERED'
            END
            WHERE classification_code IS NULL OR BTRIM(classification_code) = '';
            """
        )
    )

    if "master_types" in tables and "master_values" in tables:
        bind.execute(
            sa.text(
                """
                UPDATE item_barcodes ib
                SET classification_value_id = mv.id
                FROM master_values mv
                JOIN master_types mt ON mt.id = mv.master_type_id
                WHERE UPPER(BTRIM(mt.code)) = 'BARCODE_CLASSIFICATION'
                  AND COALESCE(mv.is_deleted, false) = false
                  AND mv.company_id IS NULL
                  AND UPPER(BTRIM(mv.code)) = UPPER(BTRIM(ib.classification_code))
                  AND ib.classification_value_id IS NULL;
                """
            )
        )

    # Backfill products.barcode entries that lack item_barcodes rows as UNREGISTERED (preserving data safely)
    if "products" in tables:
        bind.execute(
            sa.text(
                """
                INSERT INTO item_barcodes (
                    id, uuid, company_id, branch_id, item_id, variant_id,
                    barcode, barcode_normalized, barcode_type, barcode_purpose, encoding_standard,
                    classification_code, is_primary, status, source, created_at, modified_at, is_active, is_deleted, version
                )
                SELECT
                    'bc-' || SUBSTRING(REPLACE(gen_random_uuid()::text, '-', ''), 1, 12),
                    gen_random_uuid()::text,
                    p.company_id,
                    p.branch_id,
                    p.item_id,
                    p.item_variant_id,
                    BTRIM(p.barcode),
                    UPPER(BTRIM(p.barcode)),
                    CASE WHEN BTRIM(p.barcode) ~ '^[0-9]{13}$' THEN 'EAN13' ELSE 'CODE128' END,
                    'RETAIL',
                    'NONE',
                    'UNREGISTERED',
                    false,
                    'ASSIGNED',
                    'LEGACY',
                    CURRENT_TIMESTAMP,
                    CURRENT_TIMESTAMP,
                    true,
                    false,
                    1
                FROM products p
                WHERE p.is_deleted = false
                  AND p.barcode IS NOT NULL
                  AND BTRIM(p.barcode) <> ''
                  AND p.item_id IS NOT NULL
                  AND NOT EXISTS (
                      SELECT 1 FROM item_barcodes ib
                      WHERE ib.company_id = p.company_id
                        AND ib.is_deleted = false
                        AND UPPER(BTRIM(ib.barcode)) = UPPER(BTRIM(p.barcode))
                  );
                """
            )
        )

    # Case-insensitive company-scoped uniqueness + 1 active GS1 per variant partial unique index
    bind.execute(
        sa.text(
            """
            CREATE UNIQUE INDEX IF NOT EXISTS uq_barcodes_company_barcode_upper
            ON item_barcodes (company_id, UPPER(BTRIM(barcode)))
            WHERE is_deleted = false;
            """
        )
    )
    bind.execute(sa.text("DROP INDEX IF EXISTS uq_barcodes_one_active_gs1_per_variant"))
    bind.execute(
        sa.text(
            """
            CREATE UNIQUE INDEX IF NOT EXISTS uq_barcodes_one_active_gs1_per_variant
            ON item_barcodes (company_id, variant_id)
            WHERE UPPER(BTRIM(classification_code)) = 'GS1'
              AND is_active = true AND is_deleted = false AND variant_id IS NOT NULL;
            """
        )
    )


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    tables = set(inspector.get_table_names())
    if "item_barcodes" in tables:
        bind.execute(sa.text("DROP INDEX IF EXISTS uq_barcodes_one_active_gs1_per_variant"))
        bind.execute(sa.text("DROP INDEX IF EXISTS uq_barcodes_company_barcode_upper"))
        foreign_keys = {fk.get("name") for fk in inspector.get_foreign_keys("item_barcodes")}
        if "fk_item_barcodes_classification_value_id_master_values" in foreign_keys:
            op.drop_constraint(
                "fk_item_barcodes_classification_value_id_master_values",
                "item_barcodes",
                type_="foreignkey",
            )
        indexes = {idx["name"] for idx in inspector.get_indexes("item_barcodes")}
        if "ix_item_barcodes_classification_value_id" in indexes:
            op.drop_index("ix_item_barcodes_classification_value_id", table_name="item_barcodes")
        if "ix_item_barcodes_classification_code" in indexes:
            op.drop_index("ix_item_barcodes_classification_code", table_name="item_barcodes")
        cols = {col["name"] for col in inspector.get_columns("item_barcodes")}
        if "classification_value_id" in cols:
            op.drop_column("item_barcodes", "classification_value_id")
        if "classification_code" in cols:
            op.drop_column("item_barcodes", "classification_code")
