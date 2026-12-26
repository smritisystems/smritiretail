"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah <AITDL-Architect>
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 1.0.0
Created      : 2026-12-26
Modified     : 2026-12-26
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Domain Utility — Cost Price Masking Cipher & Role Redaction (Track 1D)
"""

from __future__ import annotations

from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from typing import Any, Optional

from sqlalchemy.ext.asyncio import AsyncSession

DEFAULT_COST_MASK_CIPHER = "ABCDEFGHIJ"

PRIVILEGED_COST_ROLES = frozenset({
    "SYSADMIN",
    "ADMIN",
    "MANAGER",
    "STORE_MANAGER",
    "INVENTORY_MANAGER",
    "PURCHASE_EXECUTIVE",
    "ACCOUNTANT",
    "AUDITOR",
})


def extract_caller_role(current_user: Any) -> str:
    """Normalizes role string from JWT payload dict or User ORM model."""
    if isinstance(current_user, dict):
        raw = current_user.get("role", "CASHIER")
    else:
        raw = getattr(current_user, "role", "CASHIER")
        if hasattr(raw, "value"):
            raw = raw.value
    return str(raw or "CASHIER").strip().upper()


def can_view_raw_cost(role: Optional[str]) -> bool:
    """
    Fail-closed check determining whether caller role is permitted to view raw
    monetary cost prices (cost_price / buying_price).
    CASHIER, SALES_EXECUTIVE, VIEWER, REPORT_USER, and unknown roles return False.
    """
    norm = str(role or "").strip().upper()
    return norm in PRIVILEGED_COST_ROLES


def validate_cost_mask_cipher(cipher: Optional[str]) -> str:
    """
    Validates POLICY_COST_MASK_CIPHER: must be exactly 10 unique non-whitespace
    characters mapping digits 0..9 cleanly without ambiguity.
    """
    if cipher is None:
        raise ValueError("POLICY_COST_MASK_CIPHER must not be empty.")
    cleaned = str(cipher).strip()
    if len(cleaned) != 10:
        raise ValueError(
            f"POLICY_COST_MASK_CIPHER must be exactly 10 characters (got {len(cleaned)})."
        )
    if any(ch.isspace() for ch in cleaned):
        raise ValueError("POLICY_COST_MASK_CIPHER cannot contain whitespace characters.")
    if len(set(cleaned)) != 10:
        raise ValueError("POLICY_COST_MASK_CIPHER must contain 10 unique characters.")
    return cleaned


def encode_cost_price(
    cost: Decimal | float | int | str | None,
    cipher: str = DEFAULT_COST_MASK_CIPHER,
) -> Optional[str]:
    """
    Encodes a numeric cost into the tenant's 10-character substitution cipher (0..9).
    Whole numbers omit trailing .00 (e.g. 1250.00 -> 'BCFA'); fractional amounts preserve '.'
    without exposing any plain digits (e.g. 125.50 -> 'BCF.FA').
    """
    if cost is None:
        return None
    valid_cipher = validate_cost_mask_cipher(cipher)
    try:
        dec = Decimal(str(cost)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    except (InvalidOperation, TypeError, ValueError):
        return None

    if dec == dec.to_integral_value():
        num_str = str(int(dec))
    else:
        num_str = f"{dec:.2f}"

    out: list[str] = []
    for ch in num_str:
        if "0" <= ch <= "9":
            out.append(valid_cipher[int(ch)])
        else:
            out.append(ch)
    return "".join(out)


async def resolve_cost_mask_cipher(
    db: Optional[AsyncSession],
    company_id: Optional[str],
) -> str:
    """Fetches tenant POLICY_COST_MASK_CIPHER from system_parameters with safe fallback."""
    if db is None:
        return DEFAULT_COST_MASK_CIPHER
    try:
        from ..services.system_parameter import SystemParameterService

        param = await SystemParameterService.resolve_parameter(
            db,
            "PolicyCostMaskCipher",
            company_id=company_id,
        )
        if param and param.effective_value:
            return validate_cost_mask_cipher(str(param.effective_value))
    except Exception:
        pass
    return DEFAULT_COST_MASK_CIPHER


def redact_cost_fields_in_dict(
    row: dict[str, Any],
    *,
    role: Optional[str],
    cipher: str = DEFAULT_COST_MASK_CIPHER,
) -> dict[str, Any]:
    """
    Mutates and returns an item/product dictionary with raw cost fields redacted
    when caller role is not permitted to view raw monetary cost.
    Always computes masked `cost_code` when a numeric cost is available.
    """
    raw_cost = (
        row.get("cost_price")
        if row.get("cost_price") is not None
        else row.get("buying_price")
        if row.get("buying_price") is not None
        else row.get("base_cost_price")
        if row.get("base_cost_price") is not None
        else row.get("unit_cost")
    )
    if raw_cost is not None and row.get("cost_code") is None:
        encoded = encode_cost_price(raw_cost, cipher)
        if encoded is not None:
            row["cost_code"] = encoded

    if not can_view_raw_cost(role):
        for key in ("cost_price", "buying_price", "base_cost_price", "unit_cost", "cost", "landed_cost"):
            if key in row:
                row[key] = None
        row["cost_masked"] = True
    else:
        row.setdefault("cost_masked", False)

    if isinstance(row.get("variants"), list):
        for v in row["variants"]:
            if isinstance(v, dict):
                redact_cost_fields_in_dict(v, role=role, cipher=cipher)
    return row


def apply_cost_mask(
    obj: Any,
    *,
    role: Optional[str],
    cipher: str = DEFAULT_COST_MASK_CIPHER,
) -> Any:
    """
    Uniformly masks/redacts cost fields across dicts, lists, and Pydantic DTOs
    returned from item search, product resolution, barcode preview, and stock APIs.
    """
    if obj is None:
        return obj
    if isinstance(obj, list):
        return [apply_cost_mask(item, role=role, cipher=cipher) for item in obj]
    if isinstance(obj, dict):
        return redact_cost_fields_in_dict(obj, role=role, cipher=cipher)

    masked_mode = not can_view_raw_cost(role)
    raw_cost = None
    for attr in ("cost_price", "buying_price", "base_cost_price", "unit_cost"):
        val = getattr(obj, attr, None)
        if val is not None:
            raw_cost = val
            break

    if raw_cost is not None and hasattr(obj, "cost_code") and getattr(obj, "cost_code", None) is None:
        encoded = encode_cost_price(raw_cost, cipher)
        if encoded is not None:
            setattr(obj, "cost_code", encoded)

    if masked_mode:
        for attr in ("cost_price", "buying_price", "base_cost_price", "unit_cost", "cost"):
            if hasattr(obj, attr):
                try:
                    setattr(obj, attr, None)
                except Exception:
                    pass
        if hasattr(obj, "cost_masked"):
            setattr(obj, "cost_masked", True)
    else:
        if hasattr(obj, "cost_masked"):
            setattr(obj, "cost_masked", False)

    for nested_attr in ("variants", "batches", "results", "resolved_lines", "items"):
        nested_val = getattr(obj, nested_attr, None)
        if isinstance(nested_val, list):
            for entry in nested_val:
                apply_cost_mask(entry, role=role, cipher=cipher)

    prod_dict = getattr(obj, "product", None)
    if isinstance(prod_dict, dict):
        redact_cost_fields_in_dict(prod_dict, role=role, cipher=cipher)

    return obj
