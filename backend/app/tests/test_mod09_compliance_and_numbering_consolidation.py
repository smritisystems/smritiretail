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
Classification: Internal — MOD-09 Consolidation Characterization Tests
"""

import ast
import asyncio
from pathlib import Path
from unittest.mock import AsyncMock

import pytest
from fastapi import HTTPException

from app.api.deps import TenantContext
from app.compliance.services.ewaybill_service import EWayBillService as CanonicalEWayBillService
from app.services.eway_bill_service import (
    EWayBillService as LegacyAliasEWayBillService,
    VALID_GST_STATE_CODES,
    compute_gstin_checksum,
    is_valid_gstin_checksum,
)
from app.services.numbering import NumberingService
from app.services.numbering_contract import (
    DOCUMENT_TYPE_ALIASES,
    assemble_doc_no,
    resolve_document_type_aliases,
    validate_gst_rule_46b,
)


BACKEND_SERVICES_DIR = Path(__file__).resolve().parent.parent / "services"


def _imported_service_modules(py_path: Path) -> list[str]:
    tree = ast.parse(py_path.read_text(encoding="utf-8"))
    modules: list[str] = []
    for node in ast.walk(tree):
        if isinstance(node, ast.ImportFrom):
            mod = node.module or ""
            # Only look at sibling services imports (e.g., `from .numbering import ...` where level=1,
            # or `from app.services.numbering import ...`), never `..models.numbering`.
            if (node.level == 1 and mod) or "services." in mod:
                modules.append(mod)
        elif isinstance(node, ast.Import):
            for alias in node.names:
                modules.append(alias.name)
    return modules


def test_documents_engine_and_numbering_have_no_circular_import():
    doc_engine_imports = _imported_service_modules(BACKEND_SERVICES_DIR / "documents_engine.py")
    numbering_imports = _imported_service_modules(BACKEND_SERVICES_DIR / "numbering.py")

    assert all(m != "numbering" and not m.endswith(".numbering") for m in doc_engine_imports)
    assert all(m != "documents_engine" and not m.endswith(".documents_engine") for m in numbering_imports)
    assert any("numbering_contract" in m for m in doc_engine_imports)
    assert any("numbering_contract" in m for m in numbering_imports)


def test_numbering_contract_primitives_and_alias_parity():
    assert assemble_doc_no("TT", "251", "", "2026-2027", "PREFIX_YEAR_SEP_NUM") == "TT/2026-2027/251"
    assert (
        NumberingService._assemble_doc_no("TT", "251", "", "2026-2027", "PREFIX_YEAR_SEP_NUM")
        == "TT/2026-2027/251"
    )
    assert NumberingService.validate_gst_rule_46b("TT/", "0001") == validate_gst_rule_46b("TT/", "0001")
    aliases = resolve_document_type_aliases("Retail Invoice")
    assert "SALES_INVOICE" in aliases
    assert "SALES_CASH" in DOCUMENT_TYPE_ALIASES


def test_ewaybill_service_is_single_canonical_class_with_unified_api():
    assert CanonicalEWayBillService is LegacyAliasEWayBillService

    expected_methods = (
        "requires_eway_bill",
        "generate_ewaybill",
        "cancel_ewaybill",
        "generate_transfer_eway_bill_payload",
        "generate_delivery_challan",
        "generate_invoice_eway_bill_payload",
    )
    for attr in expected_methods:
        assert hasattr(CanonicalEWayBillService, attr), f"Missing consolidated method: {attr}"

    # Constructor backwards-compatibility with both tenant_ctx and tenant keyword/positional forms
    db = AsyncMock()
    tenant = TenantContext(company_id="COMP-001", branch_id="MAIN")
    svc_positional = CanonicalEWayBillService(db, tenant)
    svc_legacy_kw = CanonicalEWayBillService(db=db, tenant=tenant)
    assert svc_positional.tenant_ctx is tenant
    assert svc_positional.tenant is tenant
    assert svc_legacy_kw.tenant_ctx is tenant
    assert "27" in VALID_GST_STATE_CODES
    assert is_valid_gstin_checksum(f"27AABCU9603R1Z{compute_gstin_checksum('27AABCU9603R1Z')}") is True


def test_generate_invoice_eway_bill_payload_accepts_require_complete_data_and_validates():
    db = AsyncMock()
    tenant = TenantContext(company_id="COMP-001", branch_id="MAIN")
    svc = CanonicalEWayBillService(db=db, tenant_ctx=tenant)

    with pytest.raises(HTTPException) as exc_info:
        asyncio.run(
            svc.generate_invoice_eway_bill_payload(
                invoice_id="inv-1",
                trans_distance_km=50,
                trans_mode="1",
                vehicle_no=None,
                require_complete_data=True,
            )
        )
    assert exc_info.value.status_code == 422
    assert "vehicle number" in str(exc_info.value.detail).lower()
