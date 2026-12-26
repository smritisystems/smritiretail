"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 6.16.0
Created      : 2026-08-23
Modified     : 2026-08-23
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Internal
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))


import pytest
from conftest import utmih_delete_stock_movements
from fastapi import HTTPException
from decimal import Decimal
from sqlalchemy import delete, select
import uuid

from app.db.session import get_company_sessionmaker
from app.db.tenant_harness import EphemeralTenantHarness
from app.models.crm import Customer
from app.models.inventory import Product, ProductBatchStock, StockMovement, Warehouse
from app.models.sales import SalesInvoice, SalesInvoiceItem
from app.models.tenant import Branch, Company
from app.services.sales_ledger_svc import UnifiedSalesLedgerService
from app.services.stock_ledger import InternalCost, MovementRequest, StockLedger


@pytest.fixture(scope="module")
def isolated_company_database():
    """Provide a disposable second Company DB for isolation assertions."""
    db_name = EphemeralTenantHarness.generate_ephemeral_db_name()
    EphemeralTenantHarness.create_ephemeral_database(db_name)
    try:
        EphemeralTenantHarness.run_alembic_upgrade(db_name, "head")
        yield db_name
    finally:
        EphemeralTenantHarness.drop_ephemeral_database(db_name)


@pytest.fixture(scope="module")
def isolated_company_sessionmaker(isolated_company_database):
    return EphemeralTenantHarness.get_ephemeral_sessionmaker(isolated_company_database)


async def _cleanup_test_sales(session):
    await utmih_delete_stock_movements(
        session,
        "remarks LIKE :remarks OR product_id = :prod_id",
        {"remarks": "%TEST-INV%", "prod_id": "prod_sales_test_01"},
    )
    await session.execute(delete(ProductBatchStock).where(ProductBatchStock.product_id == "prod_sales_test_01"))
    invoice_ids = select(SalesInvoice.id).where(SalesInvoice.invoice_no.like("TEST-INV-%"))
    await session.execute(delete(SalesInvoiceItem).where(SalesInvoiceItem.invoice_id.in_(invoice_ids)))
    await session.execute(delete(SalesInvoice).where(SalesInvoice.invoice_no.like("TEST-INV-%")))


@pytest.fixture(autouse=True)
async def cleanup_and_setup_test_sales(isolated_company_database, isolated_company_sessionmaker):
    """Clean up and set up test customer, dispatch warehouse, opening stock, and test sales invoices."""
    test_databases = [
        ("smriti_test_001", get_company_sessionmaker("smriti_test_001")),
        (isolated_company_database, isolated_company_sessionmaker),
    ]
    for db, session_factory in test_databases:
        async with session_factory() as session:
            if db == isolated_company_database:
                if not (await session.execute(select(Company).where(Company.id == "COMP-001"))).scalar_one_or_none():
                    session.add(Company(id="COMP-001", name="Phase 2 Test Company", company_code="001"))
                if not (await session.execute(select(Branch).where(Branch.id == "MAIN"))).scalar_one_or_none():
                    session.add(Branch(id="MAIN", company_id="COMP-001", name="Main Branch", code="MAIN"))
                await session.flush()
            await _cleanup_test_sales(session)

            # Ensure valid dispatch warehouse exists for test tenant DB
            wh = (
                await session.execute(select(Warehouse).where(Warehouse.id == "WH-SALES-LEDGER-01"))
            ).scalar_one_or_none()
            if not wh:
                wh = Warehouse(
                    id="WH-SALES-LEDGER-01",
                    uuid=str(uuid.uuid4()),
                    company_id="COMP-001",
                    branch_id="MAIN",
                    code="WH-SL-01",
                    name="Sales Ledger Test Depot",
                    address="100 Ledger Park",
                    city="Mumbai",
                    state="Maharashtra",
                    pincode="400001",
                    is_active=True,
                    is_deleted=False,
                )
                session.add(wh)
                await session.flush()

            # Ensure test customer exists
            cust_stmt = select(Customer).where(Customer.id == "cust_sales_test_01")
            cust = (await session.execute(cust_stmt)).scalar_one_or_none()
            if not cust:
                cust = Customer(
                    id="cust_sales_test_01",
                    company_id="COMP-001",
                    code="CUST-TEST-01",
                    name="Apex Retail Traders Pvt Ltd",
                    mobile="9820011223",
                    gst_number="27AAACA1234A1Z5",
                    status="Active",
                    is_active=True,
                    is_deleted=False
                )
                session.add(cust)
            
            # Ensure test product exists
            prod_stmt = select(Product).where(Product.code == "PROD-SALES-TEST-01")
            prod = (await session.execute(prod_stmt)).scalar_one_or_none()
            if not prod:
                prod = Product(
                    id="prod_sales_test_01",
                    company_id="COMP-001",
                    code="PROD-SALES-TEST-01",
                    name="SMRITI Cotton Oxford Shirt",
                    category="Apparel",
                    barcode="8901112223334",
                    price=1000.00,
                    mrp=1200.00,
                    cost_price=500.00,
                    stock=0,
                    is_active=True,
                    is_deleted=False
                )
                session.add(prod)
                await session.flush()

            # Seed authoritative opening stock (50 units) via StockLedger so negative-stock rule stays intact
            await StockLedger.post(
                session,
                MovementRequest(
                    company_id="COMP-001",
                    branch_id="MAIN",
                    product_id=prod.id,
                    movement_type="OPENING_STOCK",
                    quantity=Decimal("50.00"),
                    reference_doc_type="OPENING_STOCK",
                    reference_doc_id=f"OPEN-SL-{uuid.uuid4().hex[:8]}",
                    warehouse_id=wh.id,
                    batch_no="DEFAULT",
                    internal_cost=InternalCost(unit_cost=Decimal("500.00"), cost_source="PRODUCT_COST"),
                    remarks="Opening stock for sales ledger tests",
                    source_module="TestFixture",
                    user="SYSTEM",
                ),
            )

            await session.commit()
    yield
    for _, session_factory in test_databases:
        async with session_factory() as session:
            await _cleanup_test_sales(session)
            await session.commit()


@pytest.mark.asyncio
async def test_b2b_sales_invoice_posting_and_stock_debit():
    """Verify B2B sales invoice creates immutable tax snapshots and posts outward stock movements."""
    session_factory = get_company_sessionmaker("smriti_test_001")
    async with session_factory() as session:
        prod_stmt = select(Product).where(Product.code == "PROD-SALES-TEST-01")
        prod = (await session.execute(prod_stmt)).scalar_one()

        invoice = await UnifiedSalesLedgerService.post_sales_invoice(
            session=session,
            company_id="COMP-001",
            branch_id="MAIN",
            warehouse_id="WH-SALES-LEDGER-01",
            invoice_no="TEST-INV-B2B-01",
            customer_id="cust_sales_test_01",
            customer_name="Maharashtra Retailers Association",
            customer_gstin="27AAACA1234A1Z5",
            is_interstate=False,
            payment_mode="CREDIT",
            items_data=[
                {
                    "product_id": prod.id,
                    "code": prod.code,
                    "name": prod.name,
                    "quantity": 5.0,
                    "price": 1000.00,
                    "mrp": 1200.00,
                    "disc_pct": 10.0,  # 10% disc -> Rate = 900.00
                    "gst_rate": 18.0,
                    "hsn_code": "620520"
                }
            ]
        )

        assert invoice is not None
        assert invoice.invoice_no == "TEST-INV-B2B-01"
        assert invoice.status == "Confirmed"
        assert len(invoice.items) == 1

        item = invoice.items[0]
        # 5 * 1000 * 0.90 = 4500.00 taxable
        assert float(item.taxable_value) == 4500.00
        # 4500 * 9% = 405.00 CGST and SGST
        assert float(item.cgst_amount) == 405.00
        assert float(item.sgst_amount) == 405.00
        assert float(item.igst_amount) == 0.00
        assert float(item.total_amount) == 5310.00

        # Verify stock movement ledger entry
        smv_stmt = select(StockMovement).where(
            StockMovement.reference_doc_id == invoice.id,
            StockMovement.movement_type == "OUTWARD_SALE"
        )
        smv = (await session.execute(smv_stmt)).scalar_one_or_none()
        assert smv is not None
        assert float(smv.quantity) == 5.0
        assert smv.product_id == "prod_sales_test_01"


@pytest.mark.asyncio
async def test_interstate_sales_invoice_igst_calculation():
    """Verify inter-state invoice correctly calculates and snapshots IGST."""
    session_factory = get_company_sessionmaker("smriti_test_001")
    async with session_factory() as session:
        prod_stmt = select(Product).where(Product.code == "PROD-SALES-TEST-01")
        prod = (await session.execute(prod_stmt)).scalar_one_or_none()

        invoice = await UnifiedSalesLedgerService.post_sales_invoice(
            session=session,
            company_id="COMP-001",
            branch_id="MAIN",
            warehouse_id="WH-SALES-LEDGER-01",
            invoice_no="TEST-INV-IGST-02",
            customer_id="cust_sales_test_01",
            customer_name="Gujarat Distribution Hub",
            customer_gstin="24AAACA9876B1Z2",
            is_interstate=True,
            items_data=[
                {
                    "product_id": prod.id,
                    "code": prod.code,
                    "name": prod.name,
                    "quantity": 2.0,
                    "price": 2000.00,
                    "disc_pct": 0.0,
                    "gst_rate": 18.0
                }
            ]
        )

        assert invoice is not None
        assert invoice.is_interstate is True
        item = invoice.items[0]
        # 2 * 2000 = 4000.00 taxable
        assert float(item.taxable_value) == 4000.00
        assert float(item.cgst_amount) == 0.00
        assert float(item.sgst_amount) == 0.00
        assert float(item.igst_amount) == 720.00
        assert float(item.total_amount) == 4720.00


@pytest.mark.asyncio
async def test_invoice_cancellation_and_stock_reversal():
    """Verify cancelling an invoice creates RETURN_INWARD movements and restores stock."""
    session_factory = get_company_sessionmaker("smriti_test_001")
    async with session_factory() as session:
        prod_stmt = select(Product).where(Product.code == "PROD-SALES-TEST-01")
        prod = (await session.execute(prod_stmt)).scalar_one_or_none()

        # 1. Post invoice
        invoice = await UnifiedSalesLedgerService.post_sales_invoice(
            session=session,
            company_id="COMP-001",
            branch_id="MAIN",
            warehouse_id="WH-SALES-LEDGER-01",
            invoice_no="TEST-INV-CANCEL-03",
            customer_id="cust_sales_test_01",
            items_data=[
                {
                    "product_id": prod.id,
                    "code": prod.code,
                    "name": prod.name,
                    "quantity": 3.0,
                    "price": 500.00,
                    "gst_rate": 12.0
                }
            ]
        )
        assert invoice.status == "Confirmed"
        inv_id = invoice.id

        # 2. Cancel invoice
        cancelled = await UnifiedSalesLedgerService.cancel_sales_invoice(
            session=session,
            company_id="COMP-001",
            invoice_no="TEST-INV-CANCEL-03",
            reason="Customer Order Cancelled",
            branch_id="MAIN",
        )
        assert cancelled.status == "Cancelled"

        # 3. Verify RETURN_INWARD movement exists
        rev_stmt = select(StockMovement).where(
            StockMovement.reference_doc_id == inv_id,
            StockMovement.movement_type == "RETURN_INWARD"
        )
        rev_smv = (await session.execute(rev_stmt)).scalar_one_or_none()
        assert rev_smv is not None
        assert float(rev_smv.quantity) == 3.0


@pytest.mark.asyncio
async def test_sales_invoice_tenant_isolation(isolated_company_database, isolated_company_sessionmaker):
    """Verify invoice posted in smriti_test_001 is absent in the isolated tenant DB."""
    session_001 = get_company_sessionmaker("smriti_test_001")
    session_002 = isolated_company_sessionmaker

    async with session_001() as s1:
        prod_stmt = select(Product).where(Product.code == "PROD-SALES-TEST-01")
        prod = (await s1.execute(prod_stmt)).scalar_one_or_none()
        inv_iso = await UnifiedSalesLedgerService.post_sales_invoice(
            session=s1,
            company_id="COMP-001",
            branch_id="MAIN",
            warehouse_id="WH-SALES-LEDGER-01",
            invoice_no="TEST-INV-ISO-04",
            customer_id="cust_sales_test_01",
            items_data=[
                {
                    "product_id": prod.id,
                    "code": prod.code,
                    "name": prod.name,
                    "quantity": 1.0,
                    "price": 100.0,
                    "gst_rate": 18.0,
                }
            ]
        )
        assert inv_iso is not None

    async with session_002() as s2:
        stmt2 = select(SalesInvoice).where(SalesInvoice.invoice_no == "TEST-INV-ISO-04")
        inv2 = (await s2.execute(stmt2)).scalar_one_or_none()
        assert inv2 is None, "Invoice from smriti_test_001 must not leak into the isolated tenant DB!"


@pytest.mark.asyncio
async def test_sales_ledger_rejects_sale_exceeding_opening_stock():
    """Negative rule proof: UnifiedSalesLedgerService still rejects sales when qty > on-hand stock."""
    session_factory = get_company_sessionmaker("smriti_test_001")
    async with session_factory() as session:
        prod = (await session.execute(select(Product).where(Product.code == "PROD-SALES-TEST-01"))).scalar_one()

        with pytest.raises(HTTPException) as exc_info:
            await UnifiedSalesLedgerService.post_sales_invoice(
                session=session,
                company_id="COMP-001",
                branch_id="MAIN",
                warehouse_id="WH-SALES-LEDGER-01",
                invoice_no="TEST-INV-INSUFFICIENT-05",
                customer_id="cust_sales_test_01",
                items_data=[
                    {
                        "product_id": prod.id,
                        "code": prod.code,
                        "name": prod.name,
                        "quantity": 100.0,
                        "price": 1000.00,
                        "gst_rate": 18.0,
                    }
                ],
            )
        assert exc_info.value.status_code == 400
        assert "INSUFFICIENT_STOCK" in str(exc_info.value.detail)
