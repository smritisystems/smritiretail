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
Classification: Internal — Duties & Taxes Parity Tests (Schema, ITC, Revisions & Ownership)
"""

import sys
from datetime import date
from decimal import Decimal
from pathlib import Path

workspace_root = Path(__file__).resolve().parents[2]
backend_dir = workspace_root / "backend"
for p in [str(workspace_root), str(backend_dir)]:
    if p not in sys.path:
        sys.path.insert(0, p)

from app.api.v1.tax_management import (
    HsnRuleCreateRequest,
    TaxRevisionCreateRequest,
    TaxSlabCreateRequest,
    _VALID_ITC,
)
from app.db.ownership import TABLE_OWNERSHIP, TableOwner
from app.schemas.inventory import ProductUpdate


def test_product_update_persists_full_tax_fields_and_tax_rate_alias():
    """Verify ProductUpdate accepts cess_rate, tax_inclusive, purchase_tax_rate, itc_eligibility, tax_exempt, and tax_rate alias."""
    payload = ProductUpdate(
        hsn_code="2202.1010",
        tax_rate=Decimal("28"),  # type: ignore[call-arg]
        cess_rate=Decimal("12.00"),
        tax_inclusive=False,
        purchase_tax_rate=Decimal("28.00"),
        itc_eligibility="INELIGIBLE_17_5",
        tax_exempt=False,
    )
    assert payload.hsn_code == "2202.1010"
    assert payload.gst_percentage == Decimal("28")
    assert payload.cess_rate == Decimal("12.00")
    assert payload.tax_inclusive is False
    assert payload.purchase_tax_rate == Decimal("28.00")
    assert payload.itc_eligibility == "INELIGIBLE_17_5"
    assert payload.tax_exempt is False


def test_tax_management_models_registered_as_tenant_owned():
    """Verify hsn_classification_rules and tax_rate_revisions belong strictly to TENANT DBs."""
    assert TABLE_OWNERSHIP["hsn_classification_rules"] == TableOwner.TENANT
    assert TABLE_OWNERSHIP["tax_rate_revisions"] == TableOwner.TENANT
    assert TABLE_OWNERSHIP["item_tax_profiles"] == TableOwner.TENANT
    assert TABLE_OWNERSHIP["tax_references_ref"] == TableOwner.SHARED_REFERENCE
    assert TABLE_OWNERSHIP["hsn_sac_codes_ref"] == TableOwner.SHARED_REFERENCE


def test_tax_management_request_schemas():
    """Validate slab, HSN rule, and tax revision request contracts."""
    assert {"ELIGIBLE", "CAPITAL_GOODS", "INELIGIBLE_17_5", "EXEMPT_RCM"}.issubset(_VALID_ITC)

    slab = TaxSlabCreateRequest(code="GST_40", name="GST 40%", rate=Decimal("40.00"))
    assert slab.rate == Decimal("40.00")

    rule = HsnRuleCreateRequest(
        rule_name="Sports Footwear <= 2500",
        category="Footwear",
        hsn_code="64041190",
        gst_rate=Decimal("5.00"),
        cess_rate=Decimal("0.00"),
    )
    assert rule.itc_eligibility == "ELIGIBLE"

    rev = TaxRevisionCreateRequest(
        title="Apparel Slab Transition",
        target_scope="CATEGORY",
        scope_value="Apparel",
        old_gst_rate=Decimal("12.00"),
        new_gst_rate=Decimal("5.00"),
        effective_date=date(2026, 12, 31),
    )
    assert rev.target_scope == "CATEGORY"
