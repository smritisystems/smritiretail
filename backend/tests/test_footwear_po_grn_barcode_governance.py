"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 6.99.34
Created      : 2026-12-08
Modified     : 2026-12-08
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Internal

Verification suite for the 5 Footwear PO -> Work Order -> GRN -> Barcode requirements:
  1. Strict Item Master lockdown (no provisional articles/fields in PO).
  2. Per-size qty & cost (GST-Exclusive: 500 + GST @5% = 525).
  3. Pre-GRN barcode assignment blocked on PO; atomic assignment on GRN post.
  4. Pre-GRN label printing blocked; post-GRN printing scoped to GRN items & qty.
"""

from __future__ import annotations

from decimal import Decimal
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from fastapi import HTTPException

from app.models.item_master import ItemBarcode
from app.models.purchase import PurchaseOrder, PurchaseReceipt, PurchaseReceiptItem
from app.schemas.purchase import PurchaseOrderCreate, PurchaseOrderItemBarcodeRequest, PurchaseOrderItemCreate
from app.services.grn_barcode_print_guard import enforce_grn_print_authorization
from app.services.purchase import PurchaseService


def _scalar_result(*, first=None, all_items=None):
    res = MagicMock()
    scalars = MagicMock()
    scalars.first.return_value = first
    scalars.all.return_value = list(all_items or ([] if first is None else [first]))
    res.scalars.return_value = scalars
    return res


def _rows_result(rows=None):
    res = MagicMock()
    res.all.return_value = list(rows or [])
    return res


def _purchase_service():
    db = AsyncMock()
    db.add = MagicMock()
    db.add_all = MagicMock()
    db.flush = AsyncMock()
    db.commit = AsyncMock()
    db.rollback = AsyncMock()
    tenant = SimpleNamespace(company_id="COMP-001", branch_id="BR-001", user_id="mgr-1")
    return PurchaseService(db, tenant)


@pytest.mark.asyncio
async def test_req1_strict_item_master_blocks_provisional_article_on_po():
    svc = _purchase_service()
    svc._get_supplier = AsyncMock(return_value=SimpleNamespace(id="SUP-1"))
    svc._validate_receiving_warehouse = AsyncMock(return_value="WH-1")

    req = PurchaseOrderCreate(
        supplier_id="SUP-1",
        warehouse_id="WH-1",
        items=[
            PurchaseOrderItemCreate(
                code="NEW-ART-99",
                name="New Unregistered Shoe",
                is_new_article=True,
                quantity=Decimal("10"),
                cost_price=Decimal("500.00"),
                gst_rate=Decimal("5.00"),
            )
        ],
    )

    with pytest.raises(HTTPException) as exc_info:
        await svc.create_purchase_order(req, strict_item_master_only=True, cost_tax_mode="EXCLUSIVE")

    assert exc_info.value.status_code == 422
    assert exc_info.value.detail["code"] == "SMRITI-PO-ITEM-MASTER-ONLY"


@pytest.mark.asyncio
async def test_req2_sizewise_cost_is_exclusive_of_gst():
    svc = _purchase_service()
    svc._get_supplier = AsyncMock(return_value=SimpleNamespace(id="SUP-1"))
    svc._validate_receiving_warehouse = AsyncMock(return_value="WH-1")
    svc.get_next_order_number = AsyncMock(return_value={"next_order_no": "PO-26-0001"})

    prod_36 = SimpleNamespace(id="p-36", code="WALK-101-BLK-36", name="Walk 101 36", item_id="itm-1", item_variant_id="var-36")
    prod_37 = SimpleNamespace(id="p-37", code="WALK-101-BLK-37", name="Walk 101 37", item_id="itm-1", item_variant_id="var-37")

    svc.db.get = AsyncMock(side_effect=lambda model, key: prod_36 if key == "p-36" else prod_37)

    added_orders = []
    added_items = []
    svc.db.add = MagicMock(side_effect=lambda obj: added_orders.append(obj) if isinstance(obj, PurchaseOrder) else None)
    svc.db.add_all = MagicMock(side_effect=lambda items: added_items.extend(items))
    svc.db.refresh = AsyncMock()

    req = PurchaseOrderCreate(
        supplier_id="SUP-1",
        warehouse_id="WH-1",
        items=[
            PurchaseOrderItemCreate(product_id="p-36", variant_id="var-36", code="WALK-101-BLK-36", name="Walk 101 36", quantity=Decimal("10"), cost_price=Decimal("500.00"), gst_rate=Decimal("5.00")),
            PurchaseOrderItemCreate(product_id="p-37", variant_id="var-37", code="WALK-101-BLK-37", name="Walk 101 37", quantity=Decimal("10"), cost_price=Decimal("550.00"), gst_rate=Decimal("5.00")),
        ],
    )

    val_res_36 = SimpleNamespace(success=True, product_id="p-36", variant_id="var-36", item_id="itm-1", sku="WALK-101-BLK-36", name="Walk 101 36", category="Footwear", hsn_code="6404", selling_price=Decimal("999"), barcode=None)
    val_res_37 = SimpleNamespace(success=True, product_id="p-37", variant_id="var-37", item_id="itm-1", sku="WALK-101-BLK-37", name="Walk 101 37", category="Footwear", hsn_code="6404", selling_price=Decimal("999"), barcode=None)

    with (
        patch("app.services.purchase.IdentityEngine.allocate_internal", AsyncMock(return_value=("po-id-1", "ID-1"))),
        patch("app.services.product_resolution_service.ProductResolutionService.validate_line", AsyncMock(side_effect=[val_res_36, val_res_37])),
    ):
        await svc.create_purchase_order(req, strict_item_master_only=True, cost_tax_mode="EXCLUSIVE")

    assert len(added_items) == 2
    assert added_items[0].cost_price == Decimal("500.00")
    assert added_items[0].tax_amount == Decimal("250.00")
    assert added_items[0].line_total == Decimal("5250.00")
    assert added_items[1].cost_price == Decimal("550.00")
    assert added_items[1].tax_amount == Decimal("275.00")
    assert added_items[1].line_total == Decimal("5775.00")
    assert added_orders[0].rule_snapshots["cost_tax_mode"] == "EXCLUSIVE"
    assert added_orders[0].subtotal == Decimal("10500.00")
    assert added_orders[0].tax_total == Decimal("525.00")
    assert added_orders[0].grand_total == Decimal("11025.00")


@pytest.mark.asyncio
async def test_req3_pre_grn_po_barcode_blocked_and_grn_post_assigns_pool_code():
    svc = _purchase_service()

    with pytest.raises(HTTPException) as exc_info:
        await svc.assign_purchase_order_item_barcode(
            "po-1",
            "line-1",
            PurchaseOrderItemBarcodeRequest(source="INTERNAL"),
            enforce_grn_only=True,
        )
    assert exc_info.value.status_code == 409
    assert exc_info.value.detail["code"] == "SMRITI-BARCODE-PRE-GRN"

    # First GRN post assigns UNASSIGNED pool code
    receipt = PurchaseReceipt(id="grn-1", receipt_no="GRN/26-27/0001", supplier_id="SUP-1", warehouse_id="WH-1", status="RECEIVED")
    product = SimpleNamespace(id="p-36", item_id="itm-1", item_variant_id="var-36", barcode=None)
    variant = SimpleNamespace(id="var-36", item_id="itm-1", variant_sku="WALK-101-BLK-36")
    pool_bc = ItemBarcode(id="bc-pool-1", company_id="COMP-001", barcode="8904551999011", barcode_normalized="8904551999011", barcode_type="EAN13", status="UNASSIGNED", is_primary=False, item_id=None, variant_id=None)

    gi = PurchaseReceiptItem(id="gi-1", receipt_id="grn-1", product_id="p-36", item_id="itm-1", variant_id="var-36", code="WALK-101-BLK-36", name="Walk 101 36", quantity_received=Decimal("10"), cost_price=Decimal("500"), gst_rate=Decimal("5"), tax_amount=Decimal("250"), line_total=Decimal("5250"))

    svc.db.get = AsyncMock(return_value=product)
    svc.db.execute = AsyncMock(side_effect=[
        _scalar_result(first=variant),
        _scalar_result(first=None),
        _scalar_result(first=pool_bc),
    ])

    await svc._assign_barcodes_on_grn_post(
        receipt=receipt,
        item_rows=[gi],
        req_items=[SimpleNamespace(barcode=None)],
        allocation_mode="POOL_FIRST",
        assigned_by="mgr-1",
    )

    assert pool_bc.status == "ASSIGNED"
    assert pool_bc.variant_id == "var-36"
    assert pool_bc.is_primary is True
    assert gi.barcode == "8904551999011"
    assert product.barcode == "8904551999011"

    # Repeat/partial GRN #2 reuses existing primary barcode without consuming another pool code
    gi2 = PurchaseReceiptItem(id="gi-2", receipt_id="grn-2", product_id="p-36", item_id="itm-1", variant_id="var-36", code="WALK-101-BLK-36", name="Walk 101 36", quantity_received=Decimal("5"), cost_price=Decimal("500"), gst_rate=Decimal("5"), tax_amount=Decimal("125"), line_total=Decimal("2625"))
    svc.db.execute = AsyncMock(side_effect=[
        _scalar_result(first=variant),
        _scalar_result(first=pool_bc),
    ])
    await svc._assign_barcodes_on_grn_post(
        receipt=PurchaseReceipt(id="grn-2", receipt_no="GRN/26-27/0002", supplier_id="SUP-1", warehouse_id="WH-1", status="RECEIVED"),
        item_rows=[gi2],
        req_items=[SimpleNamespace(barcode=None)],
        allocation_mode="POOL_FIRST",
        assigned_by="mgr-1",
    )
    assert gi2.barcode == "8904551999011"


@pytest.mark.asyncio
async def test_req4_barcode_label_printing_requires_posted_grn_and_enforces_qty_cap():
    db = AsyncMock()
    tenant = SimpleNamespace(company_id="COMP-001", branch_id="BR-001")
    operator = SimpleNamespace(username="op1", role="PURCHASE_EXECUTIVE")
    manager = SimpleNamespace(username="mgr1", role="MANAGER")

    policy = SimpleNamespace(enforce_grn_only_label_printing=True, allow_grn_label_reprint_with_approval=True)

    with patch("app.services.grn_barcode_print_guard.POPolicyConfigService") as MockPolicySvc:
        MockPolicySvc.return_value.get_policy = AsyncMock(return_value=policy)

        # 1. Pre-GRN source blocked
        with pytest.raises(HTTPException) as exc1:
            await enforce_grn_print_authorization(
                db, tenant, operator, source_type="PURCHASE", grn_id=None, reprint_reason=None, items=[{"code": "WALK-101-BLK-36", "qty": 1}]
            )
        assert exc1.value.status_code == 403
        assert exc1.value.detail["code"] == "SMRITI-PRINT-GRN-REQUIRED"

        # 2. Unposted/Pending GRN blocked
        pending_grn = PurchaseReceipt(id="grn-p", receipt_no="GRN/DRAFT/1", status="PENDING")
        db.execute = AsyncMock(return_value=_scalar_result(first=pending_grn))
        with pytest.raises(HTTPException) as exc2:
            await enforce_grn_print_authorization(
                db, tenant, operator, source_type="GRN", grn_id="grn-p", reprint_reason=None, items=[{"code": "WALK-101-BLK-36", "qty": 1}]
            )
        assert exc2.value.status_code == 409
        assert exc2.value.detail["code"] == "SMRITI-PRINT-GRN-NOT-POSTED"

        # 3. Posted GRN allows printing up to accepted_qty, blocks over-printing without Manager reprint reason
        posted_grn = PurchaseReceipt(id="grn-1", receipt_no="GRN/26-27/0001", status="RECEIVED")
        gi = PurchaseReceiptItem(id="gi-1", receipt_id="grn-1", product_id="p-36", variant_id="var-36", code="WALK-101-BLK-36", barcode="8904551999011", quantity_received=Decimal("10"))
        gs1_bc = ItemBarcode(id="bc-gs1-1", company_id="COMP-001", barcode="8904551999011", variant_id="var-36", item_id="itm-1", classification_code="GS1", is_primary=True)
        db.get = AsyncMock(return_value=None)
        db.execute = AsyncMock(side_effect=[
            _scalar_result(first=posted_grn),
            _scalar_result(all_items=[gi]),
            _scalar_result(all_items=[SimpleNamespace(id="p-36", code="WALK-101-BLK-36", barcode="8904551999011", item_variant_id="var-36")]),
            _scalar_result(all_items=[]),
            _rows_result(rows=[("gi-1", 8)]),
            _scalar_result(first=gs1_bc),
        ])
        with pytest.raises(HTTPException) as exc3:
            await enforce_grn_print_authorization(
                db, tenant, operator, source_type="GRN", grn_id="grn-1", reprint_reason=None, items=[{"grn_item_id": "gi-1", "code": "WALK-101-BLK-36", "qty": 5}]
            )
        assert exc3.value.status_code == 409
        assert exc3.value.detail["code"] == "SMRITI-PRINT-QTY-EXCEEDED"

        # 4. Remaining qty (2) succeeds
        db.execute = AsyncMock(side_effect=[
            _scalar_result(first=posted_grn),
            _scalar_result(all_items=[gi]),
            _scalar_result(all_items=[SimpleNamespace(id="p-36", code="WALK-101-BLK-36", barcode="8904551999011", item_variant_id="var-36")]),
            _scalar_result(all_items=[]),
            _rows_result(rows=[("gi-1", 8)]),
            _scalar_result(first=gs1_bc),
        ])
        auth_map = await enforce_grn_print_authorization(
            db, tenant, operator, source_type="GRN", grn_id="grn-1", reprint_reason=None, items=[{"grn_item_id": "gi-1", "code": "WALK-101-BLK-36", "qty": 2}]
        )
        assert auth_map[0]["barcode"] == "8904551999011"
        assert auth_map[0]["grn_item_id"] == "gi-1"

        # 5. Manager reprint with explicit reason succeeds even above remaining qty
        db.execute = AsyncMock(side_effect=[
            _scalar_result(first=posted_grn),
            _scalar_result(all_items=[gi]),
            _scalar_result(all_items=[SimpleNamespace(id="p-36", code="WALK-101-BLK-36", barcode="8904551999011", item_variant_id="var-36")]),
            _scalar_result(all_items=[]),
            _rows_result(rows=[("gi-1", 10)]),
            _scalar_result(first=gs1_bc),
        ])
        reprint_map = await enforce_grn_print_authorization(
            db, tenant, manager, source_type="GRN", grn_id="grn-1", reprint_reason="Damaged box stickers", items=[{"grn_item_id": "gi-1", "code": "WALK-101-BLK-36", "qty": 2}]
        )
        assert reprint_map[0]["reprint_reason"] == "Damaged box stickers"
