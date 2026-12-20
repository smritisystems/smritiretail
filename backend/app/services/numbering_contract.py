"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 7.2.0
Created      : 2026-12-20
Modified     : 2026-12-20
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Internal
@SmritiCapability(entity="numbering", capability="numbering.contract", role="ADAPTER", canonicalOwner="backend/app/services/numbering.py")
"""

import re
from typing import Any, Dict, List, Optional


DOCUMENT_TYPE_ALIASES: Dict[str, List[str]] = {
    "SALES_INVOICE": [
        "SALES_INVOICE", "RETAIL INVOICE", "RETAIL_INVOICE", "TAX INVOICE", "TAX_INVOICE",
        "STANDARD_SALES", "STANDARD_SALES_INVOICE", "INVOICE", "SALES_CASH"
    ],
    "SALES_CASH": [
        "SALES_CASH", "CASH", "RETAIL INVOICE", "RETAIL_INVOICE", "SALES_INVOICE"
    ],
    "SALES_CREDIT": [
        "SALES_CREDIT", "CREDIT", "TAX INVOICE", "TAX_INVOICE", "SALES_INVOICE"
    ],
    "PURCHASE_ORDER": [
        "PURCHASE_ORDER", "PURCHASE ORDER", "PO"
    ],
    "GOODS_RECEIPT_NOTE": [
        "GOODS_RECEIPT_NOTE", "GOODS RECEIPT", "GOODS_RECEIPT", "GRN", "PURCHASE_RECEIPT"
    ],
    "SALES_RETURN": [
        "SALES_RETURN", "SALES RETURN", "RETURN", "CREDIT NOTE", "CREDIT_NOTE"
    ],
    "SALES_ORDER": [
        "SALES_ORDER", "SALES ORDER", "ORDER", "SO"
    ],
    "QUOTATION": [
        "QUOTATION", "QUOTE", "ESTIMATE"
    ],
    "DEBIT_NOTE": [
        "DEBIT_NOTE", "DEBIT NOTE", "DN"
    ],
    "DELIVERY_CHALLAN": [
        "DELIVERY_CHALLAN", "DELIVERY CHALLAN", "DC", "APPROVAL_DC"
    ],
    "ARTICLE": [
        "ARTICLE", "DESIGN", "SKU"
    ],
}


def resolve_document_type_aliases(doc_type: str) -> List[str]:
    """
    Returns case-insensitive set of uppercase aliases matching the queried document type.
    Handles cross-dialect queries between Shoper 9 legacy codes, studio labels, and canonical enums.
    """
    clean = doc_type.strip().upper()
    aliases = {clean}
    if clean in DOCUMENT_TYPE_ALIASES:
        for a in DOCUMENT_TYPE_ALIASES[clean]:
            aliases.add(a.upper())
    for canon, mapped in DOCUMENT_TYPE_ALIASES.items():
        if clean in [m.upper() for m in mapped]:
            aliases.add(canon.upper())
            for m in mapped:
                aliases.add(m.upper())
    return list(aliases)


def assemble_doc_no(
    prefix: str,
    num_str: str,
    suffix: str,
    financial_year: Optional[str],
    number_format: Optional[str],
) -> str:
    """
    Assembles the final document number string according to the configured
    segment arrangement. Four formats are supported:

      PREFIX_NUM_SUFFIX   (default) – {prefix}{num}{suffix}
      PREFIX_YEAR_SEP_NUM           – {prefix}{year}/{num}
      NUM_ONLY                      – {num}
      PREFIX_SEP_NUM                – {prefix}/{num}

    When number_format is None or unrecognised it falls back to
    PREFIX_NUM_SUFFIX so that all existing series continue working
    unchanged after the migration.
    """
    pfx = prefix or ""
    sfx = suffix or ""
    fy = (financial_year or "").strip()
    fmt = number_format or "PREFIX_NUM_SUFFIX"

    if fmt == "PREFIX_YEAR_SEP_NUM":
        year_part = f"/{fy}" if fy else ""
        return f"{pfx}{year_part}/{num_str}"
    elif fmt == "NUM_ONLY":
        return num_str
    elif fmt == "PREFIX_SEP_NUM":
        sep = "/" if pfx else ""
        return f"{pfx}{sep}{num_str}"
    return f"{pfx}{num_str}{sfx}"


def validate_gst_rule_46b(prefix: str, doc_no: int | str, suffix: str = "") -> Dict[str, Any]:
    """
    Validates statutory GST Rule 46(b) compliance:
    - Consecutive serial number not exceeding 16 characters
    - Permitted characters: [A-Za-z0-9/-]
    - Unique for financial year
    """
    pfx = prefix or ""
    sfx = suffix or ""
    combined = f"{pfx}{doc_no}{sfx}"
    length = len(combined)
    pattern = r"^[A-Za-z0-9/\-]+$"
    is_valid_chars = bool(re.match(pattern, combined)) if combined else True
    is_valid_len = length <= 16
    is_valid = is_valid_chars and is_valid_len
    error_msg = None
    if not is_valid_len:
        error_msg = f"Statutory GST Rule 46(b) violation: Serial number '{combined}' ({length} chars) exceeds maximum 16 characters."
    elif not is_valid_chars:
        error_msg = f"Statutory GST Rule 46(b) violation: Serial number '{combined}' contains invalid characters (only A-Z, 0-9, '/', '-' permitted)."
    return {
        "isValid": is_valid,
        "combined": combined,
        "length": length,
        "error": error_msg,
    }
