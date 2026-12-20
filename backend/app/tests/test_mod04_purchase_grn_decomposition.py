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
Target Test  : MOD-04 Purchase & GRN Decomposition Characterization Suite
"""

from decimal import Decimal
from pathlib import Path
from unittest.mock import AsyncMock

import pytest

from app.api.deps import TenantContext
from app.api.v1 import purchase as purchase_router_module
from app.services.purchase import PurchaseService
from app.services.purchase_billing_mixin import PurchaseBillingMixin
from app.services.purchase_router_svc import (
    PurchaseRouterService,
    approval_reasons_fallback,
    cancel_reasons_fallback,
)
from app.services.purchase_supplier_mixin import PurchaseSupplierMixin


def test_purchase_router_has_no_direct_orm_calls():
    router_path = Path(__file__).resolve().parents[1] / "api" / "v1" / "purchase.py"
    source = router_path.read_text(encoding="utf-8")
    for token in ("db.execute(", "db.scalar(", "db.add(", "db.commit(", "select(", "func."):
        assert token not in source, f"Unexpected ORM call '{token}' in api/v1/purchase.py"


def test_purchase_service_inherits_billing_and_supplier_mixins():
    assert issubclass(PurchaseService, PurchaseBillingMixin)
    assert issubclass(PurchaseService, PurchaseSupplierMixin)
    for method_name in (
        "create_debit_note",
        "cancel_debit_note",
        "create_purchase_bill",
        "cancel_purchase_bill",
        "list_purchase_bills",
        "get_purchase_bill",
        "create_supplier",
        "list_suppliers",
        "get_supplier",
        "update_supplier",
        "delete_supplier",
        "get_outstanding_suppliers",
        "get_pending_delivery_pos",
        "get_supplier_default_rate",
    ):
        assert hasattr(PurchaseService, method_name), f"Missing PurchaseService method {method_name}"

    paths = {(r.path, tuple(sorted(r.methods or []))) for r in purchase_router_module.router.routes}
    for expected in (
        ("/orders/", ("GET",)),
        ("/orders/{order_id}", ("GET",)),
        ("/inward-cost-types", ("GET",)),
        ("/landed-cost/preview", ("POST",)),
        ("/receipts/{receipt_id}/cost-components", ("GET",)),
        ("/receipts/{receipt_id}/landed-cost/breakdown/{item_id}", ("GET",)),
        ("/validate-po-submit", ("POST",)),
        ("/evaluate-vendor-change", ("POST",)),
        ("/approval-reasons", ("GET",)),
        ("/cancel-reasons", ("GET",)),
        ("/3way-matching/commit", ("POST",)),
    ):
        assert expected in paths, f"Missing expected route {expected}"


def test_grn_frontend_circular_import_removed():
    root = Path(__file__).resolve().parents[3] / "src" / "components" / "purchase"
    cards_src = (root / "GrnMobileReceivingCards.tsx").read_text(encoding="utf-8")
    receipt_src = (root / "GrnReceiptTab.tsx").read_text(encoding="utf-8")
    manual_alloc_src = (root / "manualAllocation.ts").read_text(encoding="utf-8")

    assert "./GrnReceiptTab" not in cards_src
    assert "./grnTypes.ts" in cards_src
    assert "./grnTypes.ts" in receipt_src
    assert "GrnLineRow" in receipt_src
    assert 'from "./types/inwardCost.ts"' in manual_alloc_src


@pytest.mark.asyncio
async def test_purchase_router_service_preview_and_reasons_fallback():
    preview = PurchaseRouterService.preview_landed_cost_allocation({
        "allocation_method": "VALUE",
        "cost_components": [
            {"component_type": "FREIGHT", "amount": 100, "is_capitalizable": True, "itc_eligible": True},
            {"component_type": "HANDLING", "amount": 50, "tax_amount": 9, "is_capitalizable": True, "itc_eligible": False},
        ],
        "items": [
            {"product_id": "p1", "sku": "SKU-1", "product_name": "Shoe A", "quantity": 2, "rate": 500},
            {"product_id": "p2", "sku": "SKU-2", "product_name": "Shoe B", "quantity": 1, "rate": 1000},
        ],
    })
    assert preview.total_component_amount == Decimal("159.00")
    assert preview.total_addon_cost == Decimal("159.00")
    assert len(preview.lines) == 2

    db = AsyncMock()
    db.execute.side_effect = RuntimeError("db unavailable")
    svc = PurchaseRouterService(db, TenantContext(company_id="COMP-001", branch_id="MAIN"))
    approval_reasons = await svc.list_master_reasons("PO_CROSS_VENDOR_REASON", approval_reasons_fallback())
    cancel_reasons = await svc.list_master_reasons("PO_CANCEL_REASON", cancel_reasons_fallback())
    assert len(approval_reasons) == 10
    assert len(cancel_reasons) == 8
