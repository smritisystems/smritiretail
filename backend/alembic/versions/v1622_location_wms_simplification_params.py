"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 7.5.0
Created      : 2026-12-26
Modified     : 2026-12-26
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Tenant Database Migration — Shoper 9 Location & Simple-WMS System Parameters

Revision ID: v1622_location_wms_simplification_params
Revises: v1621_chain_stores_and_visibility_governance
# @migration_target('tenant')
"""

import uuid as _uuid
from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy import text

from alembic import context, op
from alembic.migration_contract import validate_migration_execution

revision: str = "v1622_location_wms_simplification_params"
down_revision: str | Sequence[str] | None = "v1621_chain_stores_and_visibility_governance"
branch_labels: str | Sequence[str] | None = None
depends_on = None


_PARAMS = [
    {
        "param_code": "LocationApplicable",
        "canonical_code": "SMRITI.STOCK.LOCATION.LOCATION_APPLICABLE",
        "category": "20. Batch / Grade / Location",
        "category_name": "Batch / Grade / Location",
        "description": "Enable multi-location / godown stock tracking within each branch (Shoper9 BATCH-0921-003)",
        "data_type": "Boolean",
        "mutability": "Variable",
        "profile_type": "COMMON",
        "bool_value": False,
        "text_value": "false",
        "display_order": 1,
    },
    {
        "param_code": "LocationCaption",
        "canonical_code": "SMRITI.STOCK.LOCATION.LOCATION_CAPTION",
        "category": "20. Batch / Grade / Location",
        "category_name": "Batch / Grade / Location",
        "description": (
            "Display caption for storage locations across Billing, GRN, Shifting & Stock "
            "reports (e.g. Godown, Floor, Rack)"
        ),
        "data_type": "Text",
        "mutability": "Variable",
        "profile_type": "COMMON",
        "bool_value": None,
        "text_value": "Godown",
        "display_order": 2,
    },
    {
        "param_code": "AllowCurrStockEditinShifting",
        "canonical_code": "SMRITI.STOCK.SHIFTING.ALLOW_CURR_STOCK_EDIT",
        "category": "20. Batch / Grade / Location",
        "category_name": "Batch / Grade / Location",
        "description": (
            "Allow live current-stock display and adjustment checks during Stock Shifting "
            "(Shoper9 SR3-0923-0000489)"
        ),
        "data_type": "Boolean",
        "mutability": "Variable",
        "profile_type": "COMMON",
        "bool_value": False,
        "text_value": "false",
        "display_order": 3,
    },
    {
        "param_code": "WmsAdvancedMode",
        "canonical_code": "SMRITI.STOCK.WMS.ADVANCED_MODE",
        "category": "20. Batch / Grade / Location",
        "category_name": "Batch / Grade / Location",
        "description": (
            "Show enterprise WMS tools (Wave Picking, Bin Slotting, Dock Doors, RF Terminal). "
            "Keep OFF for simple Shoper-style retail operations."
        ),
        "data_type": "Boolean",
        "mutability": "Variable",
        "profile_type": "COMMON",
        "bool_value": False,
        "text_value": "false",
        "display_order": 4,
    },
    {
        "param_code": "EnableServiceLocation",
        "canonical_code": "SMRITI.DELIVERY.ENABLE_SERVICE_LOCATION",
        "category": "22. Delivery Process",
        "category_name": "Delivery Process",
        "description": (
            "Allow cashier at billing counter to dispatch/deliver from another godown or "
            "remote location (Shoper9 REL27-0927-016)"
        ),
        "data_type": "Boolean",
        "mutability": "Variable",
        "profile_type": "COMMON",
        "bool_value": False,
        "text_value": "false",
        "display_order": 1,
    },
]


def upgrade() -> None:
    if not context.is_offline_mode():
        database = op.get_bind().execute(text("SELECT current_database()")).scalar_one()
        validate_migration_execution("tenant", database)

    conn = op.get_bind()
    inspector = sa.inspect(conn)
    if "system_parameters" not in inspector.get_table_names():
        raise RuntimeError(
            "v1622: system_parameters table not found. "
            "Ensure baseline migration has run before this migration."
        )

    cols = {c["name"] for c in inspector.get_columns("system_parameters")}
    has_canonical = "canonical_code" in cols
    has_uuid = "uuid" in cols
    has_display_order = "display_order" in cols
    has_default_value = "default_value" in cols
    use_val_cols = "val_text" in cols

    for p in _PARAMS:
        existing = conn.execute(
            text(
                "SELECT id FROM system_parameters "
                "WHERE param_code = :pc AND company_id IS NULL LIMIT 1"
            ),
            {"pc": p["param_code"]},
        ).fetchone()

        if existing:
            if has_canonical and p.get("canonical_code"):
                conn.execute(
                    text(
                        "UPDATE system_parameters SET canonical_code = :cc "
                        "WHERE param_code = :pc AND company_id IS NULL "
                        "AND (canonical_code IS NULL OR canonical_code = '')"
                    ),
                    {"cc": p["canonical_code"], "pc": p["param_code"]},
                )
            continue

        rec_id = f"SP-GLOBAL-{p['param_code']}"[:50]
        insert_data = {
            "id": rec_id,
            "pc": p["param_code"],
            "desc": p["description"],
            "cat": p["category"],
            "cat_name": p["category_name"],
            "dt": p["data_type"],
            "mut": p["mutability"],
            "pt": p["profile_type"],
            "tv": p["text_value"],
            "bv": p["bool_value"],
        }
        col_names = [
            "id", "company_id", "branch_id", "param_code",
            "description", "category", "category_name", "data_type",
            "mutability", "profile_type", "scope_level", "terminal_id", "is_locked",
        ]
        val_placeholders = [
            ":id", "NULL", "NULL", ":pc",
            ":desc", ":cat", ":cat_name", ":dt",
            ":mut", ":pt", "'GLOBAL'", "'COMMON'", "FALSE",
        ]

        if has_uuid:
            col_names.append("uuid")
            val_placeholders.append(":uuid")
            insert_data["uuid"] = str(_uuid.uuid4())

        if has_canonical and p.get("canonical_code"):
            col_names.append("canonical_code")
            val_placeholders.append(":cc")
            insert_data["cc"] = p["canonical_code"]

        if has_display_order:
            col_names.append("display_order")
            val_placeholders.append(":dorder")
            insert_data["dorder"] = int(p.get("display_order", 0))

        if has_default_value:
            col_names.append("default_value")
            val_placeholders.append(":defval")
            insert_data["defval"] = p["text_value"]

        if use_val_cols:
            col_names.extend(["val_text", "val_boolean", "val_integer", "val_decimal"])
            val_placeholders.extend([":tv", ":bv", "NULL", "NULL"])
        else:
            col_names.extend(["text_value", "bool_value", "integer_value", "decimal_value"])
            val_placeholders.extend([":tv", ":bv", "NULL", "NULL"])

        conn.execute(
            text(
                f"INSERT INTO system_parameters ({', '.join(col_names)}) "
                f"VALUES ({', '.join(val_placeholders)})"
            ),
            insert_data,
        )


def downgrade() -> None:
    if not context.is_offline_mode():
        database = op.get_bind().execute(text("SELECT current_database()")).scalar_one()
        validate_migration_execution("tenant", database)

    conn = op.get_bind()
    param_codes = [p["param_code"] for p in _PARAMS]
    conn.execute(
        text(
            "DELETE FROM system_parameters "
            "WHERE param_code = ANY(:codes) AND company_id IS NULL"
        ),
        {"codes": param_codes},
    )
