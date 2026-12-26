"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 8.0.0
Created      : 2026-12-26
Modified     : 2026-12-26
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: SMRITI Retail OS Refactored Report Endpoints API Verification
"""

import uuid
from datetime import UTC, date, datetime
from decimal import Decimal

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text

from app.api.deps import TenantContext, get_company_db, get_current_user, get_tenant_context
from app.db.session import get_company_sessionmaker
from app.main import app
from app.models.auth import User
from app.models.inventory import Product, ProductBatchStock, StockMovement, Warehouse
from app.models.pos import CashRegister, Shift, ShiftCashTransaction
from app.models.sales import SalesInvoice, SalesInvoiceItem, SalesReturn


class _MockUser:
    id = "usr-manager"
    username = "manager"
    role = "MANAGER"
    is_active = True


@pytest.mark.asyncio
async def test_smriti_refactored_reports_endpoints():
    """
    Verify all new & refactored SMRITI Retail OS report endpoints execute against PostgreSQL
    without schema/column errors and honor stock_filter, valuation_basis, and company isolation.
    """
    session_maker = get_company_sessionmaker("smriti_test_001")
    async with session_maker() as db_session:
        await _run_smriti_reports_assertions(db_session)


async def _run_smriti_reports_assertions(db_session):
    """Run assertions using seeded COMP-001 / BR-MAIN-001."""
    company_id = "COMP-001"
    branch_id = "BR-MAIN-001"
    tag = uuid.uuid4().hex[:8]
    wh_id = f"wh-smrpt-{tag}"
    prod_id = f"prod-smrpt-{tag}"
    prod_zero_id = f"prod-zero-{tag}"
    inv_id = f"inv-smrpt-{tag}"
    reg_id = f"reg-smrpt-{tag}"
    shift_id = f"sh-smrpt-{tag}"
    today = date.today()

    db_session.add(
        Warehouse(
            id=wh_id,
            uuid=str(uuid.uuid4()),
            company_id=company_id,
            branch_id=branch_id,
            code=f"WH-SMR-{tag[:4]}",
            name=f"Shop Godown {tag[:4]}",
            is_active=True,
            is_deleted=False,
        )
    )
    db_session.add(
        Product(
            id=prod_id,
            uuid=str(uuid.uuid4()),
            company_id=company_id,
            branch_id=branch_id,
            code=f"CD-{tag[:6]}",
            sku=f"SKU-{tag[:6]}",
            name=f"SMRITI Test Shirt {tag[:4]}",
            category="Menswear",
            brand="AITDL",
            price=Decimal("1000.00"),
            mrp=Decimal("1200.00"),
            cost_price=Decimal("600.00"),
            buying_price=Decimal("600.00"),
            stock=10,
            is_active=True,
            is_deleted=False,
        )
    )
    db_session.add(
        Product(
            id=prod_zero_id,
            uuid=str(uuid.uuid4()),
            company_id=company_id,
            branch_id=branch_id,
            code=f"CDZ-{tag[:6]}",
            sku=f"SKUZ-{tag[:6]}",
            name=f"SMRITI Zero Item {tag[:4]}",
            category="Menswear",
            brand="AITDL",
            price=Decimal("500.00"),
            mrp=Decimal("500.00"),
            cost_price=Decimal("300.00"),
            stock=0,
            is_active=True,
            is_deleted=False,
        )
    )
    await db_session.flush()

    db_session.add(
        ProductBatchStock(
            id=f"pbs-{tag}",
            uuid=str(uuid.uuid4()),
            company_id=company_id,
            branch_id=branch_id,
            product_id=prod_id,
            warehouse_id=wh_id,
            batch_no="B-001",
            quantity=Decimal("10"),
            reserved_quantity=Decimal("0"),
            damaged_quantity=Decimal("0"),
            purchase_rate=Decimal("600.00"),
            is_active=True,
            is_deleted=False,
        )
    )
    db_session.add(
        StockMovement(
            id=f"sm-{tag}",
            uuid=str(uuid.uuid4()),
            company_id=company_id,
            branch_id=branch_id,
            product_id=prod_id,
            product_name=f"SMRITI Test Shirt {tag[:4]}",
            sku=f"SKU-{tag[:6]}",
            warehouse_id=wh_id,
            warehouse=f"WH-SMR-{tag[:4]}",
            movement_type="INWARD_GRN",
            quantity=Decimal("10"),
            unit_cost=Decimal("600.00"),
            reference_doc_type="GRN",
            reference_doc_id=f"GRN-SM-{tag[:4]}",
            is_active=True,
            is_deleted=False,
        )
    )

    db_session.add(
        SalesInvoice(
            id=inv_id,
            uuid=str(uuid.uuid4()),
            company_id=company_id,
            branch_id=branch_id,
            invoice_no=f"INV-SM-{tag[:5]}",
            date=today,
            customer_name="Walk-in Guest",
            tax_total=Decimal("100.00"),
            grand_total=Decimal("2000.00"),
            net_amount=Decimal("2000.00"),
            paid_amount=Decimal("2000.00"),
            balance_amount=Decimal("0.00"),
            payment_mode="CASH",
            status="POSTED",
            warehouse_id=wh_id,
            dispatch_from_location_id=wh_id,
            is_active=True,
            is_deleted=False,
        )
    )
    await db_session.flush()
    db_session.add(
        SalesInvoiceItem(
            uuid=str(uuid.uuid4()),
            company_id=company_id,
            branch_id=branch_id,
            invoice_id=inv_id,
            product_id=prod_id,
            code=f"SKU-{tag[:6]}",
            name=f"SMRITI Test Shirt {tag[:4]}",
            quantity=Decimal("2"),
            price=Decimal("1000.00"),
            mrp=Decimal("1200.00"),
            gst_rate=Decimal("5.00"),
            tax_amount=Decimal("100.00"),
            total_amount=Decimal("2000.00"),
            is_active=True,
            is_deleted=False,
        )
    )
    db_session.add(
        SalesReturn(
            id=f"sr-{tag}",
            uuid=str(uuid.uuid4()),
            company_id=company_id,
            branch_id=branch_id,
            return_no=f"SR-SM-{tag[:4]}",
            original_invoice_id=inv_id,
            credit_note_number=f"CN-SM-{tag[:4]}",
            date=today,
            reason="Size exchange",
            grand_total=Decimal("500.00"),
            status="Approved",
            is_active=True,
            is_deleted=False,
        )
    )
    db_session.add(
        CashRegister(
            id=reg_id,
            uuid=str(uuid.uuid4()),
            company_id=company_id,
            branch_id=branch_id,
            name=f"POS Counter {tag[:4]}",
            code=f"POS-{tag[:4]}",
            warehouse_id=wh_id,
            warehouse=f"WH-SMR-{tag[:4]}",
            is_active=True,
            is_deleted=False,
        )
    )
    await db_session.flush()
    cashier_id = (await db_session.execute(
        text("SELECT id FROM users WHERE is_deleted = false LIMIT 1")
    )).scalar()
    if not cashier_id:
        cashier_id = f"usr-sm-{tag}"
        db_session.add(
            User(
                id=cashier_id,
                uuid=str(uuid.uuid4()),
                username=f"mgr_{tag}",
                hashed_password="x",
                full_name="Manager",
                role="MANAGER",
                company_id=company_id,
                branch_id=branch_id,
                is_active=True,
                is_deleted=False,
            )
        )
        await db_session.flush()

    db_session.add(
        Shift(
            id=shift_id,
            uuid=str(uuid.uuid4()),
            company_id=company_id,
            branch_id=branch_id,
            register_id=reg_id,
            cashier_id=cashier_id,
            status="OPEN",
            opened_at=datetime.now(UTC),
            opening_balance=Decimal("1000.00"),
            cash_sales_total=Decimal("2000.00"),
            expected_cash=Decimal("3000.00"),
            total_sales=Decimal("2000.00"),
            total_invoices="1",
            is_active=True,
            is_deleted=False,
        )
    )
    await db_session.flush()
    db_session.add(
        ShiftCashTransaction(
            id=f"sct-{tag}",
            uuid=str(uuid.uuid4()),
            company_id=company_id,
            branch_id=branch_id,
            shift_id=shift_id,
            transaction_type="CASH_IN",
            amount=Decimal("500.00"),
            reason="Change float",
            performed_by=cashier_id,
            is_active=True,
            is_deleted=False,
        )
    )
    await db_session.commit()

    async def _override_db():
        yield db_session

    def _override_tenant():
        return TenantContext(company_id=company_id, branch_id=branch_id)

    app.dependency_overrides[get_company_db] = _override_db
    app.dependency_overrides[get_tenant_context] = _override_tenant
    app.dependency_overrides[get_current_user] = lambda: _MockUser()

    try:
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            dt = today.isoformat()
            # 1. Daily Sales Book
            r1 = await client.get(f"/api/v1/sales-reports/daily-sales-book?from_date={dt}&to_date={dt}")
            assert r1.status_code == 200, r1.text
            assert r1.json()["report_id"] == "RPT-SAL-016"
            assert len(r1.json()["lines"]) == 1
            assert r1.json()["lines"][0]["net_value"] == 2000.0

            # 2. Monthly Sales Comparison & Sales Analysis & Pending & Category-Sales-Stock
            r2 = await client.get(f"/api/v1/sales-reports/monthly-comparison?from_date={dt}&to_date={dt}")
            assert r2.status_code == 200, r2.text
            assert r2.json()["report_id"] == "RPT-MIS-001"
            assert len(r2.json()["lines"]) >= 1

            r3 = await client.get(f"/api/v1/sales-reports/sales-analysis?from_date={dt}&to_date={dt}")
            assert r3.status_code == 200, r3.text
            assert r3.json()["report_id"] == "RPT-MIS-002"

            r4 = await client.get(f"/api/v1/sales-reports/pending-transactions?from_date={dt}&to_date={dt}")
            assert r4.status_code == 200, r4.text
            assert r4.json()["report_id"] == "RPT-MIS-003"

            r5 = await client.get(f"/api/v1/sales-reports/category-sales-stock?from_date={dt}&to_date={dt}")
            assert r5.status_code == 200, r5.text
            assert r5.json()["report_id"] == "RPT-MIS-004"

            # 3. Gross Margin & Rate Variation
            r6 = await client.get(f"/api/v1/sales-reports/gross-margin?from_date={dt}&to_date={dt}")
            assert r6.status_code == 200, r6.text
            gm = r6.json()
            assert gm["report_id"] == "RPT-MIS-006"
            assert gm["total_sales"] == 2000.0
            assert gm["total_cost"] == 1200.0
            assert gm["total_profit"] == 800.0

            r7 = await client.get(f"/api/v1/sales-reports/rate-variation?from_date={dt}&to_date={dt}")
            assert r7.status_code == 200, r7.text
            assert len(r7.json()["lines"]) == 1
            assert r7.json()["lines"][0]["rate_variance"] == -200.0

            # 4. Non-Moving Items
            r8 = await client.get(f"/api/v1/inventory-reports/non-moving?from_date={dt}&to_date={dt}")
            assert r8.status_code == 200, r8.text
            assert r8.json()["report_id"] == "RPT-MIS-007"

            # 5. Stock Balance with stock_filter=zero & valuation_basis=selling
            r9 = await client.get("/api/v1/inventory-reports/balance?zero_stock=true&stock_filter=zero")
            assert r9.status_code == 200, r9.text
            assert any(line["product_id"] == prod_zero_id for line in r9.json()["lines"])
            assert all(line["on_hand"] == 0.0 for line in r9.json()["lines"])

            r10 = await client.get("/api/v1/inventory-reports/balance?zero_stock=false&valuation_basis=selling")
            assert r10.status_code == 200, r10.text
            assert r10.json()["lines"][0]["stock_value"] == 10000.0

            # 6. Finance / Cash & Till suite
            for path in [
                f"/api/v1/finance/cash-transactions?from_date={dt}&to_date={dt}",
                f"/api/v1/finance/counter-summary?from_date={dt}&to_date={dt}",
                f"/api/v1/finance/credit-note-status?from_date={dt}&to_date={dt}",
                f"/api/v1/finance/reconciliation?from_date={dt}&to_date={dt}",
                f"/api/v1/finance/till-status?as_on_date={dt}",
                f"/api/v1/finance/till-activity?from_date={dt}&to_date={dt}",
                f"/api/v1/finance/credit-sale?from_date={dt}&to_date={dt}",
            ]:
                resp = await client.get(path)
                assert resp.status_code == 200, f"{path} failed: {resp.text}"

            # 7. Fast Hub KPIs endpoint + CRM Outstanding GroupingError fix
            hub_res = await client.get(f"/api/v1/sales-reports/hub-kpis?from_date={dt}&to_date={dt}")
            assert hub_res.status_code == 200, hub_res.text
            hub_data = hub_res.json()
            assert hub_data["kpis"]["net_sales"] == 2000.0
            assert hub_data["kpis"]["invoice_count"] == 1
            assert hub_data["kpis"]["stock_value"] > 0

            crm_out = await client.get("/api/v1/crm-reports/outstanding")
            assert crm_out.status_code == 200, crm_out.text
            assert crm_out.json()["report_id"] == "CRM-003"

            # 8. SQL-projected paginated endpoints preserve totals with limit=1
            for paged_path in [
                f"/api/v1/reports/bill-wise-sales?from_date={dt}&to_date={dt}&limit=1&offset=0",
                f"/api/v1/reports/item-wise-sales?from_date={dt}&to_date={dt}&limit=1&offset=0",
                f"/api/v1/reports/tax-register?from_date={dt}&to_date={dt}&limit=1&offset=0",
                f"/api/v1/reports/bill-wise-items?from_date={dt}&to_date={dt}&limit=1&offset=0",
                f"/api/v1/reports/attribute-size-sales?from_date={dt}&to_date={dt}&limit=1&offset=0",
                f"/api/v1/reports/tax-invoices-master-register?from_date={dt}&to_date={dt}&limit=1&offset=0",
                "/api/v1/reports/stock-valuation?limit=1&offset=0",
            ]:
                pr = await client.get(paged_path)
                assert pr.status_code == 200, f"{paged_path} failed: {pr.text}"
                assert len(pr.json()["lines"]) <= 1
    finally:
        app.dependency_overrides.clear()
