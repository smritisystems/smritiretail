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
Classification: Internal

Idempotent DDL & backfill helpers for SMRITI Duties & Taxes (GST Slabs,
HSN Classification Rules, Purchase ITC, Compensation Cess & Tax Revisions).
"""

import sqlalchemy as sa
from alembic import op

_EXTRA_SLABS = [
    ("tax_40", "GST", "GST_40", "GST 40% (Luxury / Demerit)", "40.00", "20.00", "20.00", "40.00", "Statutory GST 40% Luxury / Sin Slab", True),
]

_RETAIL_HSN_PRESETS = [
    ("hsn_64029990", "64029990", "HSN", "Footwear — Rubber/Plastics Outer Sole (<= Rs.2,500 GST 2.0)", "5.00", "0.00", True),
    ("hsn_64039990", "64039990", "HSN", "Footwear — Leather Upper (> Rs.2,500 / Standard)", "18.00", "0.00", True),
    ("hsn_64041190", "64041190", "HSN", "Sports Footwear / Sneakers (Canvas / Textile)", "5.00", "0.00", True),
    ("hsn_61091000", "61091000", "HSN", "Apparel — T-Shirts, Singlets & Knitted Cotton", "5.00", "0.00", True),
    ("hsn_62034200", "62034200", "HSN", "Apparel — Men's Trousers / Denim", "18.00", "0.00", True),
    ("hsn_42022210", "42022210", "HSN", "Handbags, Travel Bags & Leather Goods", "18.00", "0.00", True),
    ("sac_996511", "996511", "SAC", "SAC — Road Freight & Store Delivery Charges", "5.00", "0.00", True),
    ("hsn_22021010", "22021010", "HSN", "Aerated / Luxury Beverage (28% + 12% Cess)", "28.00", "12.00", True),
]


def upgrade_shared_tax_references(bind: sa.Connection) -> None:
    """Seed GST_40 and Indian Retail HSN/SAC reference entries idempotently."""
    tables = set(sa.inspect(bind).get_table_names())
    if "tax_references_ref" in tables:
        for row in _EXTRA_SLABS:
            bind.execute(
                sa.text(
                    """
                    INSERT INTO tax_references_ref
                        (id, tax_type, code, name, rate, cgst_rate, sgst_rate, igst_rate, description, is_active, created_at)
                    VALUES
                        (:id, :tax_type, :code, :name, CAST(:rate AS numeric), CAST(:cgst AS numeric),
                         CAST(:sgst AS numeric), CAST(:igst AS numeric), :descr, :active, NOW())
                    ON CONFLICT (code) DO NOTHING
                    """
                ),
                {
                    "id": row[0],
                    "tax_type": row[1],
                    "code": row[2],
                    "name": row[3],
                    "rate": row[4],
                    "cgst": row[5],
                    "sgst": row[6],
                    "igst": row[7],
                    "descr": row[8],
                    "active": row[9],
                },
            )

    if "hsn_sac_codes_ref" in tables:
        for row in _RETAIL_HSN_PRESETS:
            bind.execute(
                sa.text(
                    """
                    INSERT INTO hsn_sac_codes_ref
                        (id, code, code_type, description, gst_rate, compensation_cess_rate, is_active, created_at)
                    VALUES
                        (:id, :code, :ctype, :descr, CAST(:rate AS numeric), CAST(:cess AS numeric), :active, NOW())
                    ON CONFLICT (code) DO NOTHING
                    """
                ),
                {
                    "id": row[0],
                    "code": row[1],
                    "ctype": row[2],
                    "descr": row[3],
                    "rate": row[4],
                    "cess": row[5],
                    "active": row[6],
                },
            )


def upgrade_tenant_tax_management(bind: sa.Connection) -> None:
    """Apply tenant schema upgrades for item_tax_profiles, products, HSN rules, and tax revisions."""
    upgrade_shared_tax_references(bind)

    inspector = sa.inspect(bind)
    tables = set(inspector.get_table_names())

    # 1. Extend products cache columns (supports standalone SKUs without item_variant_id)
    if "products" in tables:
        pcols = {c["name"] for c in inspector.get_columns("products")}
        if "cess_rate" not in pcols:
            op.add_column("products", sa.Column("cess_rate", sa.Numeric(6, 2), nullable=False, server_default="0.00"))
        if "tax_inclusive" not in pcols:
            op.add_column("products", sa.Column("tax_inclusive", sa.Boolean(), nullable=False, server_default=sa.text("true")))
        if "purchase_tax_rate" not in pcols:
            op.add_column("products", sa.Column("purchase_tax_rate", sa.Numeric(6, 2), nullable=True))
        if "itc_eligibility" not in pcols:
            op.add_column("products", sa.Column("itc_eligibility", sa.String(30), nullable=False, server_default="ELIGIBLE"))
        if "tax_exempt" not in pcols:
            op.add_column("products", sa.Column("tax_exempt", sa.Boolean(), nullable=False, server_default=sa.text("false")))

        bind.execute(
            sa.text(
                """
                UPDATE products
                SET purchase_tax_rate = COALESCE(purchase_tax_rate, gst_percentage, 5.00)
                WHERE purchase_tax_rate IS NULL
                """
            )
        )

    # 2. Extend item_tax_profiles and backfill missing variant rows
    if "item_tax_profiles" in tables:
        tcols = {c["name"] for c in inspector.get_columns("item_tax_profiles")}
        if "cess_rate" not in tcols:
            op.add_column("item_tax_profiles", sa.Column("cess_rate", sa.Numeric(6, 2), nullable=False, server_default="0.00"))
        if "itc_eligibility" not in tcols:
            op.add_column("item_tax_profiles", sa.Column("itc_eligibility", sa.String(30), nullable=False, server_default="ELIGIBLE"))

        if "item_variants" in tables and "items" in tables:
            bind.execute(
                sa.text(
                    """
                    INSERT INTO item_tax_profiles (
                        item_variant_id,
                        company_id,
                        branch_id,
                        hsn_sac_code,
                        tax_category,
                        gst_rate,
                        cess_rate,
                        tax_inclusive,
                        sales_tax_rate,
                        purchase_tax_rate,
                        itc_eligibility,
                        tax_exempt,
                        created_at,
                        modified_at
                    )
                    SELECT
                        iv.id,
                        iv.company_id,
                        iv.branch_id,
                        NULLIF(TRIM(COALESCE(iv.hsn_code, i.hsn_code, i.hsn_sac_code, '')), ''),
                        CASE
                            WHEN COALESCE(iv.tax_rate, i.tax_rate, 0) = 0 THEN 'GST_0'
                            ELSE 'GST_' || TRIM(TRAILING '.' FROM TRIM(TRAILING '0' FROM COALESCE(iv.tax_rate, i.tax_rate, 5.00)::text))
                        END,
                        COALESCE(iv.tax_rate, i.tax_rate, 5.00),
                        0.00,
                        true,
                        COALESCE(iv.tax_rate, i.tax_rate, 5.00),
                        COALESCE(iv.tax_rate, i.tax_rate, 5.00),
                        'ELIGIBLE',
                        false,
                        NOW(),
                        NOW()
                    FROM item_variants iv
                    JOIN items i ON i.id = iv.item_id
                    LEFT JOIN item_tax_profiles itp ON itp.item_variant_id = iv.id
                    WHERE iv.is_deleted = false
                      AND itp.item_variant_id IS NULL
                    """
                )
            )

    # 3. Create hsn_classification_rules (TallyHSNRules parity)
    if "hsn_classification_rules" not in tables:
        op.create_table(
            "hsn_classification_rules",
            sa.Column("id", sa.String(50), primary_key=True),
            sa.Column("uuid", sa.String(36), nullable=False, unique=True),
            sa.Column("company_id", sa.String(50), nullable=True),
            sa.Column("branch_id", sa.String(50), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("NOW()")),
            sa.Column("modified_at", sa.DateTime(timezone=True), server_default=sa.text("NOW()")),
            sa.Column("created_by", sa.String(100), nullable=True),
            sa.Column("updated_by", sa.String(100), nullable=True),
            sa.Column("is_active", sa.Boolean(), server_default=sa.text("true")),
            sa.Column("is_deleted", sa.Boolean(), server_default=sa.text("false")),
            sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("deleted_by", sa.String(100), nullable=True),
            sa.Column("version", sa.Integer(), server_default="1"),
            sa.Column("rule_name", sa.String(120), nullable=False),
            sa.Column("category", sa.String(100), nullable=True),
            sa.Column("brand", sa.String(100), nullable=True),
            sa.Column("sub_class", sa.String(100), nullable=True),
            sa.Column("hsn_code", sa.String(20), nullable=False),
            sa.Column("gst_rate", sa.Numeric(6, 2), nullable=False, server_default="5.00"),
            sa.Column("cess_rate", sa.Numeric(6, 2), nullable=False, server_default="0.00"),
            sa.Column("purchase_tax_rate", sa.Numeric(6, 2), nullable=True),
            sa.Column("itc_eligibility", sa.String(30), nullable=False, server_default="ELIGIBLE"),
            sa.Column("tax_inclusive", sa.Boolean(), nullable=False, server_default=sa.text("true")),
            sa.Column("priority", sa.Integer(), nullable=False, server_default="10"),
            sa.Column("notes", sa.Text(), nullable=True),
        )
        op.create_index("idx_hsn_rules_comp_cat", "hsn_classification_rules", ["company_id", "category"])
        op.create_index("idx_hsn_rules_hsn", "hsn_classification_rules", ["hsn_code"])

    # 4. Create tax_rate_revisions (SalesTaxRevision parity)
    if "tax_rate_revisions" not in tables:
        op.create_table(
            "tax_rate_revisions",
            sa.Column("id", sa.String(50), primary_key=True),
            sa.Column("uuid", sa.String(36), nullable=False, unique=True),
            sa.Column("company_id", sa.String(50), nullable=True),
            sa.Column("branch_id", sa.String(50), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("NOW()")),
            sa.Column("modified_at", sa.DateTime(timezone=True), server_default=sa.text("NOW()")),
            sa.Column("created_by", sa.String(100), nullable=True),
            sa.Column("updated_by", sa.String(100), nullable=True),
            sa.Column("is_active", sa.Boolean(), server_default=sa.text("true")),
            sa.Column("is_deleted", sa.Boolean(), server_default=sa.text("false")),
            sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("deleted_by", sa.String(100), nullable=True),
            sa.Column("version", sa.Integer(), server_default="1"),
            sa.Column("revision_code", sa.String(50), nullable=False),
            sa.Column("title", sa.String(180), nullable=False),
            sa.Column("target_scope", sa.String(30), nullable=False, server_default="CATEGORY"),
            sa.Column("scope_value", sa.String(120), nullable=True),
            sa.Column("old_gst_rate", sa.Numeric(6, 2), nullable=True),
            sa.Column("new_gst_rate", sa.Numeric(6, 2), nullable=False),
            sa.Column("new_cess_rate", sa.Numeric(6, 2), nullable=False, server_default="0.00"),
            sa.Column("new_purchase_tax_rate", sa.Numeric(6, 2), nullable=True),
            sa.Column("effective_date", sa.Date(), nullable=False),
            sa.Column("applied_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("applied_by", sa.String(100), nullable=True),
            sa.Column("status", sa.String(20), nullable=False, server_default="SCHEDULED"),
            sa.Column("affected_count", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("notes", sa.Text(), nullable=True),
        )
        op.create_index("idx_tax_rev_comp_status", "tax_rate_revisions", ["company_id", "status"])
        op.create_index("idx_tax_rev_eff_date", "tax_rate_revisions", ["effective_date"])


def downgrade_tenant_tax_management(bind: sa.Connection) -> None:
    tables = set(sa.inspect(bind).get_table_names())
    if "tax_rate_revisions" in tables:
        op.drop_table("tax_rate_revisions")
    if "hsn_classification_rules" in tables:
        op.drop_table("hsn_classification_rules")

    if "item_tax_profiles" in tables:
        tcols = {c["name"] for c in sa.inspect(bind).get_columns("item_tax_profiles")}
        for col in ("itc_eligibility", "cess_rate"):
            if col in tcols:
                op.drop_column("item_tax_profiles", col)

    if "products" in tables:
        pcols = {c["name"] for c in sa.inspect(bind).get_columns("products")}
        for col in ("tax_exempt", "itc_eligibility", "purchase_tax_rate", "tax_inclusive", "cess_rate"):
            if col in pcols:
                op.drop_column("products", col)
