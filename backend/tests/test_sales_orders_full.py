"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 3.30.0
Created      : 2026-08-27
Modified     : 2026-08-27
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Internal
"""

import uuid
from decimal import Decimal

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import delete
from sqlalchemy.future import select

from app.api.deps import get_company_db
from app.core.security import create_access_token
from app.db.session import async_session, get_company_sessionmaker
from app.main import app
from app.models.sales import SalesOrder, SalesOrderItem
from app.models.tenant import Branch


def _get_auth_headers(branch_id="BR-001"):
    token = create_access_token(data={
        "sub": "usr-super",
        "role": "SYSADMIN",
        "company_id": "COMP-001",
        "branch_id": branch_id,
        "tenant_id": "smriti001",
        "db_name": "smriti001",
        "is_active": True,
    })
    return {
        "Authorization": f"Bearer {token}",
        "X-Company-ID": "COMP-001",
        "X-Company-Code": "001",
        "X-Branch-ID": branch_id
    }


@pytest.mark.asyncio
async def test_sales_order_full_suite():
    """Verify Sales Order PDF, HTML Preview, 1-Click Invoice Conversion, and Fulfillment Variance."""
    
    async with async_session() as control_db:
        branch_result = await control_db.execute(
            select(Branch.id).where(
                Branch.company_id == "COMP-001",
                Branch.is_default.is_(True),
                Branch.is_deleted.is_(False),
                Branch.is_active.is_(True),
            )
        )
        default_branch_id = branch_result.scalar_one()

    # Create an isolated order instead of relying on seed data in the test database.
    sm = get_company_sessionmaker("smriti001")
    order_id = f"so-ci-{uuid.uuid4().hex[:12]}"
    order_no = f"SO-CI-{uuid.uuid4().hex[:12].upper()}"
    customer_name = "CI Sales Order Customer"
    async with sm() as db:
        order = SalesOrder(
            id=order_id,
            order_no=order_no,
            company_id="COMP-001",
            branch_id=default_branch_id,
            customer_name=customer_name,
            status="Confirmed",
            is_active=True,
            is_deleted=False,
            basic_total=Decimal("500.00"),
            grand_total=Decimal("500.00"),
            total_qty=Decimal("2.00"),
            pending_qty=Decimal("2.00"),
            pending_value=Decimal("500.00"),
            fulfillment_status="UNFULFILLED",
        )
        db.add(order)
        db.add(
            SalesOrderItem(
                order_id=order_id,
                company_id="COMP-001",
                branch_id=default_branch_id,
                product_id="prod-ch-24-g-black-36",
                code="CI-SKU",
                name="CI Sales Order Product",
                quantity=Decimal("2.00"),
                price=Decimal("250.00"),
                total_amount=Decimal("500.00"),
            )
        )
        await db.commit()

    headers = _get_auth_headers(default_branch_id)
    transport = ASGITransport(app=app)
    previous_company_db_override = app.dependency_overrides.get(get_company_db)

    async def use_isolated_company_database():
        async with sm() as db:
            yield db

    app.dependency_overrides[get_company_db] = use_isolated_company_database

    try:
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            # Test 1: Get single Sales Order
            r = await client.get(f"/api/v1/sales/orders/{order_id}", headers=headers)
            assert r.status_code == 200, f"Expected 200, got {r.status_code}: {r.text}"
            data = r.json()
            assert data["id"] == order_id
            assert len(data.get("items", [])) > 0

            # Test 2: Get Sales Order HTML Preview
            r_html = await client.get(f"/api/v1/sales/orders/{order_id}/preview-html", headers=headers)
            assert r_html.status_code == 200
            assert "SALES ORDER CONFIRMATION" in r_html.text
            assert customer_name in r_html.text

            # Test 3: Get Sales Order Fulfillment Variance Analytics
            r_var = await client.get("/api/v1/reports/sales-orders/fulfillment-variance", headers=headers)
            assert r_var.status_code == 200
            var_data = r_var.json()
            assert "summary" in var_data
            assert "aging_buckets" in var_data
            assert "stores" in var_data
            assert "styles" in var_data
            assert "orders" in var_data
            assert var_data["summary"]["total_orders"] > 0
            assert var_data["summary"]["total_booked_pairs"] > 0

            # Test 4: unsafe legacy conversion is explicitly unavailable.
            r_conv = await client.post(f"/api/v1/sales/orders/{order_id}/convert-to-invoice", headers=headers)
            assert r_conv.status_code == 410, f"Expected retired endpoint response, got {r_conv.status_code}: {r_conv.text}"
            assert "retired" in r_conv.json()["detail"]

            print("\n[SUCCESS] Sales Order read endpoints verified; unsafe legacy invoice conversion is retired.")
    finally:
        if previous_company_db_override is None:
            app.dependency_overrides.pop(get_company_db, None)
        else:
            app.dependency_overrides[get_company_db] = previous_company_db_override

        async with sm() as db:
            await db.execute(delete(SalesOrderItem).where(SalesOrderItem.order_id == order_id))
            await db.execute(delete(SalesOrder).where(SalesOrder.id == order_id))
            await db.commit()
