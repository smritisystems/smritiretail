"""Add multi-level tri-state barcode print permissions and seed print/cost system parameters.

Revision ID: v1611_barcode_print_perm_and_sysparams
Revises: v1610_promote_legacy_890_ean_to_gs1
# @migration_target('tenant')
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import context, op
from alembic.migration_contract import validate_migration_execution

revision: str = "v1611_barcode_print_perm_and_sysparams"
down_revision: str | Sequence[str] | None = "v1610_promote_legacy_890_ean_to_gs1"
branch_labels: str | Sequence[str] | None = None
depends_on = None


_SEED_PARAMS = [
    {
        "id": "sp-po-cost-tax-mode",
        "uuid": "a1100001-0001-4000-8000-000000001611",
        "param_code": "COST_PRICE_MODE",
        "canonical_code": "SMRITI.PURCHASE.ORDER.COST_TAX_MODE",
        "category": "07. Purchase Order",
        "category_name": "Purchase Order",
        "description": "Cost price tax treatment across PO, GRN & valuation (EXCLUSIVE = Excluding GST default, INCLUSIVE = Including GST).",
        "data_type": "Text",
        "val_boolean": None,
        "val_text": "EXCLUSIVE",
    },
    {
        "id": "sp-costing-excl-gst",
        "uuid": "a1100001-0001-4000-8000-000000001612",
        "param_code": "COST_PRICE_EXCLUDES_GST",
        "canonical_code": "SMRITI.COSTING.COST_PRICE_EXCLUDES_GST",
        "category": "07. Purchase Order",
        "category_name": "Purchase Order",
        "description": "Default cost price excludes GST (True = Excluding GST, False = Including GST).",
        "data_type": "Boolean",
        "val_boolean": True,
        "val_text": "1",
    },
    {
        "id": "sp-po-grn-only-label-print",
        "uuid": "a1100001-0001-4000-8000-000000001613",
        "param_code": "SMRITI_PO_ENFORCE_GRN_ONLY_LABEL_PRINTING",
        "canonical_code": "SMRITI.PURCHASE.ORDER.ENFORCE_GRN_ONLY_LABEL_PRINTING",
        "category": "09. Inwards",
        "category_name": "Inwards",
        "description": "Block barcode label printing until GRN is posted/completed (True = block all pre-GRN prints by default).",
        "data_type": "Boolean",
        "val_boolean": True,
        "val_text": "1",
    },
    {
        "id": "sp-bc-allow-pre-grn-override",
        "uuid": "a1100001-0001-4000-8000-000000001614",
        "param_code": "SMRITI_BARCODE_ALLOW_PRE_GRN_PRINT_OVERRIDE",
        "canonical_code": "SMRITI.BARCODE.ALLOW_PRE_GRN_PRINT_OVERRIDE",
        "category": "09. Inwards",
        "category_name": "Inwards",
        "description": "Allow Admin/Manager override with mandatory audit reason when GRN is missing or not completed (False = strictly block).",
        "data_type": "Boolean",
        "val_boolean": False,
        "val_text": "0",
    },
    {
        "id": "sp-bc-allow-non-gs1-default",
        "uuid": "a1100001-0001-4000-8000-000000001615",
        "param_code": "SMRITI_BARCODE_ALLOW_NON_GS1_PRINT_DEFAULT",
        "canonical_code": "SMRITI.BARCODE.ALLOW_NON_GS1_PRINT_DEFAULT",
        "category": "04. Item Master",
        "category_name": "Item Master",
        "description": "Fallback print permission for non-GS1 barcodes when Category/Style/SKU/Barcode all inherit (False = No / Block).",
        "data_type": "Boolean",
        "val_boolean": False,
        "val_text": "0",
    },
    {
        "id": "sp-bc-allow-blocked-override",
        "uuid": "a1100001-0001-4000-8000-000000001617",
        "param_code": "SMRITI_BARCODE_ALLOW_BLOCKED_BARCODE_OVERRIDE",
        "canonical_code": "SMRITI.BARCODE.ALLOW_BLOCKED_BARCODE_OVERRIDE",
        "category": "09. Inwards",
        "category_name": "Inwards",
        "description": "Allow Admin/Manager override with mandatory audit reason when a GRN item/barcode is marked Do Not Print ('No').",
        "data_type": "Boolean",
        "val_boolean": True,
        "val_text": "1",
    },
    {
        "id": "sp-po-grn-label-reprint-approval",
        "uuid": "a1100001-0001-4000-8000-000000001616",
        "param_code": "SMRITI_PO_ALLOW_GRN_LABEL_REPRINT_WITH_APPROVAL",
        "canonical_code": "SMRITI.PURCHASE.ORDER.ALLOW_GRN_LABEL_REPRINT_WITH_APPROVAL",
        "category": "09. Inwards",
        "category_name": "Inwards",
        "description": "Allow Admin/Manager override with audit reason for additional label reprints above GRN quantity.",
        "data_type": "Boolean",
        "val_boolean": True,
        "val_text": "1",
    },
]


def _has_column(inspector: sa.Inspector, table_name: str, column_name: str) -> bool:
    return any(col.get("name") == column_name for col in inspector.get_columns(table_name))


def upgrade() -> None:
    if not context.is_offline_mode():
        database = op.get_bind().execute(sa.text("SELECT current_database()")).scalar_one()
        validate_migration_execution("tenant", database)

    bind = op.get_bind()
    inspector = sa.inspect(bind)
    tables = set(inspector.get_table_names())

    # Tri-state allow_barcode_print (NULL = Inherit, True = Yes, False = No) across Style -> SKU -> Barcode
    for tbl in ("items", "item_variants", "item_barcodes"):
        if tbl in tables and not _has_column(inspector, tbl, "allow_barcode_print"):
            op.add_column(tbl, sa.Column("allow_barcode_print", sa.Boolean(), nullable=True))

    if "system_parameters" in tables:
        for p in _SEED_PARAMS:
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
                ).bindparams(**p)
            )


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    tables = set(inspector.get_table_names())

    if "system_parameters" in tables:
        ids = [p["id"] for p in _SEED_PARAMS]
        op.execute(
            sa.text(
                "DELETE FROM system_parameters WHERE id = ANY(:ids) AND company_id IS NULL"
            ).bindparams(ids=ids)
        )

    for tbl in ("item_barcodes", "item_variants", "items"):
        if tbl in tables and _has_column(inspector, tbl, "allow_barcode_print"):
            op.drop_column(tbl, "allow_barcode_print")
