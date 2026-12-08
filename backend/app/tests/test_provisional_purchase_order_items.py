from decimal import Decimal

import pytest
from fastapi import HTTPException
from sqlalchemy import func, select

from app.api.deps import TenantContext
from app.models.inventory import Product
from app.models.item_master import Item, ItemVariant
from app.models.purchase import (
    PurchaseOrder,
    PurchaseOrderItem,
    PurchaseReceipt,
    Supplier,
)
from app.models.tenant import Branch, Company
from app.models.workflow import WorkflowEvent
from app.schemas.purchase import (
    PurchaseOrderItemCreate,
    PurchaseOrderItemResponse,
    PurchaseReceiptCreate,
)
from app.services.purchase import PurchaseService


def _provisional_payload() -> dict:
    return {
        "is_new_article": True,
        "article_no": "NEW-ARTICLE-01",
        "product_name": "Sample footwear",
        "category": "Footwear",
        "brand": "Sample Brand",
        "color": "Black",
        "hsn_code": "640399",
        "mrp": "999.00",
        "uom": "Pair",
        "code": "NEW-ARTICLE-01-BLK",
        "quantity": "3",
        "cost_price": "500.00",
        "gst_rate": "5.00",
        "specifications": {"sizes": ["38", "39"]},
    }


def test_provisional_po_line_does_not_require_or_assign_catalog_product():
    request = PurchaseOrderItemCreate.model_validate(_provisional_payload())
    service = PurchaseService(None, TenantContext(company_id="COMP-TEST", branch_id="BR-TEST"))

    line = service._build_provisional_po_item(request, "PO-TEST", "BR-TEST", 1)

    assert line.product_id is None
    assert line.item_id is None
    assert line.is_new_article is True
    assert line.provisional_article_no == "NEW-ARTICLE-01"
    assert line.provisional_specs == {"sizes": ["38", "39"]}
    assert line.tax_amount == Decimal("75.00")
    assert line.line_total == Decimal("1575.00")


def test_provisional_po_line_requires_name_category_and_uom():
    payload = _provisional_payload()
    payload.pop("category")
    request = PurchaseOrderItemCreate.model_validate(payload)
    service = PurchaseService(None, TenantContext(company_id="COMP-TEST", branch_id="BR-TEST"))

    with pytest.raises(HTTPException) as exc_info:
        service._build_provisional_po_item(request, "PO-TEST", "BR-TEST", 1)

    assert exc_info.value.status_code == 422
    assert exc_info.value.detail["code"] == "PROVISIONAL_ARTICLE_ATTRIBUTES_REQUIRED"


def test_provisional_line_response_exposes_master_pending_attributes():
    line = PurchaseOrderItem(
        id="POI-TEST",
        order_id="PO-TEST",
        product_id=None,
        item_id=None,
        code="NEW-ARTICLE-01-BLK",
        name="Sample footwear",
        is_new_article=True,
        provisional_article_no="NEW-ARTICLE-01",
        provisional_category="Footwear",
        provisional_hsn_code="640399",
        provisional_mrp=Decimal("999.00"),
        provisional_uom="Pair",
        provisional_specs={"sizes": ["38", "39"]},
        quantity=Decimal("3"),
        cost_price=Decimal("500.00"),
        gst_rate=Decimal("5.00"),
        tax_amount=Decimal("75.00"),
        line_total=Decimal("1575.00"),
    )

    response = PurchaseOrderItemResponse.model_validate(line)

    assert response.product_id is None
    assert response.is_new_article is True
    assert response.article_no == "NEW-ARTICLE-01"
    assert response.category == "Footwear"
    assert response.specifications == {"sizes": ["38", "39"]}


async def _create_provisional_order(db_session, status: str):
    company_id = "COMP-PROVISIONAL-TEST"
    branch_id = "BR-PROVISIONAL-TEST"
    supplier_id = "SUP-PROVISIONAL-TEST"
    order_id = f"PO-PROVISIONAL-{status}"
    tenant = TenantContext(company_id=company_id, branch_id=branch_id)
    service = PurchaseService(db_session, tenant)

    db_session.add(
        Company(
            id=company_id,
            name="Provisional PO Test Company",
        )
    )
    await db_session.flush()
    db_session.add(
        Branch(
            id=branch_id,
            company_id=company_id,
            name="Test Branch",
            code="BR-PROVISIONAL-TEST",
        )
    )
    await db_session.flush()
    db_session.add(
        Supplier(
            id=supplier_id,
            company_id=company_id,
            branch_id=branch_id,
            name="Provisional PO Test Supplier",
            code="SUP-PROVISIONAL-TEST",
        )
    )
    await db_session.flush()
    order = PurchaseOrder(
        id=order_id,
        company_id=company_id,
        branch_id=branch_id,
        order_no=order_id,
        supplier_id=supplier_id,
        status=status,
    )
    db_session.add(order)
    await db_session.flush()

    line = service._build_provisional_po_item(
        PurchaseOrderItemCreate.model_validate(_provisional_payload()),
        order.id,
        branch_id,
        1,
    )
    db_session.add(line)
    await db_session.commit()
    return service, order, line, supplier_id


@pytest.mark.asyncio
async def test_confirm_promotes_provisional_article_and_links_po_line(db_session):
    service, order, line, _ = await _create_provisional_order(db_session, "SUBMITTED")

    assert await db_session.scalar(
        select(func.count()).select_from(Item).where(Item.item_code == "NEW-ARTICLE-01")
    ) == 0

    result = await service.confirm_purchase_order(
        order.id,
        confirmed_by="test-approver",
        allow_provisional_articles=True,
    )

    persisted_line = await db_session.get(PurchaseOrderItem, line.id)
    promoted_item = await db_session.get(Item, persisted_line.item_id)
    promoted_variant = await db_session.get(ItemVariant, persisted_line.variant_id)
    promoted_product = await db_session.get(Product, persisted_line.product_id)
    event = await db_session.scalar(
        select(WorkflowEvent).where(
            WorkflowEvent.doc_id == order.id,
            WorkflowEvent.action == "PROMOTE_NEW_ARTICLE",
        )
    )

    assert result["status"] == "CONFIRMED"
    assert persisted_line.is_new_article is False
    assert promoted_item.item_code == "NEW-ARTICLE-01"
    assert promoted_item.metadata_json["originating_purchase_order_no"] == order.order_no
    assert promoted_variant.variant_sku == "NEW-ARTICLE-01-BLK"
    assert promoted_product.item_id == promoted_item.id
    assert promoted_product.stock == 0
    assert event is not None


@pytest.mark.asyncio
async def test_confirm_rejects_existing_sku_without_partial_master_writes(db_session):
    service, order, line, _ = await _create_provisional_order(db_session, "SUBMITTED")
    db_session.add(
        Product(
            id="PRODUCT-SKU-COLLISION",
            company_id=service.tenant.company_id,
            branch_id=service.tenant.branch_id,
            code="NEW-ARTICLE-01-BLK",
            name="Existing catalog product",
            category="Footwear",
        )
    )
    await db_session.commit()

    with pytest.raises(HTTPException) as exc_info:
        await service.confirm_purchase_order(
            order.id,
            confirmed_by="test-approver",
            allow_provisional_articles=True,
        )

    assert exc_info.value.status_code == 409
    assert await db_session.scalar(
        select(func.count()).select_from(Item).where(Item.item_code == "NEW-ARTICLE-01")
    ) == 0
    assert (await db_session.get(PurchaseOrder, order.id)).status == "SUBMITTED"
    assert (await db_session.get(PurchaseOrderItem, line.id)).is_new_article is True


@pytest.mark.asyncio
async def test_grn_is_blocked_before_po_approval_without_master_writes(db_session):
    service, order, _, supplier_id = await _create_provisional_order(db_session, "DRAFT")

    with pytest.raises(HTTPException) as exc_info:
        await service.create_purchase_receipt(
            PurchaseReceiptCreate(
                supplier_id=supplier_id,
                order_id=order.id,
                items=[],
            )
        )

    assert exc_info.value.status_code == 409
    assert await db_session.scalar(select(func.count()).select_from(Item)) == 0
    assert await db_session.scalar(select(func.count()).select_from(Product)) == 0
    assert await db_session.scalar(select(func.count()).select_from(PurchaseReceipt)) == 0


@pytest.mark.asyncio
async def test_cancelling_provisional_po_does_not_create_master_records(db_session):
    service, order, _, _ = await _create_provisional_order(db_session, "DRAFT")

    await service.cancel_purchase_order(order.id, reason="Qualification failed")

    assert (await db_session.get(PurchaseOrder, order.id)).status == "CANCELLED"
    assert await db_session.scalar(select(func.count()).select_from(Item)) == 0
    assert await db_session.scalar(select(func.count()).select_from(Product)) == 0
