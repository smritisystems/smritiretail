"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 3.36.0
Created      : 2026-08-27
Modified     : 2026-08-27
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Internal
"""

import os
import uuid
from datetime import datetime, timezone
from decimal import Decimal

import pytest
from conftest import utmih_delete_stock_movements
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text
from sqlalchemy.future import select

from app.api.deps import TenantContext, get_company_db, get_tenant_context
from app.core.security import create_access_token
from app.db.session import async_session, get_company_async_engine, get_company_sessionmaker
from app.main import app
from app.models.auth import User, UserRole
from app.models.inventory import Product, StockMovement
from app.models.sales import SalesInvoice, SalesInvoiceItem, SalesReturn, SalesReturnItem
from app.models.tenant import Branch
from app.schemas.sales import SalesInvoiceCreate, SalesInvoiceItemCreate, SalesReturnCreate, SalesReturnItemCreate
from app.services.lifecycle import LifecycleTransitionContext, UniversalLifecycleEngine
from app.services.sales import SalesService
from scripts.reconcile_historical_stock import REQUIRED_CONFIRMATION_TEXT, run_historical_stock_reconciliation


def _get_auth_headers(company_id="COMP-001", branch_id="BR-MAIN-001"):
    token = create_access_token(data={
        "sub": "usr-super",
        "role": "SYSADMIN",
        "company_id": company_id,
        "branch_id": branch_id,
        "tenant_id": "smriti001",
        "db_name": "smriti001",
        "is_active": True,
    })
    return {
        "Authorization": f"Bearer {token}",
        "X-Company-ID": company_id,
        "X-Company-Code": "001",
        "X-Branch-ID": branch_id
    }


@pytest.mark.asyncio
async def test_stock_movement_ledger_api_endpoints():
    """
    Verifies that:
    1. GET /api/v1/inventory/ledger returns 200 and a valid list.
    2. GET /api/v1/inventory/stock-movements alias returns 200.
    3. Movement type, date, and search filters return valid responses.
    """
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # 1. Base ledger endpoint
        res = await client.get("/api/v1/inventory/ledger", headers=_get_auth_headers())
        assert res.status_code == 200, f"Expected 200, got {res.status_code}: {res.text}"
        data = res.json()
        items = data["items"] if isinstance(data, dict) else data
        assert isinstance(items, list)

        # 2. Route alias endpoint
        res_alias = await client.get("/api/v1/inventory/stock-movements", headers=_get_auth_headers())
        assert res_alias.status_code == 200
        data_alias = res_alias.json()
        items_alias = data_alias["items"] if isinstance(data_alias, dict) else data_alias
        assert isinstance(items_alias, list)

        # 3. Filter by type
        res_filter = await client.get("/api/v1/inventory/ledger?movement_type=OUTWARD_SALE", headers=_get_auth_headers())
        assert res_filter.status_code == 200
        data_filter = res_filter.json()
        items_filter = data_filter["items"] if isinstance(data_filter, dict) else data_filter
        assert isinstance(items_filter, list)

        # 4. Filter by search
        res_search = await client.get("/api/v1/inventory/ledger?search=INV-TEST", headers=_get_auth_headers())
        assert res_search.status_code == 200
        data_search = res_search.json()
        items_search = data_search["items"] if isinstance(data_search, dict) else data_search
        assert isinstance(items_search, list)


@pytest.mark.asyncio
async def test_stock_movement_company_and_branch_isolation():
    """
    Verifies that querying with another company/branch returns isolated results and never leaks data.
    """
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # Branch isolation: querying an isolated/empty branch returns 200 with empty list []
        empty_branch_id = f"BR-EMPTY-{uuid.uuid4().hex[:12]}"
        previous_override = app.dependency_overrides.get(get_tenant_context)
        app.dependency_overrides[get_tenant_context] = lambda: TenantContext(
            company_id="COMP-001",
            branch_id=empty_branch_id,
        )
        try:
            res_branch = await client.get(
                "/api/v1/inventory/ledger",
                headers=_get_auth_headers(
                    company_id="COMP-001",
                    branch_id=empty_branch_id,
                ),
            )
        finally:
            if previous_override is None:
                app.dependency_overrides.pop(get_tenant_context, None)
            else:
                app.dependency_overrides[get_tenant_context] = previous_override
        assert res_branch.status_code == 200
        branch_data = res_branch.json()
        branch_items = branch_data["items"] if isinstance(branch_data, dict) else branch_data
        assert branch_items == []

        # Company isolation: unauthorized company is rejected
        res_other = await client.get(
            "/api/v1/inventory/ledger",
            headers=_get_auth_headers(company_id="COMP-999", branch_id="BR-999")
        )
        assert res_other.status_code in [403, 404, 409]


@pytest.mark.asyncio
async def test_completed_invoice_creates_outward_sale_movement():
    """
    Controlled transactional test:
    1. Create a completed sales invoice.
    2. Assert OUTWARD_SALE movement is recorded with sales_invoices.id as reference_doc_id.
    3. Clean up test records completely to preserve production data state.
    """
    session_factory = get_company_sessionmaker("smriti001")

    async with session_factory() as session:
        tenant_ctx = TenantContext(
            company_id="COMP-001",
            branch_id="MAIN",
        )
        sales_svc = SalesService(session, tenant_ctx)

        canonical_wh, prod = await _ensure_test_warehouse_and_product(session, "COMP-001", "MAIN")
        prod.stock = Decimal("100.00")
        prod.mrp = Decimal("500.00")
        await session.flush()

        test_inv_no = f"INV-TEST-{uuid.uuid4().hex[:6]}"
        invoice_in = SalesInvoiceCreate(
            invoice_no=test_inv_no,
            date=datetime.now(timezone.utc).date(),
            warehouse_id=canonical_wh.id,
            customer_name="Walk-in Customer",
            status="Completed",
            payment_status="Paid",
            items=[
                SalesInvoiceItemCreate(
                    product_id=prod.id,
                    code=prod.code,
                    name=prod.name,
                    quantity=Decimal("1.00"),
                    price=prod.mrp,
                    gst_rate=Decimal("18.00"),
                )
            ]
        )

        db_inv = None
        try:
            db_inv = await sales_svc.create_sales_invoice(invoice_in)
            assert db_inv.id is not None

            # Verify OUTWARD_SALE stock movement was created with canonical sales_invoices.id
            stmt = select(StockMovement).filter(
                StockMovement.reference_doc_id == db_inv.id,
                StockMovement.reference_doc_type == "SALES_INVOICE",
                StockMovement.is_deleted == False
            )
            mv_res = await session.execute(stmt)
            movement = mv_res.scalars().first()

            assert movement is not None
            assert movement.movement_type == "OUTWARD_SALE"
            assert movement.product_id == prod.id
            assert movement.quantity == Decimal("1.00")
            assert movement.company_id == "COMP-001"
            assert movement.branch_id == "MAIN"
        finally:
            if db_inv:
                await utmih_delete_stock_movements(session, "reference_doc_id = :inv_id OR reference_doc_id = :inv_no", {"inv_id": db_inv.id, "inv_no": test_inv_no})
                await session.execute(text("DELETE FROM sales_invoice_items WHERE invoice_id = :inv_id"), {"inv_id": db_inv.id})
                await session.execute(text("DELETE FROM sales_invoices WHERE id = :inv_id"), {"inv_id": db_inv.id})
                await session.commit()
            await _cleanup_test_warehouse_and_product(session, canonical_wh, prod)


@pytest.mark.asyncio
async def test_draft_invoice_creates_no_movement():
    """
    Verifies that a Draft invoice does NOT create any stock movements.
    """
    session_factory = get_company_sessionmaker("smriti001")

    async with session_factory() as session:
        tenant_ctx = TenantContext(
            company_id="COMP-001",
            branch_id="MAIN",
        )
        sales_svc = SalesService(session, tenant_ctx)

        canonical_wh, prod = await _ensure_test_warehouse_and_product(session, "COMP-001", "MAIN")
        prod.stock = Decimal("100.00")
        if prod.mrp is not None and prod.mrp < Decimal("150.00"):
            prod.mrp = Decimal("500.00")
        await session.flush()

        test_inv_no = f"INV-DRAFT-{uuid.uuid4().hex[:6]}"
        invoice_in = SalesInvoiceCreate(
            invoice_no=test_inv_no,
            date=datetime.now(timezone.utc).date(),
            warehouse_id=canonical_wh.id,
            customer_name="Draft Customer",
            status="Draft",
            items=[
                SalesInvoiceItemCreate(
                    product_id=prod.id,
                    code=prod.code,
                    name=prod.name,
                    quantity=Decimal("2.00"),
                    price=prod.mrp,
                    gst_rate=Decimal("18.00"),
                )
            ]
        )

        db_inv = None
        try:
            db_inv = await sales_svc.create_sales_invoice(invoice_in)
            assert db_inv.id is not None

            # Verify NO movement created
            stmt = select(StockMovement).filter(
                StockMovement.reference_doc_id == db_inv.id,
                StockMovement.is_deleted == False
            )
            mv_res = await session.execute(stmt)
            movements = list(mv_res.scalars().all())
            assert len(movements) == 0
        finally:
            if db_inv:
                await session.execute(text("DELETE FROM sales_invoice_items WHERE invoice_id = :inv_id"), {"inv_id": db_inv.id})
                await session.execute(text("DELETE FROM sales_invoices WHERE id = :inv_id"), {"inv_id": db_inv.id})
                await session.commit()
            await _cleanup_test_warehouse_and_product(session, canonical_wh, prod)


@pytest.mark.asyncio
async def test_sales_return_creates_return_inward_movement():
    """
    Controlled transactional test:
    1. Create a sales return.
    2. Assert RETURN_INWARD movement with positive quantity is recorded.
    3. Clean up test records to preserve DB cleanliness.
    """
    session_factory = get_company_sessionmaker("smriti001")

    async with session_factory() as session:
        tenant_ctx = TenantContext(
            company_id="COMP-001",
            branch_id="MAIN",
        )
        sales_svc = SalesService(session, tenant_ctx)
        orig_inv = None

        canonical_wh, prod = await _ensure_test_warehouse_and_product(
            session, "COMP-001", "MAIN"
        )
        prod.mrp = Decimal("500.00")
        prod.stock = Decimal("100.00")
        await session.flush()

        source_invoice_no = f"INV-RETURN-SOURCE-{uuid.uuid4().hex[:6]}"
        orig_inv = await sales_svc.create_sales_invoice(
            SalesInvoiceCreate(
                invoice_no=source_invoice_no,
                date=datetime.now(timezone.utc).date(),
                warehouse_id=canonical_wh.id,
                customer_name="Return Source Customer",
                status="Completed",
                payment_status="Paid",
                items=[
                    SalesInvoiceItemCreate(
                        product_id=prod.id,
                        code=prod.code,
                        name=prod.name,
                        quantity=Decimal("1.00"),
                        price=prod.mrp,
                        gst_rate=Decimal("18.00"),
                    )
                ],
            )
        )
        orig_inv.status = "PAID"
        orig_inv.paid_amount = orig_inv.grand_total
        orig_inv.balance_amount = Decimal("0.00")
        await session.flush()

        item_res = await session.execute(
            select(SalesInvoiceItem).filter(
                SalesInvoiceItem.invoice_id == orig_inv.id,
                SalesInvoiceItem.product_id.isnot(None)
            ).limit(1)
        )
        inv_item = item_res.scalars().first()
        if not inv_item:
            await utmih_delete_stock_movements(
                session,
                "reference_doc_id = :inv_id OR reference_doc_id = :inv_no",
                {"inv_id": orig_inv.id, "inv_no": source_invoice_no},
            )
            await session.execute(
                text("DELETE FROM sales_invoice_items WHERE invoice_id = :inv_id"),
                {"inv_id": orig_inv.id},
            )
            await session.execute(text("DELETE FROM sales_invoices WHERE id = :inv_id"), {"inv_id": orig_inv.id})
            await session.commit()
            await _cleanup_test_warehouse_and_product(session, canonical_wh, prod)
            pytest.skip("No line item found on invoice")

        res = await session.execute(
            select(Product).filter(
                Product.id == inv_item.product_id,
                Product.is_deleted == False
            )
        )
        invoice_product = res.scalars().first()
        if not invoice_product:
            await utmih_delete_stock_movements(
                session,
                "reference_doc_id = :inv_id OR reference_doc_id = :inv_no",
                {"inv_id": orig_inv.id, "inv_no": source_invoice_no},
            )
            await session.execute(
                text("DELETE FROM sales_invoice_items WHERE invoice_id = :inv_id"),
                {"inv_id": orig_inv.id},
            )
            await session.execute(text("DELETE FROM sales_invoices WHERE id = :inv_id"), {"inv_id": orig_inv.id})
            await session.commit()
            await _cleanup_test_warehouse_and_product(session, canonical_wh, prod)
            pytest.skip("Product on invoice not found")

        return_qty = min(Decimal("1.00"), inv_item.quantity)
        return_price = inv_item.price or Decimal("100.00")
        return_gst = inv_item.gst_rate or Decimal("18.00")
        return_tax = (return_price * return_qty * return_gst / Decimal("100.00")).quantize(Decimal("0.01"))
        return_total = (return_price * return_qty) + return_tax

        test_ret_id = f"sr-{uuid.uuid4().hex[:8]}"
        test_ret_no = f"RET-TEST-{uuid.uuid4().hex[:6]}"
        return_in = SalesReturnCreate(
            id=test_ret_id,
            return_no=test_ret_no,
            original_invoice_id=orig_inv.id,
            date=datetime.now(timezone.utc).date(),
            status="Draft",
            items=[
                SalesReturnItemCreate(
                    product_id=invoice_product.id,
                    code=invoice_product.code,
                    name=invoice_product.name,
                    quantity=return_qty,
                    price=return_price,
                    gst_rate=return_gst,
                    tax_amount=return_tax,
                    total_amount=return_total,
                )
            ]
        )

        db_ret = None
        lifecycle_user = User(
            id=f"usr-return-{uuid.uuid4().hex[:12]}",
            username=f"ci-return-{uuid.uuid4().hex[:12]}",
            hashed_password="ci-test-user",
            role=UserRole.SYSADMIN,
            is_active=True,
            is_deleted=False,
        )
        try:
            db_ret = await sales_svc.create_sales_return(return_in)
            assert db_ret.id is not None

            session.add(lifecycle_user)
            await session.flush()

            for action in ("SUBMIT", "APPROVE", "PROCESS"):
                await UniversalLifecycleEngine.execute_transition(
                    db=session,
                    tenant_ctx=tenant_ctx,
                    user=lifecycle_user,
                    ctx=LifecycleTransitionContext(
                        doc_type="SalesReturn",
                        doc_id=db_ret.id,
                        action=action,
                    ),
                )

            # Verify RETURN_INWARD movement
            stmt = select(StockMovement).filter(
                StockMovement.reference_doc_id == db_ret.id,
                StockMovement.movement_type == "RETURN_INWARD",
                StockMovement.is_deleted == False
            )
            mv_res = await session.execute(stmt)
            movement = mv_res.scalars().first()

            assert movement is not None
            assert movement.movement_type == "RETURN_INWARD"
            assert movement.quantity == return_qty
            assert movement.company_id == "COMP-001"
            assert movement.branch_id == "MAIN"
        finally:
            if db_ret:
                await utmih_delete_stock_movements(session, "reference_doc_id = :ret_id", {"ret_id": db_ret.id})
                await session.execute(text("DELETE FROM sales_return_items WHERE return_id = :ret_id"), {"ret_id": db_ret.id})
                await session.execute(text("DELETE FROM sales_returns WHERE id = :ret_id"), {"ret_id": db_ret.id})
            if orig_inv:
                await utmih_delete_stock_movements(
                    session,
                    "reference_doc_id = :inv_id OR reference_doc_id = :inv_no",
                    {"inv_id": orig_inv.id, "inv_no": source_invoice_no},
                )
                await session.execute(
                    text("DELETE FROM sales_invoice_items WHERE invoice_id = :inv_id"),
                    {"inv_id": orig_inv.id},
                )
                await session.execute(
                    text("DELETE FROM sales_invoices WHERE id = :inv_id"),
                    {"inv_id": orig_inv.id},
                )
            await session.execute(
                text("DELETE FROM users WHERE id = :user_id"),
                {"user_id": lifecycle_user.id},
            )
            await session.commit()
            await _cleanup_test_warehouse_and_product(session, canonical_wh, prod)


@pytest.mark.asyncio
async def test_no_stock_product_creates_no_movement():
    """
    Verifies that items with tracking_mode == 'No-stock' do NOT create stock movements.
    """
    session_factory = get_company_sessionmaker("smriti001")

    async with session_factory() as session:
        tenant_ctx = TenantContext(
            company_id="COMP-001",
            branch_id="MAIN",
        )
        sales_svc = SalesService(session, tenant_ctx)

        # Create a temporary non-stock product
        prod_id = f"prod-nostock-{uuid.uuid4().hex[:6]}"
        prod = Product(
            id=prod_id,
            uuid=str(uuid.uuid4()),
            company_id="COMP-001",
            branch_id="MAIN",
            code=f"SRV-{uuid.uuid4().hex[:4]}",
            name="Delivery / Service Charge",
            category="Services",
            barcode=f"BC-{uuid.uuid4().hex[:8]}",
            tracking_mode="No-stock",
            price=Decimal("50.00"),
            stock=Decimal("0.00"),
        )
        session.add(prod)
        await session.flush()

        test_inv_no = f"INV-SRV-{uuid.uuid4().hex[:6]}"
        invoice_in = SalesInvoiceCreate(
            invoice_no=test_inv_no,
            date=datetime.now(timezone.utc).date(),
            customer_name="Service Customer",
            status="Completed",
            payment_status="Paid",
            items=[
                SalesInvoiceItemCreate(
                    product_id=prod.id,
                    code=prod.code,
                    name=prod.name,
                    quantity=Decimal("1.00"),
                    price=Decimal("50.00"),
                    gst_rate=Decimal("18.00"),
                )
            ]
        )

        db_inv = None
        try:
            db_inv = await sales_svc.create_sales_invoice(invoice_in)
            assert db_inv.id is not None

            # Verify NO movement created for No-stock item
            stmt = select(StockMovement).filter(
                StockMovement.reference_doc_id == db_inv.id,
                StockMovement.is_deleted == False
            )
            mv_res = await session.execute(stmt)
            movements = list(mv_res.scalars().all())
            assert len(movements) == 0
        finally:
            if db_inv:
                await session.execute(text("DELETE FROM sales_invoice_items WHERE invoice_id = :inv_id"), {"inv_id": db_inv.id})
                await session.execute(text("DELETE FROM sales_invoices WHERE id = :inv_id"), {"inv_id": db_inv.id})
            await session.execute(text("DELETE FROM products WHERE id = :prod_id"), {"prod_id": prod_id})
            await session.commit()


async def _ensure_test_warehouse_and_product(session, company_id="COMP-001", branch_id="MAIN"):
    """
    Creates an isolated Warehouse and stock-tracked Product with ledgered opening stock.
    """
    from app.models.inventory import Product, Warehouse
    from app.services.stock_ledger import StockLedger

    suffix = uuid.uuid4().hex[:12].upper()
    canonical_wh = Warehouse(
        id=f"wh-test-{suffix}",
        uuid=str(uuid.uuid4()),
        company_id=company_id,
        branch_id=branch_id,
        code=f"WH-TEST-{suffix}",
        name="CI Test Warehouse",
        state="Maharashtra",
        pincode="400001",
        is_active=True,
        is_deleted=False,
    )
    prod = Product(
        id=f"prod-test-{suffix}",
        uuid=str(uuid.uuid4()),
        company_id=company_id,
        branch_id=branch_id,
        code=f"PRD-TEST-{suffix}",
        name="CI Test Product",
        category="General",
        barcode=f"BC-TEST-{suffix}",
        tracking_mode="Batch",
        price=Decimal("500.00"),
        mrp=Decimal("500.00"),
        stock=Decimal("100.00"),
        is_active=True,
        is_deleted=False,
    )
    session.add_all([canonical_wh, prod])
    await session.flush()

    await StockLedger.post_admin_opening_stock(
        session=session,
        company_id=company_id,
        product_id=prod.id,
        quantity=Decimal("100.00"),
        reason="Seed opening stock for sales movement ledger test",
        warehouse_id=canonical_wh.id,
        batch_no="BATCH-OPENING",
    )

    return canonical_wh, prod


async def _cleanup_test_warehouse_and_product(session, warehouse, product):
    await utmih_delete_stock_movements(
        session,
        "product_id = :product_id",
        {"product_id": product.id},
    )
    await session.execute(
        text("DELETE FROM product_batch_stocks WHERE product_id = :product_id"),
        {"product_id": product.id},
    )
    await session.execute(text("DELETE FROM products WHERE id = :product_id"), {"product_id": product.id})
    await session.execute(text("DELETE FROM warehouses WHERE id = :warehouse_id"), {"warehouse_id": warehouse.id})
    await session.commit()


@pytest.mark.asyncio
async def test_repeated_processing_does_not_create_duplicates():
    """
    Verifies that calling create_sales_invoice idempotently returns the existing invoice
    without creating duplicate stock movements.
    """
    session_factory = get_company_sessionmaker("smriti001")

    async with session_factory() as session:
        tenant_ctx = TenantContext(
            company_id="COMP-001",
            branch_id="MAIN",
        )
        sales_svc = SalesService(session, tenant_ctx)

        canonical_wh, prod = await _ensure_test_warehouse_and_product(session, "COMP-001", "MAIN")
        canonical_warehouse_id = canonical_wh.id

        test_inv_no = f"INV-IDEMP-{uuid.uuid4().hex[:6]}"
        invoice_in = SalesInvoiceCreate(
            invoice_no=test_inv_no,
            date=datetime.now(timezone.utc).date(),
            warehouse_id=canonical_wh.id,
            customer_name="Idempotent Customer",
            status="Completed",
            payment_status="Paid",
            items=[
                SalesInvoiceItemCreate(
                    product_id=prod.id,
                    code=prod.code,
                    name=prod.name,
                    quantity=Decimal("1.00"),
                    price=prod.mrp,
                    gst_rate=Decimal("18.00"),
                )
            ]
        )

        db_inv1 = None
        try:
            # First call
            db_inv1 = await sales_svc.create_sales_invoice(invoice_in, idempotency_key=f"idemp-{test_inv_no}")
            assert db_inv1.id is not None

            # Second repeated call with same invoice_no
            db_inv2 = await sales_svc.create_sales_invoice(invoice_in, idempotency_key=f"idemp-{test_inv_no}")
            assert db_inv2.id == db_inv1.id

            # Verify exactly ONE movement exists for this invoice
            stmt = select(StockMovement).filter(
                StockMovement.reference_doc_id == db_inv1.id,
                StockMovement.is_deleted == False
            )
            mv_res = await session.execute(stmt)
            movements = list(mv_res.scalars().all())
            assert len(movements) == 1
        finally:
            if db_inv1:
                await utmih_delete_stock_movements(session, "reference_doc_id = :inv_id OR reference_doc_id = :inv_no", {"inv_id": db_inv1.id, "inv_no": test_inv_no})
                await session.execute(text("DELETE FROM sales_invoice_items WHERE invoice_id = :inv_id"), {"inv_id": db_inv1.id})
                await session.execute(text("DELETE FROM sales_invoices WHERE id = :inv_id"), {"inv_id": db_inv1.id})
                await session.commit()
            await _cleanup_test_warehouse_and_product(session, canonical_wh, prod)



@pytest.mark.asyncio
async def test_stock_movement_ledger_live_api_runtime_response():
    """
    RUNTIME VERIFICATION TEST:
    1. Create a live completed sales invoice in a controlled session.
    2. Request GET /api/v1/inventory/ledger and GET /api/v1/inventory/stock-movements.
    3. Assert the actual API responses contain validated movement rows with OUTWARD_SALE,
       correct quantity, canonical reference_doc_id, and tenant scope.
    4. Clean up test records completely.
    """
    async with async_session() as control_session:
        branch_result = await control_session.execute(
            select(Branch.id).where(
                Branch.company_id == "COMP-001",
                Branch.is_default.is_(True),
                Branch.is_deleted.is_(False),
                Branch.is_active.is_(True),
            )
        )
        default_branch_id = branch_result.scalar_one()

    session_factory = get_company_sessionmaker("smriti001")

    async with session_factory() as session:
        tenant_ctx = TenantContext(
            company_id="COMP-001",
            branch_id=default_branch_id,
        )
        sales_svc = SalesService(session, tenant_ctx)

        canonical_wh, prod = await _ensure_test_warehouse_and_product(
            session, "COMP-001", default_branch_id
        )
        canonical_warehouse_id = canonical_wh.id
        prod.stock = Decimal("100.00")
        if prod.mrp is not None and prod.mrp < Decimal("250.00"):
            prod.mrp = Decimal("500.00")
        await session.flush()

        test_inv_no = f"INV-RUNTIME-{uuid.uuid4().hex[:6]}"
        invoice_in = SalesInvoiceCreate(
            invoice_no=test_inv_no,
            date=datetime.now(timezone.utc).date(),
            warehouse_id=canonical_wh.id,
            customer_name="Runtime Verification Customer",
            status="Completed",
            payment_status="Paid",
            items=[
                SalesInvoiceItemCreate(
                    product_id=prod.id,
                    code=prod.code,
                    name=prod.name,
                    quantity=Decimal("2.00"),
                    price=prod.mrp,
                    gst_rate=Decimal("18.00"),
                )
            ]
        )

        db_inv = None
        try:
            db_inv = await sales_svc.create_sales_invoice(invoice_in)
            assert db_inv.id is not None
            await session.commit()

            transport = ASGITransport(app=app)
            previous_company_db_override = app.dependency_overrides.get(get_company_db)

            async def use_isolated_company_database():
                async with session_factory() as api_session:
                    yield api_session

            app.dependency_overrides[get_company_db] = use_isolated_company_database
            try:
                async with AsyncClient(transport=transport, base_url="http://test") as client:
                    api_res = await client.get(
                        f"/api/v1/inventory/ledger?reference_doc_id={db_inv.id}",
                        headers=_get_auth_headers(branch_id=default_branch_id)
                    )
                    assert api_res.status_code == 200
                    res_data = api_res.json()
                    rows = res_data["items"] if isinstance(res_data, dict) else res_data
                    assert len(rows) == 1, f"Expected 1 movement row from API, got {len(rows)}"

                    row = rows[0]
                    assert row["movement_type"] == "OUTWARD_SALE"
                    assert row["product_id"] == prod.id
                    assert float(row["quantity"]) == 2.0
                    assert row["reference_doc_type"] == "Sales Invoice"
                    assert row["reference_doc_id"] == db_inv.id
                    assert row["company_id"] == "COMP-001"
                    assert row["branch_id"] == default_branch_id
            finally:
                if previous_company_db_override is None:
                    app.dependency_overrides.pop(get_company_db, None)
                else:
                    app.dependency_overrides[get_company_db] = previous_company_db_override
        finally:
            if db_inv:
                await utmih_delete_stock_movements(session, "reference_doc_id = :inv_id OR reference_doc_id = :inv_no", {"inv_id": db_inv.id, "inv_no": test_inv_no})
                await session.execute(text("DELETE FROM sales_invoice_items WHERE invoice_id = :inv_id"), {"inv_id": db_inv.id})
                await session.execute(text("DELETE FROM sales_invoices WHERE id = :inv_id"), {"inv_id": db_inv.id})
                await session.commit()
            await _cleanup_test_warehouse_and_product(session, canonical_wh, prod)



def test_historical_apply_all_5_guards(tmp_path):
    """
    Verifies that running historical reconciliation with apply enforces all 5 safety requirements.
    """
    dummy_report = str(tmp_path / "valid_dry_run.json")
    with open(dummy_report, "w", encoding="utf-8") as f:
        f.write('{"status": "COMPLETED", "mode": "dry-run"}')

    dummy_backup = str(tmp_path / "pre_migration_backup.sql")
    with open(dummy_backup, "w", encoding="utf-8") as f:
        f.write("-- valid backup")

    # Guard 1: Missing dry-run report
    with pytest.raises(ValueError, match="CRITICAL GUARD 1/5: Apply mode requires a verified pre-existing dry-run report"):
        run_historical_stock_reconciliation(
            database="smriti001",
            mode="apply",
            dry_run_report="non_existent_report.json",
        )

    # Guard 2: Missing backup file
    with pytest.raises(ValueError, match="CRITICAL GUARD 2/5: Apply mode requires a verified pre-migration backup file"):
        run_historical_stock_reconciliation(
            database="smriti001",
            mode="apply",
            dry_run_report=dummy_report,
            backup_file="non_existent_backup.sql",
        )

    # Guard 3: Missing review of missing mappings
    with pytest.raises(ValueError, match="CRITICAL GUARD 3/5: Apply mode requires explicit flag '--review-missing-mappings CONFIRMED_REVIEWED'"):
        run_historical_stock_reconciliation(
            database="smriti001",
            mode="apply",
            dry_run_report=dummy_report,
            backup_file=dummy_backup,
            review_missing_mappings=None,
        )

    # Guard 4: Missing review of stock impact
    with pytest.raises(ValueError, match="CRITICAL GUARD 4/5: Apply mode requires explicit flag '--review-stock-impact CONFIRMED_REVIEWED'"):
        run_historical_stock_reconciliation(
            database="smriti001",
            mode="apply",
            dry_run_report=dummy_report,
            backup_file=dummy_backup,
            review_missing_mappings="CONFIRMED_REVIEWED",
            review_stock_impact=None,
        )

    # Guard 5: Missing exact operator confirmation text
    with pytest.raises(ValueError, match="CRITICAL GUARD 5/5: Apply mode requires exact confirmation text"):
        run_historical_stock_reconciliation(
            database="smriti001",
            mode="apply",
            dry_run_report=dummy_report,
            backup_file=dummy_backup,
            review_missing_mappings="CONFIRMED_REVIEWED",
            review_stock_impact="CONFIRMED_REVIEWED",
            confirm_historical_posting="WRONG_CONFIRMATION",
        )
