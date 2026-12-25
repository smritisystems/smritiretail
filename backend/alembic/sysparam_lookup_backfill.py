"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 7.2.0
Created      : 2026-12-25
Modified     : 2026-12-25
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Internal

Shared idempotent DDL + blueprint backfill helper for SystemParameter schema
parity (display_order, default_value, options_json) across control and tenant DBs.
"""

import json
import os
from pathlib import Path
from typing import Any, Dict, List, Optional

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB

from alembic import op

_FALLBACK_LOOKUPS: Dict[str, List[Dict[str, Any]]] = {
    "StockOutActionInBill": [
        {"value": 1, "label": "Allow Billing With Warning"},
        {"value": 2, "label": "Disallow Billing"},
        {"value": 3, "label": "Stop Bill Update"},
    ],
    "ActivateItemwiseSalesman": [
        {"value": 0, "label": "Do not activate Itemwise Salesman"},
        {"value": 1, "label": "Activate Only Itemwise Salesman"},
        {"value": 2, "label": "Activate Bill Level And Item Level Salesman"},
    ],
    "DefaultPayModeInBilling": [
        {"value": 1, "label": "Cash"},
        {"value": 2, "label": "Credit Card"},
        {"value": 3, "label": "Debit Card"},
        {"value": 4, "label": "Discount Card"},
        {"value": 5, "label": "Gift Coupon"},
        {"value": 6, "label": "Cheques"},
        {"value": 7, "label": "Advance Receipts"},
        {"value": 8, "label": "Credit Note"},
        {"value": 9, "label": "Reward Points"},
        {"value": 10, "label": "ON-ACC"},
    ],
    "CustomerInsertionsOnTheFly": [
        {"value": 1, "label": "Never Allow Insertions"},
        {"value": 2, "label": "Always allow insertions"},
        {"value": 3, "label": "Only through Max Swipe"},
        {"value": 4, "label": "Never allow Insertions But Permit entry in the customer Name field"},
    ],
    "SMSelectionCompulsary": [
        {"value": 0, "label": "No"},
        {"value": 1, "label": "Yes"},
    ],
}


def _find_blueprint_dir() -> Optional[Path]:
    candidates = [
        Path(os.environ["SDIC_REPOSITORY_ROOT"]) if os.environ.get("SDIC_REPOSITORY_ROOT") else None,
        Path("/workspace"),
        Path(__file__).resolve().parents[2],
        Path(__file__).resolve().parents[1],
        Path.cwd(),
    ]
    for candidate in candidates:
        if candidate:
            bp = candidate / "docs" / "legacy_blueprints" / "shoper9"
            if bp.exists():
                return bp
    return None


def _extract_default_str(raw_type: str, defs: Dict[str, Any]) -> Optional[str]:
    if raw_type == "B":
        return "true" if defs.get("Boolean") == "1" else "false"
    if raw_type == "I":
        try:
            return str(int(defs.get("Intg") or 0))
        except (ValueError, TypeError):
            return "0"
    if raw_type in ("S", "C"):
        curr = defs.get("Cur") if defs.get("Cur") not in (None, "") else defs.get("Sng")
        cleaned = str(curr or "").replace("$", "").replace("₹", "").strip()
        try:
            return str(float(cleaned) if cleaned else 0.0)
        except (ValueError, TypeError):
            return "0.0"
    if raw_type == "D":
        dt = defs.get("Dt") or None
        return str(dt) if dt else None
    return str(defs.get("Txt") or "")


def upgrade_system_parameter_lookups(bind: sa.Connection) -> None:
    inspector = sa.inspect(bind)
    if "system_parameters" not in set(inspector.get_table_names()):
        return

    cols = {c["name"] for c in inspector.get_columns("system_parameters")}
    if "display_order" not in cols:
        op.add_column(
            "system_parameters",
            sa.Column("display_order", sa.Integer(), nullable=False, server_default="0"),
        )
    if "default_value" not in cols:
        op.add_column(
            "system_parameters",
            sa.Column("default_value", sa.Text(), nullable=True),
        )
    if "options_json" not in cols:
        op.add_column(
            "system_parameters",
            sa.Column("options_json", JSONB(), nullable=True),
        )

    indexes = {idx["name"] for idx in inspector.get_indexes("system_parameters")}
    if "idx_sys_param_cat_order" not in indexes:
        op.create_index(
            "idx_sys_param_cat_order",
            "system_parameters",
            ["category", "display_order", "param_code"],
        )

    bp_dir = _find_blueprint_dir()
    lookups: Dict[str, List[Dict[str, Any]]] = dict(_FALLBACK_LOOKUPS)
    if bp_dir and (bp_dir / "sysparam_lookups.json").exists():
        with open(bp_dir / "sysparam_lookups.json", "r", encoding="utf-8") as f:
            raw_lookups = json.load(f).get("lookups") or {}
        for code, opts in raw_lookups.items():
            if isinstance(opts, list) and opts:
                lookups[code] = opts

    if bp_dir and (bp_dir / "parameters.json").exists():
        with open(bp_dir / "parameters.json", "r", encoding="utf-8") as f:
            params = json.load(f).get("parameters") or []
        param_rows: List[Dict[str, Any]] = []
        for p in params:
            p_code = p["paramCode"]
            raw_type = p.get("type", "T")
            retail_defs = p.get("retailDefaults") or p.get("distributorDefaults") or {}
            dist_defs = p.get("distributorDefaults") or retail_defs
            try:
                disp_order = int(p.get("displayOrder") or 0)
            except (ValueError, TypeError):
                disp_order = 0
            param_rows.append(
                {
                    "param_code": p_code,
                    "display_order": disp_order,
                    "retail_def": _extract_default_str(raw_type, retail_defs),
                    "dist_def": _extract_default_str(raw_type, dist_defs),
                }
            )
        if param_rows:
            bind.execute(
                sa.text(
                    """
                    UPDATE system_parameters
                    SET
                        display_order = CASE
                            WHEN display_order = 0 THEN :display_order
                            ELSE display_order
                        END,
                        default_value = COALESCE(
                            default_value,
                            CASE
                                WHEN UPPER(COALESCE(profile_type, 'COMMON')) = 'DISTRIBUTOR' THEN :dist_def
                                ELSE :retail_def
                            END
                        )
                    WHERE param_code = :param_code
                    """
                ),
                param_rows,
            )

    lookup_rows = [
        {"param_code": code, "opts_json": json.dumps(opts)}
        for code, opts in lookups.items()
    ]
    if lookup_rows:
        bind.execute(
            sa.text(
                """
                UPDATE system_parameters
                SET options_json = COALESCE(options_json, CAST(:opts_json AS jsonb))
                WHERE param_code = :param_code
                """
            ),
            lookup_rows,
        )


def downgrade_system_parameter_lookups(bind: sa.Connection) -> None:
    inspector = sa.inspect(bind)
    if "system_parameters" not in set(inspector.get_table_names()):
        return

    indexes = {idx["name"] for idx in inspector.get_indexes("system_parameters")}
    if "idx_sys_param_cat_order" in indexes:
        op.drop_index("idx_sys_param_cat_order", table_name="system_parameters")

    cols = {c["name"] for c in inspector.get_columns("system_parameters")}
    for col_name in ("options_json", "default_value", "display_order"):
        if col_name in cols:
            op.drop_column("system_parameters", col_name)
