"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 6.17.0
Created      : 2026-10-19
Modified     : 2026-10-19
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Internal
Test Suite   : PSV Sales Tax Invoice Quantity Reconciliation & Receiving Integration Tests
"""

import uuid
from decimal import Decimal
from datetime import UTC, date, datetime
import pytest
from fastapi import HTTPException
from httpx import AsyncClient, ASGITransport
from sqlalchemy import select, text

from app.main import app
from app.models.auth import User, UserRole
from app.models.tenant import Company, Branch
from app.models.crm import Customer, CustomerDeliveryLocation
from app.models.psv import (
    PSVPartnerSalesReport,
    PSVParty,
    PSVReceiptLine,
    PSVStockEvent,
    PSVStockBalance,
)
from app.models.inventory import Product, ProductBatchStock, Warehouse
from app.models.item_master import Item, ItemBarcode, ItemVariant
from app.models.sales import SalesInvoice, SalesInvoiceItem
from app.models.system_parameter import SystemParameter
from app.core.security import create_access_token, hash_password
from app.api.deps import TenantContext, get_db, get_company_db, get_tenant_context, get_current_user
from app.services.psv_projection import (
    PSVFloorSuiteService,
    PSVProjectionService,
    _registered_barcodes_for_line,
)
from app.schemas.psv import (
    PSVReceiveInvoiceReq,
    PSVReceiveInvoiceLineReq,
    PSVPartnerSalesReportCreateReq,
    PSVDailySaleReq,
    PSVDailySaleCloseReq,
)
from app.services.psv_partner_sales_reports import PSVPartnerSalesReportService

_PSVReceiveInvoiceReq = PSVReceiveInvoiceReq


def PSVReceiveInvoiceReq(**values):  # noqa: N802
    values.setdefault("client_idempotency_key", f"test-{uuid.uuid4().hex}")
    return _PSVReceiveInvoiceReq(**values)


def test_variant_barcode_lookup_excludes_style_level_codes():
    product = Product(
        item_id="style-1",
        item_variant_id="variant-1",
        barcode="variant-primary",
        secondary_barcodes=["variant-alias"],
    )

    barcodes = _registered_barcodes_for_line(
        product,
        "style-1",
        "variant-1",
        {"style-1": ["sibling-size-barcode"]},
        {"variant-1": ["variant-registered"]},
    )

    assert barcodes == {"VARIANT-PRIMARY", "VARIANT-ALIAS", "VARIANT-REGISTERED"}


def test_item_barcode_lookup_is_used_when_invoice_has_no_variant():
    barcodes = _registered_barcodes_for_line(
        None,
        "style-1",
        None,
        {"style-1": ["style-barcode"]},
        {},
    )

    assert barcodes == {"STYLE-BARCODE"}


async def _setup_reconciliation_env(db_session):
    s = uuid.uuid4().hex[:6]
    company = Company(
        id=f"comp-recon-{s}",
        name=f"PSV Recon Co {s}",
        gst_number="27AAAAA1234A1Z5",
        is_active=True,
    )
    branch = Branch(
        id=f"br-recon-{s}",
        company_id=company.id,
        name=f"PSV Recon Branch {s}",
        code=f"BR-{s}".upper(),
        is_active=True,
    )
    db_session.add_all([company, branch])
    await db_session.flush()

    manager = User(
        id=f"mgr-recon-{s}",
        username=f"mgr_{s}",
        email=f"mgr_{s}@smriti.test",
        hashed_password=hash_password("P@ssword123"),
        role=UserRole.MANAGER,
        is_active=True,
        is_deleted=False,
        company_id=company.id,
        branch_id=branch.id,
    )
    staff = User(
        id=f"stf-recon-{s}",
        username=f"stf_{s}",
        email=f"stf_{s}@smriti.test",
        hashed_password=hash_password("P@ssword123"),
        role=UserRole.SALES_EXECUTIVE,
        is_active=True,
        is_deleted=False,
        company_id=company.id,
        branch_id=branch.id,
    )
    customer = Customer(
        id=f"cust-recon-{s}",
        company_id=company.id,
        code=f"CUST-{s}".upper(),
        name=f"Reliance Retail Ltd {s}",
        customer_type="MODERN_TRADE",
        is_active=True,
        is_deleted=False,
    )
    db_session.add_all([manager, staff, customer])
    await db_session.flush()

    store_code = f"T{s[:4].upper()}"
    deliv_loc = CustomerDeliveryLocation(
        id=f"cdl-recon-{s}",
        company_id=company.id,
        customer_id=customer.id,
        store_code=store_code,
        location_name=f"Reliance Smart Bazaar {store_code}",
        city="Mumbai",
        state="Maharashtra",
        status="ACTIVE",
        is_deleted=False,
    )
    db_session.add(deliv_loc)
    await db_session.flush()

    # Create Product with canonical style_code, color, size
    item = Item(
        id=f"itm-recon-{s}",
        company_id=company.id,
        branch_id=branch.id,
        item_code=f"STYLE-{s}".upper(),
        style_code=f"ART-{s}".upper(),
        item_name="Tattly Classic Boot",
        category="Footwear",
        primary_uom="PRS",
        uom="PRS",
        is_active=True,
    )
    db_session.add(item)
    await db_session.flush()

    variant = ItemVariant(
        id=f"var-recon-{s}",
        company_id=company.id,
        item_id=item.id,
        variant_sku=f"SKU-BOOT-{s}-BLK-08".upper(),
        variant_name="Tattly Classic Boot Black 08",
        color="Black",
        size="08",
        is_active=True,
    )
    db_session.add(variant)
    await db_session.flush()

    prod = Product(
        id=f"prd-recon-{s}",
        company_id=company.id,
        branch_id=branch.id,
        item_id=item.id,
        item_variant_id=variant.id,
        code=f"SKU-BOOT-{s}-BLK-08".upper(),
        sku=f"SKU-BOOT-{s}-BLK-08".upper(),
        barcode=f"BAR-BOOT-{s}".upper(),
        name="Tattly Classic Boot Black Size 8",
        style_code=f"ART-{s}".upper(),
        color="Black",
        size="08",
        mrp=Decimal("2499.00"),
        price=Decimal("1999.00"),
        category="Footwear",
        is_active=True,
    )
    db_session.add(prod)
    await db_session.flush()

    # Create PSV Party
    party_res = await PSVProjectionService.resolve_or_create_store_psv_party(
        session=db_session,
        company_id=company.id,
        delivery_location_id=deliv_loc.id,
        customer_id=customer.id,
        branch_id=branch.id,
    )
    party_id = party_res["psv_party_id"]

    # Create Sales Tax Invoice
    invoice = SalesInvoice(
        id=f"inv-recon-{s}",
        company_id=company.id,
        branch_id=branch.id,
        invoice_no=f"TT2026-2027/{s.upper()}",
        date=date(2026, 10, 19),
        customer_id=customer.id,
        customer_name=customer.name,
        delivery_location_id=deliv_loc.id,
        delivery_store_code=deliv_loc.store_code,
        status="Posted",
        grand_total=Decimal("199900.00"),
    )
    db_session.add(invoice)
    await db_session.flush()

    inv_item = SalesInvoiceItem(
        invoice_id=invoice.id,
        product_id=prod.id,
        item_id=item.id,
        variant_id=variant.id,
        code=prod.code,
        name=prod.name,
        quantity=Decimal("100.0000"),
        price=Decimal("1999.00"),
        mrp=Decimal("2499.00"),
        total_amount=Decimal("199900.00"),
        company_id=company.id,
        branch_id=branch.id,
    )
    db_session.add(inv_item)
    await db_session.commit()

    return {
        "company": company,
        "branch": branch,
        "manager": manager,
        "staff": staff,
        "customer": customer,
        "delivery_loc": deliv_loc,
        "item": item,
        "variant": variant,
        "prod": prod,
        "party_id": party_id,
        "invoice": invoice,
        "inv_item": inv_item,
    }


def _verified_barcode_counts(env, received_qty, rejected_qty=Decimal("0")):
    total_scanned = Decimal(str(received_qty)) + Decimal(str(rejected_qty))
    assert total_scanned == total_scanned.to_integral_value()
    return {env["prod"].barcode: int(total_scanned)} if total_scanned > 0 else {}


def _auth_header(user: User):
    token = create_access_token({
        "sub": user.id,
        "username": user.username,
        "role": user.role.value if hasattr(user.role, "value") else str(user.role),
        "company_id": user.company_id,
        "branch_id": user.branch_id,
        "jti": str(uuid.uuid4()),
        "type": "access",
    })
    return {
        "Authorization": f"Bearer {token}",
        "X-Company-ID": user.company_id,
    }


@pytest.mark.asyncio
async def test_reconciliation_unreceived_invoice_projection(db_session):
    """
    Verify that posting an invoice projects Document Qty into PSV reconciliation
    with status UNRECEIVED, Short Qty = Document Qty, and Received Qty = 0.
    """
    env = await _setup_reconciliation_env(db_session)
    comp = env["company"]
    mgr = env["manager"]
    inv = env["invoice"]
    party_id = env["party_id"]

    # 1. Ensure invoice is projected
    proj_res = await PSVProjectionService.project_posted_invoice(
        session=db_session,
        invoice_id=inv.id,
        company_id=comp.id,
    )
    assert proj_res["status"] == "PROJECTED"
    assert proj_res["projected"] == 1
    await db_session.commit()

    # 2. Query reconciliation
    recon = await PSVProjectionService.get_quantity_reconciliation(
        session=db_session,
        company_id=comp.id,
        invoice_id=inv.id,
    )
    assert recon.summary.total_items == 1
    assert recon.summary.total_document_qty == Decimal("100.0000")
    assert recon.summary.total_received_qty == Decimal("0.0000")
    assert recon.summary.total_short_qty == Decimal("100.0000")
    assert recon.summary.total_excess_qty == Decimal("0.0000")
    assert recon.summary.reconciled_count == 0

    item = recon.items[0]
    assert item.invoice_no == inv.invoice_no
    assert item.party_id == party_id
    assert item.style_code == env["prod"].style_code
    assert item.color == "Black"
    assert item.size == "08"
    assert item.document_qty == Decimal("100.0000")
    assert item.received_qty == Decimal("0.0000")
    assert item.short_qty == Decimal("100.0000")
    assert item.reconciliation_status in ("READY_FOR_RECEIVING", "UNRECEIVED")
    assert item.workflow_status == "Ready for Receiving"
    assert item.barcodes == [env["prod"].barcode]


@pytest.mark.asyncio
async def test_reconciliation_paginates_invoice_headers_before_loading_lines(db_session):
    env = await _setup_reconciliation_env(db_session)
    original_invoice = env["invoice"]
    later_invoice = SalesInvoice(
        id=f"{original_invoice.id}-later",
        company_id=env["company"].id,
        branch_id=env["branch"].id,
        invoice_no=f"{original_invoice.invoice_no}-LATER",
        date=date(2026, 10, 20),
        customer_id=env["customer"].id,
        customer_name=env["customer"].name,
        delivery_location_id=env["delivery_loc"].id,
        delivery_store_code=env["delivery_loc"].store_code,
        status="Posted",
        grand_total=Decimal("199900.00"),
    )
    db_session.add(later_invoice)
    await db_session.flush()
    db_session.add(SalesInvoiceItem(
        invoice_id=later_invoice.id,
        product_id=env["prod"].id,
        item_id=env["item"].id,
        variant_id=env["variant"].id,
        code=env["prod"].code,
        name=env["prod"].name,
        quantity=Decimal("100.0000"),
        price=Decimal("1999.00"),
        mrp=Decimal("2499.00"),
        total_amount=Decimal("199900.00"),
        company_id=env["company"].id,
        branch_id=env["branch"].id,
    ))
    await db_session.commit()

    first_page = await PSVProjectionService.get_quantity_reconciliation(
        session=db_session,
        company_id=env["company"].id,
        invoice_limit=1,
        invoice_offset=0,
    )
    second_page = await PSVProjectionService.get_quantity_reconciliation(
        session=db_session,
        company_id=env["company"].id,
        invoice_limit=1,
        invoice_offset=1,
    )

    assert first_page.pagination.model_dump() == {
        "total_invoices": 2,
        "invoice_offset": 0,
        "invoice_limit": 1,
        "invoice_count": 1,
        "has_more": True,
    }
    assert second_page.pagination.model_dump() == {
        "total_invoices": 2,
        "invoice_offset": 1,
        "invoice_limit": 1,
        "invoice_count": 1,
        "has_more": False,
    }
    assert first_page.items[0].invoice_no == later_invoice.invoice_no
    assert second_page.items[0].invoice_no == original_invoice.invoice_no


@pytest.mark.asyncio
async def test_barcode_receipt_verification_and_evidence(db_session):
    env = await _setup_reconciliation_env(db_session)
    comp = env["company"]
    inv = env["invoice"]
    inv_item = env["inv_item"]
    canonical_barcode = ItemBarcode(
        id=f"barcode-{uuid.uuid4().hex[:8]}",
        company_id=comp.id,
        item_id=env["item"].id,
        variant_id=env["variant"].id,
        barcode=f"CANON-{uuid.uuid4().hex[:8]}",
        barcode_type="CUSTOM",
    )
    db_session.add(canonical_barcode)
    await db_session.commit()

    reconciliation = await PSVProjectionService.get_quantity_reconciliation(
        session=db_session,
        company_id=comp.id,
        invoice_id=inv.id,
    )
    assert set(reconciliation.items[0].barcodes) == {
        env["prod"].barcode,
        canonical_barcode.barcode.upper(),
    }

    scanned_barcode = canonical_barcode.barcode
    result = await PSVProjectionService.record_invoice_receipt(
        session=db_session,
        company_id=comp.id,
        user_id=env["staff"].id,
        user_role="SALES_EXECUTIVE",
        req=PSVReceiveInvoiceReq(
            invoice_id=inv.id,
            receipt_reference="DOCK-RECEIPT-01",
            remarks="Counted at receiving dock",
            items=[
                PSVReceiveInvoiceLineReq(
                    invoice_line_id=str(inv_item.id),
                    received_qty=Decimal("2"),
                    scanned_barcode_counts={scanned_barcode.lower(): 2},
                )
            ],
        ),
        commit=True,
    )
    assert result.pending_count == 1
    receipt_event = (await db_session.execute(
        select(PSVStockEvent).where(PSVStockEvent.event_id == result.event_ids[0])
    )).scalar_one()
    assert "CANON-" in receipt_event.approval_reason
    assert "DOCK-RECEIPT-01" in receipt_event.approval_reason
    assert "Counted at receiving dock" in receipt_event.approval_reason
    await PSVProjectionService.approve_receipt(
        session=db_session,
        company_id=env["company"].id,
        receipt_id=result.receipt_id,
        reviewed_by=env["manager"].id,
    )


@pytest.mark.asyncio
async def test_confirmed_barcode_prefill_is_recorded_separately_from_scans(db_session):
    from fastapi import HTTPException

    env = await _setup_reconciliation_env(db_session)
    result = await PSVProjectionService.record_invoice_receipt(
        session=db_session,
        company_id=env["company"].id,
        user_id=env["staff"].id,
        user_role="SALES_EXECUTIVE",
        req=PSVReceiveInvoiceReq(
            invoice_id=env["invoice"].id,
            receipt_reference="PREFILL-RECEIPT-01",
            items=[
                PSVReceiveInvoiceLineReq(
                    invoice_line_id=str(env["inv_item"].id),
                    received_qty=Decimal("2"),
                    prefilled_barcode_counts={env["prod"].barcode: 2},
                )
            ],
        ),
        commit=True,
    )
    assert result.pending_count == 1
    receipt_event = (await db_session.execute(
        select(PSVStockEvent).where(PSVStockEvent.event_id == result.event_ids[0])
    )).scalar_one()
    assert "receiver-confirmed barcode prefill (not physically scanned)" in receipt_event.approval_reason
    assert env["prod"].barcode.upper() in receipt_event.approval_reason
    receipt_line = (await db_session.execute(
        select(PSVReceiptLine).where(
            PSVReceiptLine.receipt_id == result.receipt_id,
            PSVReceiptLine.invoice_line_id == str(env["inv_item"].id),
        )
    )).scalar_one()
    assert receipt_line.scanned_barcode_counts == {}
    assert receipt_line.prefilled_barcode_counts == {env["prod"].barcode.upper(): 2}

    await PSVProjectionService.approve_receipt(
        session=db_session,
        company_id=env["company"].id,
        receipt_id=result.receipt_id,
        reviewed_by=env["manager"].id,
    )

    company_id = env["company"].id
    staff_id = env["staff"].id
    invoice_id = env["invoice"].id
    invoice_line_id = str(env["inv_item"].id)
    barcode = env["prod"].barcode
    for barcode_counts, quantity in (
        ({"UNREGISTERED-PREFILL": 1}, Decimal("1")),
        ({barcode: 2}, Decimal("1")),
    ):
        with pytest.raises(HTTPException) as exc_info:
            await PSVProjectionService.record_invoice_receipt(
                session=db_session,
                company_id=company_id,
                user_id=staff_id,
                user_role="SALES_EXECUTIVE",
                req=PSVReceiveInvoiceReq(
                    invoice_id=invoice_id,
                    items=[
                        PSVReceiveInvoiceLineReq(
                            invoice_line_id=invoice_line_id,
                            received_qty=quantity,
                            prefilled_barcode_counts=barcode_counts,
                        )
                    ],
                ),
                commit=False,
            )
        assert exc_info.value.status_code == 400


@pytest.mark.asyncio
async def test_company_barcode_scan_setting_is_exposed_and_enforced(db_session):
    from fastapi import HTTPException

    env = await _setup_reconciliation_env(db_session)
    invoice_line = env["inv_item"]
    invoice_line.gst_rate = Decimal("5.00")
    invoice_line.taxable_value = Decimal("199900.00")
    invoice_line.tax_amount = Decimal("9995.00")
    invoice_line.total_amount = Decimal("209895.00")
    setting = SystemParameter(
        id=f"sp-psv-{uuid.uuid4().hex[:12]}",
        company_id=env["company"].id,
        param_code="PSV_REQUIRE_BARCODE_SCAN",
        canonical_code="SMRITI.STOCK.INWARDS.PSV_REQUIRE_BARCODE_SCAN",
        category="09. Inwards",
        category_name="This Gives Inwards Parameters",
        description="Require physical barcode scans when receiving PSV invoice items",
        data_type="Boolean",
        scope_level="COMPANY",
        terminal_id="COMMON",
    )
    setting.set_value(True)
    db_session.add(setting)
    await db_session.flush()

    reconciliation = await PSVProjectionService.get_quantity_reconciliation(
        session=db_session,
        company_id=env["company"].id,
        invoice_id=env["invoice"].id,
    )
    assert reconciliation.require_barcode_scan is True
    assert reconciliation.items[0].gst_rate == Decimal("5.00")
    assert reconciliation.items[0].taxable_value == Decimal("199900.00")
    assert reconciliation.items[0].tax_amount == Decimal("9995.00")
    assert reconciliation.items[0].total_amount == Decimal("209895.00")

    with pytest.raises(HTTPException) as exc_info:
        await PSVProjectionService.record_invoice_receipt(
            session=db_session,
            company_id=env["company"].id,
            user_id=env["staff"].id,
            user_role="SALES_EXECUTIVE",
            req=PSVReceiveInvoiceReq(
                invoice_id=env["invoice"].id,
                items=[
                    PSVReceiveInvoiceLineReq(
                        invoice_line_id=str(invoice_line.id),
                        received_qty=Decimal("2"),
                        prefilled_barcode_counts={env["prod"].barcode: 2},
                    )
                ],
            ),
            commit=False,
        )
    assert exc_info.value.status_code == 400
    assert "Physically scan every received unit" in exc_info.value.detail


@pytest.mark.asyncio
async def test_barcode_receipt_rejects_unregistered_barcode(db_session):
    from fastapi import HTTPException

    env = await _setup_reconciliation_env(db_session)
    with pytest.raises(HTTPException) as exc_info:
        await PSVProjectionService.record_invoice_receipt(
            session=db_session,
            company_id=env["company"].id,
            user_id=env["staff"].id,
            user_role="SALES_EXECUTIVE",
            req=PSVReceiveInvoiceReq(
                invoice_id=env["invoice"].id,
                items=[
                    PSVReceiveInvoiceLineReq(
                        invoice_line_id=str(env["inv_item"].id),
                        received_qty=Decimal("1"),
                        scanned_barcode_counts={"NOT-A-REAL-BARCODE": 1},
                    )
                ],
            ),
            commit=False,
        )
    assert exc_info.value.status_code == 400
    assert "does not match invoice item" in exc_info.value.detail


@pytest.mark.asyncio
async def test_registered_barcode_is_required_for_receipt(db_session):
    from fastapi import HTTPException

    env = await _setup_reconciliation_env(db_session)
    with pytest.raises(HTTPException) as exc_info:
        await PSVProjectionService.record_invoice_receipt(
            session=db_session,
            company_id=env["company"].id,
            user_id=env["staff"].id,
            user_role="SALES_EXECUTIVE",
            req=PSVReceiveInvoiceReq(
                invoice_id=env["invoice"].id,
                items=[
                    PSVReceiveInvoiceLineReq(
                        invoice_line_id=str(env["inv_item"].id),
                        sku=env["prod"].code,
                        received_qty=Decimal("1"),
                    )
                ],
            ),
            commit=False,
        )
    assert exc_info.value.status_code == 400
    assert "Scan or confirm a registered barcode prefill" in exc_info.value.detail


@pytest.mark.asyncio
async def test_sku_receipt_fallback_requires_exact_invoice_sku(db_session):
    from fastapi import HTTPException

    env = await _setup_reconciliation_env(db_session)
    env["prod"].barcode = ""
    await db_session.commit()
    company_id = env["company"].id
    staff_id = env["staff"].id
    invoice_id = env["invoice"].id
    invoice_line_id = str(env["inv_item"].id)
    invoice_sku = env["prod"].code

    with pytest.raises(HTTPException) as exc_info:
        await PSVProjectionService.record_invoice_receipt(
            session=db_session,
            company_id=company_id,
            user_id=staff_id,
            user_role="SALES_EXECUTIVE",
            req=PSVReceiveInvoiceReq(
                invoice_id=invoice_id,
                items=[
                    PSVReceiveInvoiceLineReq(
                        invoice_line_id=invoice_line_id,
                        sku="WRONG-SKU",
                        received_qty=Decimal("1"),
                    )
                ],
            ),
            commit=False,
        )
    assert exc_info.value.status_code == 400
    assert "Confirm the exact invoice SKU" in exc_info.value.detail
    await db_session.rollback()

    result = await PSVProjectionService.record_invoice_receipt(
        session=db_session,
        company_id=company_id,
        user_id=staff_id,
        user_role="SALES_EXECUTIVE",
        req=PSVReceiveInvoiceReq(
            invoice_id=invoice_id,
            items=[
                PSVReceiveInvoiceLineReq(
                    invoice_line_id=invoice_line_id,
                    sku=invoice_sku,
                    received_qty=Decimal("1"),
                )
            ],
        ),
        commit=True,
    )
    assert result.pending_count == 1


@pytest.mark.asyncio
async def test_reconciliation_exact_receipt_reconciled(db_session):
    """
    Verify receiving exact quantity (100 pcs) marked auto_approve by Manager
    reconciles item to RECONCILED with zero shortage and zero excess.
    """
    env = await _setup_reconciliation_env(db_session)
    comp = env["company"]
    mgr = env["manager"]
    inv = env["invoice"]
    inv_item = env["inv_item"]

    # Record exact receipt
    rec_res = await PSVProjectionService.record_invoice_receipt(
        session=db_session,
        company_id=comp.id,
        user_id=mgr.id,
        user_role="MANAGER",
        req=PSVReceiveInvoiceReq(
            invoice_id=inv.id,
            receipt_reference="GRN-RELIANCE-001",
            auto_approve=True,
            items=[
                PSVReceiveInvoiceLineReq(
                    invoice_line_id=str(inv_item.id),
                    received_qty=Decimal("100.0000"),
                    scanned_barcode_counts=_verified_barcode_counts(env, 100),
                )
            ],
        ),
        commit=True,
    )
    assert rec_res.status == "RECORDED"
    assert rec_res.approved_count == 1
    assert rec_res.pending_count == 0

    # Query reconciliation
    recon = await PSVProjectionService.get_quantity_reconciliation(
        session=db_session,
        company_id=comp.id,
        invoice_id=inv.id,
    )
    assert recon.summary.total_items == 1
    assert recon.summary.reconciled_count == 1
    assert recon.summary.discrepancy_count == 0
    assert recon.summary.total_approved_qty == Decimal("100.0000")
    assert recon.summary.total_short_qty == Decimal("0.0000")

    item = recon.items[0]
    assert item.document_qty == Decimal("100.0000")
    assert item.received_qty == Decimal("100.0000")
    assert item.approved_qty == Decimal("100.0000")
    assert item.pending_approval_qty == Decimal("0.0000")
    assert item.short_qty == Decimal("0.0000")
    assert item.excess_qty == Decimal("0.0000")
    assert item.reconciliation_status == "RECONCILED"


@pytest.mark.asyncio
async def test_reconciliation_partial_receipt_shortage(db_session):
    """
    Verify partial physical receipt (60 pcs against 100 pcs invoiced)
    calculates Short Qty = 40 pcs and status = SHORTAGE.
    """
    env = await _setup_reconciliation_env(db_session)
    comp = env["company"]
    mgr = env["manager"]
    inv = env["invoice"]
    inv_item = env["inv_item"]

    # Record 60 received
    await PSVProjectionService.record_invoice_receipt(
        session=db_session,
        company_id=comp.id,
        user_id=mgr.id,
        user_role="MANAGER",
        req=PSVReceiveInvoiceReq(
            invoice_id=inv.id,
            auto_approve=True,
            items=[
                PSVReceiveInvoiceLineReq(
                    invoice_line_id=str(inv_item.id),
                    received_qty=Decimal("60.0000"),
                    scanned_barcode_counts=_verified_barcode_counts(env, 60),
                )
            ],
        ),
        commit=True,
    )

    recon = await PSVProjectionService.get_quantity_reconciliation(
        session=db_session,
        company_id=comp.id,
        invoice_id=inv.id,
    )
    item = recon.items[0]
    assert item.document_qty == Decimal("100.0000")
    assert item.received_qty == Decimal("60.0000")
    assert item.approved_qty == Decimal("60.0000")
    assert item.short_qty == Decimal("40.0000")
    assert item.excess_qty == Decimal("0.0000")
    assert item.reconciliation_status == "SHORTAGE"
    assert recon.summary.discrepancy_count == 1


@pytest.mark.asyncio
async def test_reconciliation_excess_receipt(db_session):
    """
    Verify excess physical receipt (120 pcs against 100 pcs invoiced)
    calculates Excess Qty = 20 pcs, Short Qty = 0, and status = EXCESS.
    """
    env = await _setup_reconciliation_env(db_session)
    comp = env["company"]
    mgr = env["manager"]
    inv = env["invoice"]
    inv_item = env["inv_item"]

    await PSVProjectionService.record_invoice_receipt(
        session=db_session,
        company_id=comp.id,
        user_id=mgr.id,
        user_role="MANAGER",
        req=PSVReceiveInvoiceReq(
            invoice_id=inv.id,
            auto_approve=True,
            items=[
                PSVReceiveInvoiceLineReq(
                    invoice_line_id=str(inv_item.id),
                    received_qty=Decimal("120.0000"),
                    scanned_barcode_counts=_verified_barcode_counts(env, 120),
                )
            ],
        ),
        commit=True,
    )

    recon = await PSVProjectionService.get_quantity_reconciliation(
        session=db_session,
        company_id=comp.id,
        invoice_id=inv.id,
    )
    item = recon.items[0]
    assert item.document_qty == Decimal("100.0000")
    assert item.received_qty == Decimal("120.0000")
    assert item.approved_qty == Decimal("120.0000")
    assert item.short_qty == Decimal("0.0000")
    assert item.excess_qty == Decimal("20.0000")
    assert item.reconciliation_status == "EXCESS"


@pytest.mark.asyncio
async def test_reconciliation_pending_approval_and_promotion(db_session):
    """
    Receipt-linked events require receipt-level approval; standalone events keep legacy event approval.
    """
    env = await _setup_reconciliation_env(db_session)
    comp = env["company"]
    stf = env["staff"]
    mgr = env["manager"]
    inv = env["invoice"]
    inv_item = env["inv_item"]
    party_id = env["party_id"]

    # 1. Staff records receiving without auto_approve -> defaults to PENDING
    rec_res = await PSVProjectionService.record_invoice_receipt(
        session=db_session,
        company_id=comp.id,
        user_id=stf.id,
        user_role="SALES_EXECUTIVE",
        req=PSVReceiveInvoiceReq(
            invoice_id=inv.id,
            auto_approve=False,
            items=[
                PSVReceiveInvoiceLineReq(
                    invoice_line_id=str(inv_item.id),
                    received_qty=Decimal("50.0000"),
                    scanned_barcode_counts=_verified_barcode_counts(env, 50),
                )
            ],
        ),
        commit=True,
    )
    assert rec_res.pending_count == 1
    assert rec_res.approved_count == 0
    event_id = rec_res.event_ids[0]

    # Verify live stock balance received_qty is STILL 0 (unapproved goods do NOT inflate stock!)
    bal = (await db_session.execute(
        select(PSVStockBalance).where(
            PSVStockBalance.company_id == comp.id,
            PSVStockBalance.psv_party_id == party_id,
            PSVStockBalance.sku == env["prod"].code,
        )
    )).scalar_one_or_none()
    assert bal is not None
    assert bal.received_qty == Decimal("0.0000")

    # 2. Query reconciliation: shows pending_approval_qty = 50, approved_qty = 0, status = PENDING_APPROVAL
    recon = await PSVProjectionService.get_quantity_reconciliation(
        session=db_session,
        company_id=comp.id,
        invoice_id=inv.id,
    )
    item = recon.items[0]
    assert item.pending_approval_qty == Decimal("50.0000")
    assert item.approved_qty == Decimal("0.0000")
    assert item.received_qty == Decimal("50.0000")
    assert item.reconciliation_status == "PENDING_APPROVAL"
    assert event_id in item.pending_event_ids

    legacy_approval = await PSVProjectionService.approve_pending_event(
        session=db_session,
        event_id=event_id,
        company_id=comp.id,
        approved_by=mgr.id,
    )
    assert legacy_approval["status"] == "RECEIPT_LEVEL_APPROVAL_REQUIRED"

    app.dependency_overrides[get_current_user] = lambda: mgr
    try:
        async with AsyncClient(
            transport=ASGITransport(app=app),
            base_url="http://test",
        ) as client:
            receipt_response = await client.patch(
                f"/api/v1/psv/receipts/{rec_res.receipt_id}/approve",
                headers={"X-Company-ID": comp.id},
                json={"remarks": "Receipt quantities verified."},
            )
    finally:
        app.dependency_overrides.pop(get_current_user, None)

    assert receipt_response.status_code == 200, receipt_response.text
    assert receipt_response.json()["status"] == "APPROVED"

    # 4. Verify live balance received_qty now reflects 50 pcs
    await db_session.refresh(bal)
    assert bal.received_qty == Decimal("50.0000")

    # 5. Query reconciliation: pending is 0, approved is 50
    recon_after = await PSVProjectionService.get_quantity_reconciliation(
        session=db_session,
        company_id=comp.id,
        invoice_id=inv.id,
    )
    item_after = recon_after.items[0]
    assert item_after.pending_approval_qty == Decimal("0.0000")
    assert item_after.approved_qty == Decimal("50.0000")
    assert item_after.short_qty == Decimal("50.0000")
    assert item_after.reconciliation_status == "SHORTAGE"

    standalone_event = await PSVProjectionService.project_psv_stock_event(
        psv_session=db_session,
        event_payload={
            "source_event_id": f"standalone-{uuid.uuid4().hex}",
            "company_id": comp.id,
            "company_code": comp.id,
            "product_id": env["prod"].id,
            "source_document_type": "STORE_RECEIPT",
            "source_document_id": f"standalone-{uuid.uuid4().hex}",
            "source_document_line_id": str(inv_item.id),
            "psv_party_id": party_id,
            "host_customer_id": inv.customer_id,
            "delivery_location_id": inv.delivery_location_id,
            "store_code_snapshot": inv.delivery_store_code,
            "invoice_id": inv.id,
            "invoice_line_id": str(inv_item.id),
            "receipt_id": None,
            "sku": inv_item.code,
            "movement_type": "STORE_RECEIVED",
            "quantity": Decimal("5.0000"),
            "source_event_created_at": datetime.now(UTC),
            "approval_status": "PENDING",
            "reported_by": stf.id,
        },
        commit=False,
    )
    standalone_event_id = standalone_event["event_id"]
    await db_session.commit()
    stored_standalone_event = (await db_session.execute(
        select(PSVStockEvent).where(PSVStockEvent.event_id == standalone_event_id)
    )).scalar_one()
    assert stored_standalone_event.receipt_id is None
    await db_session.refresh(bal)
    assert bal.received_qty == Decimal("50.0000")

    app.dependency_overrides[get_current_user] = lambda: mgr
    try:
        async with AsyncClient(
            transport=ASGITransport(app=app),
            base_url="http://test",
        ) as client:
            event_response = await client.patch(
                f"/api/v1/psv/events/{standalone_event_id}/approve",
                headers={"X-Company-ID": comp.id},
            )
    finally:
        app.dependency_overrides.pop(get_current_user, None)

    assert event_response.status_code == 200, event_response.text
    assert event_response.json()["status"] == "APPROVED_AND_PROJECTED"
    await db_session.refresh(bal)
    assert bal.received_qty == Decimal("55.0000")


@pytest.mark.asyncio
async def test_reconciliation_multiple_receipt_deliveries(db_session):
    """
    Verify multiple sequential deliveries against the same invoice line:
    Delivery 1: 40 units (Approved).
    Delivery 2: 30 units (Pending).
    Result: Approved = 40, Pending = 30, Received = 70, Short = 30, Status = PENDING_APPROVAL.
    """
    env = await _setup_reconciliation_env(db_session)
    comp = env["company"]
    mgr = env["manager"]
    inv = env["invoice"]
    inv_item = env["inv_item"]

    # Delivery 1: 40 approved
    await PSVProjectionService.record_invoice_receipt(
        session=db_session,
        company_id=comp.id,
        user_id=mgr.id,
        user_role="MANAGER",
        req=PSVReceiveInvoiceReq(
            invoice_id=inv.id,
            receipt_reference="DELIVERY-TRUCK-1",
            auto_approve=True,
            items=[
                PSVReceiveInvoiceLineReq(
                    invoice_line_id=str(inv_item.id),
                    received_qty=Decimal("40.0000"),
                    scanned_barcode_counts=_verified_barcode_counts(env, 40),
                )
            ],
        ),
        commit=True,
    )

    # Delivery 2: 30 pending
    await PSVProjectionService.record_invoice_receipt(
        session=db_session,
        company_id=comp.id,
        user_id=mgr.id,
        user_role="MANAGER",
        req=PSVReceiveInvoiceReq(
            invoice_id=inv.id,
            receipt_reference="DELIVERY-TRUCK-2",
            auto_approve=False,
            items=[
                PSVReceiveInvoiceLineReq(
                    invoice_line_id=str(inv_item.id),
                    received_qty=Decimal("30.0000"),
                    scanned_barcode_counts=_verified_barcode_counts(env, 30),
                )
            ],
        ),
        commit=True,
    )

    recon = await PSVProjectionService.get_quantity_reconciliation(
        session=db_session,
        company_id=comp.id,
        invoice_id=inv.id,
    )
    item = recon.items[0]
    assert item.events_count == 2
    assert item.approved_qty == Decimal("40.0000")
    assert item.pending_approval_qty == Decimal("30.0000")
    assert item.received_qty == Decimal("70.0000")
    assert item.short_qty == Decimal("30.0000")
    assert item.reconciliation_status == "PENDING_APPROVAL"


@pytest.mark.asyncio
async def test_reconciliation_rejections_tracking(db_session):
    """
    Verify physical receipt recording 90 received and 10 rejected during inspection.
    """
    env = await _setup_reconciliation_env(db_session)
    comp = env["company"]
    mgr = env["manager"]
    inv = env["invoice"]
    inv_item = env["inv_item"]

    await PSVProjectionService.record_invoice_receipt(
        session=db_session,
        company_id=comp.id,
        user_id=mgr.id,
        user_role="MANAGER",
        req=PSVReceiveInvoiceReq(
            invoice_id=inv.id,
            auto_approve=True,
            items=[
                PSVReceiveInvoiceLineReq(
                    invoice_line_id=str(inv_item.id),
                    received_qty=Decimal("90.0000"),
                    rejected_qty=Decimal("10.0000"),
                    rejection_reason="Damaged footwear soles in transit",
                    scanned_barcode_counts=_verified_barcode_counts(env, 90, 10),
                )
            ],
        ),
        commit=True,
    )

    recon = await PSVProjectionService.get_quantity_reconciliation(
        session=db_session,
        company_id=comp.id,
        invoice_id=inv.id,
    )
    item = recon.items[0]
    assert item.received_qty == Decimal("90.0000")
    assert item.approved_qty == Decimal("90.0000")
    assert item.rejected_qty == Decimal("10.0000")
    assert item.counted_qty == Decimal("100.0000")
    assert item.short_qty == Decimal("0.0000")
    assert item.excess_qty == Decimal("0.0000")


@pytest.mark.asyncio
async def test_receipt_idempotency_approval_and_counted_stock_rules(db_session):
    env = await _setup_reconciliation_env(db_session)
    comp, mgr, inv, inv_item = env["company"], env["manager"], env["invoice"], env["inv_item"]
    request = PSVReceiveInvoiceReq(
        invoice_id=inv.id,
        client_idempotency_key=f"receipt-{uuid.uuid4().hex}",
        items=[
            PSVReceiveInvoiceLineReq(
                invoice_line_id=str(inv_item.id),
                received_qty=Decimal("90.0000"),
                rejected_qty=Decimal("10.0000"),
                rejection_reason="Torn uppers",
                scanned_barcode_counts=_verified_barcode_counts(env, 90, 10),
            )
        ],
    )

    first = await PSVProjectionService.record_invoice_receipt(
        session=db_session, company_id=comp.id, user_id=mgr.id, user_role="MANAGER", req=request, commit=True,
    )
    retry = await PSVProjectionService.record_invoice_receipt(
        session=db_session, company_id=comp.id, user_id=mgr.id, user_role="MANAGER", req=request, commit=True,
    )
    assert first.receipt_id == retry.receipt_id
    assert retry.status == "ALREADY_RECORDED"
    assert retry.events_created == 2

    events = (await db_session.execute(
        select(PSVStockEvent).where(PSVStockEvent.receipt_id == first.receipt_id)
    )).scalars().all()
    assert len(events) == 2
    assert {event.approval_status for event in events} == {"PENDING"}

    approved = await PSVProjectionService.approve_receipt(
        session=db_session, company_id=comp.id, receipt_id=first.receipt_id, reviewed_by=mgr.id,
    )
    assert approved.status == "APPROVED"
    assert approved.good_qty == Decimal("90.0000")
    assert approved.damaged_qty == Decimal("10.0000")
    assert approved.counted_qty == Decimal("100.0000")
    assert approved.short_qty == Decimal("0.0000")

    balance = (await db_session.execute(
        select(PSVStockBalance).where(
            PSVStockBalance.company_id == comp.id,
            PSVStockBalance.psv_party_id == first.party_id,
            PSVStockBalance.sku == inv_item.code,
        )
    )).scalar_one()
    assert balance.received_qty == Decimal("90.0000")


@pytest.mark.asyncio
async def test_returned_receipt_is_excluded_from_active_reconciliation(db_session):
    env = await _setup_reconciliation_env(db_session)
    comp, mgr, inv, inv_item = env["company"], env["manager"], env["invoice"], env["inv_item"]
    receipt = await PSVProjectionService.record_invoice_receipt(
        session=db_session,
        company_id=comp.id,
        user_id=mgr.id,
        user_role="MANAGER",
        req=PSVReceiveInvoiceReq(
            invoice_id=inv.id,
            client_idempotency_key=f"receipt-{uuid.uuid4().hex}",
            items=[
                PSVReceiveInvoiceLineReq(
                    invoice_line_id=str(inv_item.id),
                    received_qty=Decimal("40.0000"),
                    scanned_barcode_counts=_verified_barcode_counts(env, 40, 0),
                )
            ],
        ),
        commit=True,
    )
    await PSVProjectionService.return_receipt(
        session=db_session,
        company_id=comp.id,
        receipt_id=receipt.receipt_id,
        reviewed_by=mgr.id,
        review_remarks="Wrong variant was recorded.",
    )
    recon = await PSVProjectionService.get_quantity_reconciliation(
        session=db_session, company_id=comp.id, invoice_id=inv.id,
    )
    assert recon.items[0].received_qty == Decimal("0.0000")
    assert recon.items[0].counted_qty == Decimal("0.0000")
    assert recon.items[0].short_qty == Decimal(str(inv_item.quantity))


@pytest.mark.asyncio
async def test_reconciliation_variant_matching(db_session):
    """
    Verify matching can occur by Article/Style + Color + Size when invoice_line_id is omitted.
    """
    env = await _setup_reconciliation_env(db_session)
    comp = env["company"]
    mgr = env["manager"]
    inv = env["invoice"]
    prod = env["prod"]

    await PSVProjectionService.record_invoice_receipt(
        session=db_session,
        company_id=comp.id,
        user_id=mgr.id,
        user_role="MANAGER",
        req=PSVReceiveInvoiceReq(
            invoice_id=inv.id,
            auto_approve=True,
            items=[
                PSVReceiveInvoiceLineReq(
                    invoice_line_id=None,
                    style_code=prod.style_code,
                    color="Black",
                    size="08",
                    received_qty=Decimal("100.0000"),
                    scanned_barcode_counts=_verified_barcode_counts(env, 100),
                )
            ],
        ),
        commit=True,
    )

    recon = await PSVProjectionService.get_quantity_reconciliation(
        session=db_session,
        company_id=comp.id,
        invoice_id=inv.id,
    )
    item = recon.items[0]
    assert item.received_qty == Decimal("100.0000")
    assert item.reconciliation_status == "RECONCILED"


@pytest.mark.asyncio
async def test_reconciliation_multi_tenant_isolation(db_session):
    """
    Verify multi-tenant isolation: Company A cannot view or manipulate Company B's reconciliation records.
    """
    env_a = await _setup_reconciliation_env(db_session)
    env_b = await _setup_reconciliation_env(db_session)

    # Company A reconciliation should only return Company A's items
    recon_a = await PSVProjectionService.get_quantity_reconciliation(
        session=db_session,
        company_id=env_a["company"].id,
    )
    for itm in recon_a.items:
        assert itm.invoice_id == env_a["invoice"].id
        assert itm.invoice_id != env_b["invoice"].id

    # Trying to record receipt against Company B's invoice using Company A context fails with 404
    with pytest.raises(Exception) as exc_info:
        await PSVProjectionService.record_invoice_receipt(
            session=db_session,
            company_id=env_a["company"].id,
            user_id=env_a["manager"].id,
            user_role="MANAGER",
            req=PSVReceiveInvoiceReq(
                invoice_id=env_b["invoice"].id,
                items=[PSVReceiveInvoiceLineReq(received_qty=Decimal("10.0000"))],
            ),
        )
    assert "404" in str(exc_info.value)


@pytest.mark.asyncio
async def test_partner_sales_barcode_resolves_to_psv_product_sku(db_session):
    env = await _setup_reconciliation_env(db_session)
    product = env["prod"]
    product.sku = f"PSV-{uuid.uuid4().hex[:12]}"
    barcode_value = f"CANONICAL-{uuid.uuid4().hex[:8]}"
    barcode = ItemBarcode(
        id=f"bar-sales-{uuid.uuid4().hex[:12]}",
        company_id=env["company"].id,
        item_id=env["item"].id,
        variant_id=env["variant"].id,
        barcode=barcode_value,
        barcode_normalized=barcode_value,
        barcode_type="CODE128",
        is_primary=False,
        status="ASSIGNED",
        is_deleted=False,
    )
    db_session.add(barcode)
    await db_session.commit()

    resolution = await PSVPartnerSalesReportService._resolve_barcode(
        db_session,
        env["company"].id,
        barcode.barcode,
    )

    assert resolution["status"] == "MATCHED"
    assert resolution["sku"] == product.sku
    assert resolution["product_id"] == product.id


@pytest.mark.asyncio
async def test_partner_sales_report_approval_projects_idempotent_sale_without_amount_on_event(db_session):
    env = await _setup_reconciliation_env(db_session)
    comp, party_id, product = env["company"], env["party_id"], env["prod"]
    balance = PSVStockBalance(
        id=f"psvb-sales-{uuid.uuid4().hex[:12]}",
        company_id=comp.id,
        company_code=comp.company_code or comp.id,
        product_id=product.id,
        psv_party_id=party_id,
        sku=product.sku,
        billed_qty=Decimal("10.0000"),
        received_qty=Decimal("0.0000"),
        sold_qty=Decimal("0.0000"),
        returned_qty=Decimal("0.0000"),
        transferred_qty=Decimal("0.0000"),
        current_balance=Decimal("10.0000"),
    )
    db_session.add(balance)
    warehouse = Warehouse(
        id=f"wh-floor-{uuid.uuid4().hex[:8]}",
        company_id=comp.id,
        branch_id=env["branch"].id,
        code=f"WH-FLOOR-{uuid.uuid4().hex[:6]}",
        name="Central Floor Warehouse",
        city="Mumbai",
        state="Maharashtra",
        is_transit=False,
        is_active=True,
        is_deleted=False,
    )
    db_session.add(warehouse)
    await db_session.flush()
    db_session.add(ProductBatchStock(
        id=f"pbs-floor-{uuid.uuid4().hex[:12]}",
        company_id=comp.id,
        branch_id=env["branch"].id,
        product_id=product.id,
        warehouse_id=warehouse.id,
        batch_no=f"BATCH-{uuid.uuid4().hex[:6]}",
        quantity=Decimal("5.0000"),
        reserved_quantity=Decimal("1.0000"),
        damaged_quantity=Decimal("1.0000"),
        is_active=True,
        is_deleted=False,
    ))
    await db_session.commit()

    req = PSVPartnerSalesReportCreateReq(
        party_id=party_id,
        period_start=date(2026, 10, 12),
        period_end=date(2026, 10, 18),
        rows=[
            {
                "barcode": product.barcode,
                "quantity": Decimal("4.0000"),
                "reported_sales_amount": Decimal("7996.00"),
            },
            {
                "barcode": product.barcode,
                "quantity": Decimal("3.0000"),
                "reported_sales_amount": Decimal("5997.00"),
            },
        ],
    )
    preview = await PSVPartnerSalesReportService.preview(db_session, comp.id, req)
    assert preview.can_submit is True
    assert preview.total_quantity == Decimal("7.0000")
    assert preview.lines[0].source_row_count == 2
    assert preview.lines[0].sku == product.sku

    submitted = await PSVPartnerSalesReportService.submit(db_session, comp.id, env["staff"].id, req)
    assert submitted.status == "AWAITING_APPROVAL"
    assert submitted.total_reported_sales_amount == Decimal("13993.00")
    with pytest.raises(HTTPException) as duplicate_error:
        await PSVPartnerSalesReportService.submit(db_session, comp.id, env["staff"].id, req)
    assert duplicate_error.value.status_code == 409

    approved = await PSVPartnerSalesReportService.review_report(
        db_session,
        comp.id,
        submitted.report_id,
        env["manager"].id,
        "approve",
        "Barcode and quantity totals checked.",
    )
    assert approved.status == "APPROVED"
    await db_session.refresh(balance)
    assert balance.current_balance == Decimal("3.0000")
    assert balance.sold_qty == Decimal("7.0000")

    event = (await db_session.execute(
        select(PSVStockEvent).where(
            PSVStockEvent.source_document_type == "PARTNER_SALES_REPORT",
            PSVStockEvent.source_document_id == submitted.report_id,
        )
    )).scalar_one()
    assert event.movement_type == "SOLD_THROUGH"
    assert event.invoice_id is None
    assert event.quantity == Decimal("7.0000")
    assert not hasattr(event, "reported_sales_amount")

    party = (await db_session.execute(select(PSVParty).where(PSVParty.id == party_id))).scalar_one()
    assert party.weeks_of_cover == Decimal("0.43")


@pytest.mark.asyncio
async def test_partner_sales_report_cannot_approve_more_than_projected_stock_or_by_staff(db_session):
    env = await _setup_reconciliation_env(db_session)
    comp, product = env["company"], env["prod"]
    db_session.add(
        PSVStockBalance(
            id=f"psvb-sales-{uuid.uuid4().hex[:12]}",
            company_id=comp.id,
            company_code=comp.company_code or comp.id,
            product_id=product.id,
            psv_party_id=env["party_id"],
            sku=product.sku,
            billed_qty=Decimal("3.0000"),
            received_qty=Decimal("0.0000"),
            sold_qty=Decimal("0.0000"),
            returned_qty=Decimal("0.0000"),
            transferred_qty=Decimal("0.0000"),
            current_balance=Decimal("3.0000"),
        )
    )
    await db_session.commit()
    report = await PSVPartnerSalesReportService.submit(
        db_session,
        comp.id,
        env["staff"].id,
        PSVPartnerSalesReportCreateReq(
            party_id=env["party_id"],
            period_start=date(2026, 10, 19),
            period_end=date(2026, 10, 25),
            rows=[{
                "barcode": product.barcode,
                "quantity": Decimal("4.0000"),
                "reported_sales_amount": Decimal("7996.00"),
            }],
        ),
    )

    app.dependency_overrides[get_current_user] = lambda: env["staff"]
    try:
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            response = await client.patch(
                f"/api/v1/psv/sales-reports/{report.report_id}/approve",
                headers={"X-Company-ID": comp.id},
                json={},
            )
    finally:
        app.dependency_overrides.pop(get_current_user, None)
    assert response.status_code == 403

    with pytest.raises(HTTPException) as stock_error:
        await PSVPartnerSalesReportService.review_report(
            db_session,
            comp.id,
            report.report_id,
            env["manager"].id,
            "approve",
            None,
        )
    assert stock_error.value.status_code == 409


@pytest.mark.asyncio
async def test_returned_partner_sales_report_accepts_only_explicit_correction_revision(db_session):
    env = await _setup_reconciliation_env(db_session)
    comp, product = env["company"], env["prod"]
    original = await PSVPartnerSalesReportService.submit(
        db_session,
        comp.id,
        env["staff"].id,
        PSVPartnerSalesReportCreateReq(
            party_id=env["party_id"],
            period_start=date(2026, 10, 1),
            period_end=date(2026, 10, 7),
            rows=[{
                "barcode": product.barcode,
                "quantity": Decimal("2.0000"),
                "reported_sales_amount": Decimal("3998.00"),
            }],
        ),
    )
    await PSVPartnerSalesReportService.review_report(
        db_session,
        comp.id,
        original.report_id,
        env["manager"].id,
        "return",
        "Please verify the quantity against the partner statement.",
    )

    correction = PSVPartnerSalesReportCreateReq(
        party_id=env["party_id"],
        period_start=date(2026, 10, 1),
        period_end=date(2026, 10, 7),
        revision_of_report_id=original.report_id,
        rows=[{
            "barcode": product.barcode,
            "quantity": Decimal("1.0000"),
            "reported_sales_amount": Decimal("1999.00"),
        }],
    )
    preview = await PSVPartnerSalesReportService.preview(db_session, comp.id, correction)
    assert preview.can_submit is True
    revised = await PSVPartnerSalesReportService.submit(db_session, comp.id, env["staff"].id, correction)
    assert revised.revision_no == 1
    assert revised.revision_of_report_id == original.report_id


@pytest.mark.asyncio
async def test_floor_sale_deducts_stock_and_replays_idempotently(db_session):
    env = await _setup_reconciliation_env(db_session)
    comp, product = env["company"], env["prod"]
    balance = PSVStockBalance(
        id=f"psvb-floor-{uuid.uuid4().hex[:12]}",
        company_id=comp.id,
        company_code=comp.company_code or comp.id,
        product_id=product.id,
        psv_party_id=env["party_id"],
        sku=product.sku,
        billed_qty=Decimal("2.0000"),
        received_qty=Decimal("0.0000"),
        sold_qty=Decimal("0.0000"),
        returned_qty=Decimal("0.0000"),
        transferred_qty=Decimal("0.0000"),
        current_balance=Decimal("2.0000"),
    )
    db_session.add(balance)
    warehouse = Warehouse(
        id=f"wh-floor-{uuid.uuid4().hex[:8]}",
        company_id=comp.id,
        branch_id=env["branch"].id,
        code=f"WH-FLOOR-{uuid.uuid4().hex[:6]}",
        name="Floor Warehouse",
        city="Mumbai",
        state="Maharashtra",
        is_transit=False,
        is_active=True,
        is_deleted=False,
    )
    db_session.add(warehouse)
    await db_session.flush()
    db_session.add(ProductBatchStock(
        id=f"pbs-floor-{uuid.uuid4().hex[:12]}",
        company_id=comp.id,
        branch_id=env["branch"].id,
        product_id=product.id,
        warehouse_id=warehouse.id,
        batch_no=f"BATCH-{uuid.uuid4().hex[:6]}",
        quantity=Decimal("5.0000"),
        reserved_quantity=Decimal("1.0000"),
        damaged_quantity=Decimal("1.0000"),
        is_active=True,
        is_deleted=False,
    ))
    await db_session.commit()

    lookup = await PSVFloorSuiteService.get_stock_lookup(
        db_session,
        comp.id,
        env["manager"].id,
        barcode=product.barcode,
    )
    assert lookup.selected_variant is not None
    assert lookup.selected_variant.mrp == Decimal("2499.00")
    assert lookup.selected_variant.total_pan_india_qty == Decimal("5.0000")
    assert any(location.party_id == env["party_id"] for location in lookup.locations)
    warehouse_location = next(
        location for location in lookup.locations
        if location.location_id == warehouse.id
    )
    assert warehouse_location.location_type == "WAREHOUSE"
    assert warehouse_location.available_qty == Decimal("3.0000")

    req = PSVDailySaleReq(
        party_id=env["party_id"],
        sale_date=date.today(),
        pos_bill_number="POS-1001",
        client_idempotency_key=f"floor-sale-{uuid.uuid4().hex}",
        lines=[
            {
                "sku": product.sku,
                "barcode": product.barcode,
                "sold_qty": Decimal("1.0000"),
                "sales_amount": Decimal("1999.00"),
            },
            {
                "sku": product.sku,
                "barcode": product.barcode,
                "sold_qty": Decimal("2.0000"),
                "sales_amount": Decimal("3998.00"),
            },
        ],
    )
    first = await PSVFloorSuiteService.record_daily_sale(
        db_session, comp.id, env["manager"], comp.company_code or comp.id, req
    )
    assert first.sold_units == Decimal("3.0000")
    assert first.over_sell_warnings[0].oversold_qty == Decimal("1.0000")
    await db_session.refresh(balance)
    assert balance.current_balance == Decimal("-1.0000")

    replay = await PSVFloorSuiteService.record_daily_sale(
        db_session, comp.id, env["manager"], comp.company_code or comp.id, req
    )
    assert replay.idempotent_replay is True
    assert replay.event_ids == first.event_ids
    await db_session.refresh(balance)
    assert balance.current_balance == Decimal("-1.0000")


@pytest.mark.asyncio
async def test_floor_day_close_rejects_open_drafts_and_records_nil_close(db_session):
    env = await _setup_reconciliation_env(db_session)
    common = {
        "party_id": env["party_id"],
        "close_date": date.today(),
        "client_idempotency_key": f"floor-close-{uuid.uuid4().hex}",
        "close_as_nil_sales_day": True,
    }

    with pytest.raises(HTTPException) as exc_info:
        await PSVFloorSuiteService.close_floor_day(
            db_session,
            env["company"].id,
            env["manager"],
            env["company"].company_code or env["company"].id,
            PSVDailySaleCloseReq(**common, open_draft_count=1),
        )
    assert exc_info.value.status_code == 409

    closed = await PSVFloorSuiteService.close_floor_day(
        db_session,
        env["company"].id,
        env["manager"],
        env["company"].company_code or env["company"].id,
        PSVDailySaleCloseReq(**common, open_draft_count=0),
    )
    assert closed.close_as_nil_sales_day is True
    assert closed.finalized_bills == 0
    assert closed.net_billed_sales == Decimal("0")
    events = await PSVFloorSuiteService.list_floor_ledger_events(
        db_session, env["company"].id, env["party_id"]
    )
    assert any(event.source_document_type == "PSV_EOD_CLOSE" for event in events)
