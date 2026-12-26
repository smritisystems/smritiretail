"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah <AITDL-Architect>
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 1.0.0
Created      : 2026-12-26
Modified     : 2026-12-26
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Integration Regression Suite — Phase 4 Sales Order Lifecycle, Advances & Recall
"""

import uuid
from contextlib import contextmanager
from decimal import Decimal

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import delete, text

from app.api.deps import get_company_db, get_current_user, get_tenant_context
from app.core.tenant_context import TenantContext
from app.db.session import get_company_sessionmaker
from app.main import app
from app.models.auth import User, UserRole
from app.models.crm import Customer
from app.models.fulfillment import SalesSourceInvoiceAllocation
from app.models.inventory import Product, StockMovement, Warehouse
from app.models.sales import (
    SalesInvoice,
    SalesOrder,
    SalesOrderAdvanceReceipt,
    SalesOrderInvoiceAllocation,
    SalesOrderReservation,
)


def _uid() -> str:
    return uuid.uuid4().hex[:6].upper()


@contextmanager
def _as_user(role: UserRole, user_id: str):
    async def _override_user():
        return User(
            id=user_id,
            username=f"p4_{role.value.lower()}",
            hashed_password="x",
            role=role,
            is_active=True,
            is_deleted=False,
        )

    async def _override_tenant():
        return TenantContext(company_id="COMP-001", branch_id="MAIN", user_id=user_id)

    async def _override_company_db():
        session_maker = get_company_sessionmaker("smriti_test_001")
        async with session_maker() as session:
            yield session

    app.dependency_overrides[get_current_user] = _override_user
    app.dependency_overrides[get_tenant_context] = _override_tenant
    app.dependency_overrides[get_company_db] = _override_company_db
    try:
        yield
    finally:
        app.dependency_overrides.clear()


@pytest.mark.asyncio
async def test_p4_sales_order_lifecycle_advances_recall_and_commit(monkeypatch):
    monkeypatch.setenv("SMRITI_SOURCE_BILLING_ENABLED", "true")
    tag = _uid()
    prod_id = f"prod-p4-{tag}"
    cust_id = f"cust-p4-{tag}"
    loc_id = f"loc-p4-{tag}"
    cust_phone = f"9899{tag[:6]}"
    session_maker = get_company_sessionmaker("smriti_test_001")

    # Seed product, dispatch location, and customer in isolated tenant DB
    async with session_maker() as db:
        db.add(
            Warehouse(
                id=loc_id,
                company_id="COMP-001",
                branch_id="MAIN",
                code=f"WH-{tag}",
                name=f"Main Store {tag}",
                address="123 MG Road",
                city="Bengaluru",
                state="Karnataka",
                pincode="560001",
                is_default_for_branch=False,
            )
        )
        db.add(
            Product(
                id=prod_id,
                company_id="COMP-001",
                code=f"SKU-P4-{tag}",
                barcode=f"89099{tag}",
                name=f"Sneaker P4 {tag}",
                category="Footwear",
                price=Decimal("1000.00"),
                mrp=Decimal("1200.00"),
                cost_price=Decimal("600.00"),
                gst_percentage=Decimal("5.00"),
                tax_inclusive=False,
                stock=25,
                reserved_stock=Decimal("0.0000"),
            )
        )
        db.add(
            Customer(
                id=cust_id,
                company_id="COMP-001",
                name=f"Customer P4 {tag}",
                mobile=cust_phone,
                status="Active",
            )
        )
        await db.flush()
        # Seed opening stock movement so invoice posting has authoritative stock
        db.add(
            StockMovement(
                id=f"sm-p4-{tag}",
                company_id="COMP-001",
                branch_id="MAIN",
                product_id=prod_id,
                product_name=f"Sneaker P4 {tag}",
                sku=f"SKU-P4-{tag}",
                quantity=Decimal("25.00"),
                movement_type="IN",
                warehouse_id=loc_id,
                unit_cost=Decimal("600.00"),
                reference_doc_type="TEST_SEED",
                reference_doc_id=f"seed-{tag}",
            )
        )
        await db.commit()

    created_order_id = None
    created_invoice_id = None

    try:
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            # 1. Create Sales Order with trial_date, remarks & item measurements
            with _as_user(UserRole.CASHIER, "usr_cashier"):
                create_resp = await client.post(
                    "/api/v1/sales/orders",
                    json={
                        "order_no": f"SO-P4-{tag}",
                        "date": "2026-12-26",
                        "delivery_date": "2026-12-30",
                        "trial_date": "2026-12-28",
                        "customer_id": cust_id,
                        "customer_name": f"Customer P4 {tag}",
                        "remarks": "Priority fitting",
                        "delivery_terms": "Counter Pickup",
                        "payment_terms": "Advance + Balance",
                        "status": "Confirmed",
                        "items": [
                            {
                                "product_id": prod_id,
                                "code": f"SKU-P4-{tag}",
                                "name": f"Sneaker P4 {tag}",
                                "quantity": "4.0000",
                                "price": "1000.00",
                                "gst_rate": "5.00",
                                "tax_amount": "200.00",
                                "total_amount": "4200.00",
                                "item_remarks": "Add insole pad",
                                "measurements_json": {"arch": "medium"},
                            }
                        ],
                    },
                )
                assert create_resp.status_code == 201, create_resp.text
                order_data = create_resp.json()
                created_order_id = order_data["id"]
                assert order_data["trial_date"] == "2026-12-28"
                assert order_data["remarks"] == "Priority fitting"
                assert Decimal(str(order_data["grand_total"])) == Decimal("4200.00")

                # 2. Update header & items cleanly before reservation (MANAGER has EDIT perm)
            with _as_user(UserRole.MANAGER, "usr_manager"):
                upd_resp = await client.put(
                    f"/api/v1/sales/orders/{created_order_id}",
                    json={
                        "remarks": "Updated note",
                        "items": [
                            {
                                "product_id": prod_id,
                                "code": f"SKU-P4-{tag}",
                                "name": f"Sneaker P4 {tag}",
                                "quantity": "3.0000",
                                "price": "1000.00",
                                "gst_rate": "5.00",
                                "tax_amount": "150.00",
                                "total_amount": "3150.00",
                            }
                        ],
                    },
                )
                assert upd_resp.status_code == 200, upd_resp.text
                upd_data = upd_resp.json()
                assert upd_data["remarks"] == "Updated note"
                assert Decimal(str(upd_data["grand_total"])) == Decimal("3150.00")
                line_id = upd_data["items"][0]["id"]

                # 3. Reserve stock -> item replacement must now return 409 Conflict
                res_resp = await client.post(
                    f"/api/v1/sales/orders/{created_order_id}/reserve",
                    json={"idempotency_key": f"res-{tag}"},
                )
                assert res_resp.status_code == 200, res_resp.text

                blocked_upd = await client.put(
                    f"/api/v1/sales/orders/{created_order_id}",
                    json={
                        "items": [
                            {
                                "product_id": prod_id,
                                "code": f"SKU-P4-{tag}",
                                "name": f"Sneaker P4 {tag}",
                                "quantity": "1",
                                "price": "1000",
                                "total_amount": "1050",
                            }
                        ]
                    },
                )
                assert blocked_upd.status_code == 409

            with _as_user(UserRole.CASHIER, "usr_cashier"):

                # 4. Collect Advance Receipt (UPI ₹1,000) & verify over-collection guard
                adv_resp = await client.post(
                    f"/api/v1/sales/orders/{created_order_id}/advances",
                    json={
                        "reason_code": "ADV-RCPT",
                        "tender_type": "UPI",
                        "amount": "1000.00",
                        "reference_no": f"UTR-{tag}",
                    },
                )
                assert adv_resp.status_code == 201, adv_resp.text
                adv_id = adv_resp.json()["id"]

                over_adv = await client.post(
                    f"/api/v1/sales/orders/{created_order_id}/advances",
                    json={"reason_code": "ADV-RCPT", "tender_type": "CASH", "amount": "5000.00"},
                )
                assert over_adv.status_code == 409

                # Cashier cannot refund advance -> 403
                cashier_refund = await client.post(
                    f"/api/v1/sales/orders/{created_order_id}/advances/{adv_id}/refund",
                    json={"reason": "Unauthorized refund attempt"},
                )
                assert cashier_refund.status_code == 403

                # 5. Fast POS Counter Recall search by customer mobile phone
                recall_resp = await client.get(f"/api/v1/sales/orders/recall/search?q={cust_phone}")
                assert recall_resp.status_code == 200, recall_resp.text
                recall_rows = recall_resp.json()
                assert len(recall_rows) == 1
                assert recall_rows[0]["order_no"] == f"SO-P4-{tag}"
                assert recall_rows[0]["customer_phone"] == cust_phone
                assert Decimal(str(recall_rows[0]["advance_available_total"])) == Decimal("1000.00")

                # 6. Prepare Source Billing -> verify advance_available_total & policy flags
                prep_resp = await client.post(
                    "/api/v1/billing/sources/prepare",
                    json={"source_type": "SALES_ORDER", "source_document_id": created_order_id},
                )
                assert prep_resp.status_code == 200, prep_resp.text
                prep_data = prep_resp.json()
                assert Decimal(str(prep_data["advance_available_total"])) == Decimal("1000.00")
                assert prep_data["allow_rate_edit_on_conversion"] is False

                # Partial commit of 2 qty out of 3 -> consumes ₹1,000 advance & leaves 1 qty open
                commit_resp = await client.post(
                    "/api/v1/billing/sources/commit",
                    headers={"Idempotency-Key": f"commit-{tag}"},
                    json={
                        "source_type": "SALES_ORDER",
                        "source_document_id": created_order_id,
                        "apply_advance_deposit": True,
                        "lines": [{"source_line_id": str(line_id), "quantity": "2.0000"}],
                        "invoice": {
                            "customer_id": cust_id,
                            "customer_name": f"Customer P4 {tag}",
                            "dispatch_from_location_id": loc_id,
                            "warehouse_id": loc_id,
                            "payment_mode": "CASH",
                            "paid_amount": "1100.00",
                            "status": "Submitted",
                        },
                    },
                )
                assert commit_resp.status_code == 201, commit_resp.text
                commit_data = commit_resp.json()
                created_invoice_id = commit_data["invoice_id"]
                assert Decimal(str(commit_data["advance_adjusted_total"])) == Decimal("1000.00")

                inv_row = (await client.get(f"/api/v1/sales/invoices/{created_invoice_id}")).json()
                assert Decimal(str(inv_row["paid_amount"])) == Decimal("2100.00")
                assert Decimal(str(inv_row["balance_amount"])) == Decimal("0.00")

            # Verify remaining 1 qty line closure automatically releases remaining reservation
            with _as_user(UserRole.MANAGER, "usr_manager"):
                close_resp = await client.post(
                    f"/api/v1/sales/orders/{created_order_id}/lines/{line_id}/close",
                    json={"reason": "Customer took 2 pairs only"},
                )
                assert close_resp.status_code == 200, close_resp.text
                assert close_resp.json()["line_status"] == "CLOSED"

                final_order = (await client.get(f"/api/v1/sales/orders/{created_order_id}")).json()
                assert Decimal(str(final_order["advance_adjusted_total"])) == Decimal("1000.00")
                assert Decimal(str(final_order["advance_available_total"])) == Decimal("0.00")
                assert Decimal(str(final_order["reserved_qty_total"])) == Decimal("0.0000")
    finally:
        async with session_maker() as db:
            await db.execute(text("SET LOCAL session_replication_role = 'replica'"))
            if created_invoice_id:
                await db.execute(
                    text("DELETE FROM stock_movements WHERE reference_doc_id = :inv_id OR product_id = :prod_id"),
                    {"inv_id": created_invoice_id, "prod_id": prod_id},
                )
                await db.execute(
                    delete(SalesSourceInvoiceAllocation).where(
                        SalesSourceInvoiceAllocation.invoice_id == created_invoice_id
                    )
                )
                await db.execute(
                    delete(SalesOrderInvoiceAllocation).where(
                        SalesOrderInvoiceAllocation.invoice_id == created_invoice_id
                    )
                )
                await db.execute(delete(SalesInvoice).where(SalesInvoice.id == created_invoice_id))
            else:
                await db.execute(text("DELETE FROM stock_movements WHERE product_id = :prod_id"), {"prod_id": prod_id})
            if created_order_id:
                await db.execute(
                    delete(SalesOrderAdvanceReceipt).where(
                        SalesOrderAdvanceReceipt.order_id == created_order_id
                    )
                )
                await db.execute(
                    delete(SalesOrderReservation).where(
                        SalesOrderReservation.order_id == created_order_id
                    )
                )
                await db.execute(delete(SalesOrder).where(SalesOrder.id == created_order_id))
            await db.execute(delete(Customer).where(Customer.id == cust_id))
            await db.execute(delete(Product).where(Product.id == prod_id))
            await db.execute(delete(Warehouse).where(Warehouse.id == loc_id))
            await db.commit()
