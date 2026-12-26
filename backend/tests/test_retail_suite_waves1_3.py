"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah <AITDL-Architect>
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 1.0.0
Created      : 2026-12-27
Modified     : 2026-12-27
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Integration Tests — Waves 1-3 Retail Floor, Franchisee & Supervisory APIs
"""

import uuid
from contextlib import contextmanager
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient

from app.api.deps import TenantContext, get_company_db, get_current_user, get_tenant_context
from app.db.session import get_company_sessionmaker
from app.main import app
from app.models.auth import User, UserRole
from app.models.inventory import Product
from app.models.pos import StoreBusinessDay
from app.models.tenant import Branch, Company


@pytest_asyncio.fixture
async def suite_db():
    session_factory = get_company_sessionmaker("smriti_test_001")
    async with session_factory() as session:
        yield session


@contextmanager
def _override_auth(db_session, company_id: str, branch_id: str, role: UserRole):
    uid = f"usr-suite-{uuid.uuid4().hex[:6]}"

    async def _user():
        return User(
            id=uid,
            username=f"test_{role.value.lower()}",
            role=role,
            role_id=None,
            company_id=company_id,
            branch_id=branch_id,
            is_active=True,
            is_deleted=False,
        )

    async def _tenant():
        return TenantContext(company_id=company_id, branch_id=branch_id, role=role, user_id=uid)

    async def _db():
        yield db_session

    app.dependency_overrides[get_current_user] = _user
    app.dependency_overrides[get_tenant_context] = _tenant
    app.dependency_overrides[get_company_db] = _db
    try:
        yield
    finally:
        app.dependency_overrides.clear()


async def _seed_company_branch_products(db):
    sfx = uuid.uuid4().hex[:6]
    comp = Company(
        id=f"comp-w-{sfx}",
        name=f"Wave Test Co {sfx}",
        gst_number="27AABCW1111F1Z5",
        state_code="27",
        is_active=True,
    )
    db.add(comp)
    await db.flush()

    br = Branch(
        id=f"br-w-{sfx}",
        company_id=comp.id,
        name=f"Main Store {sfx}",
        code=f"BRW-{sfx}",
        state_code="27",
        is_active=True,
    )
    db.add(br)
    await db.flush()

    prod_low = Product(
        id=f"prd-low-{sfx}",
        company_id=comp.id,
        branch_id=br.id,
        code=f"CH-03-40-{sfx}",
        sku=f"CH-03-40-{sfx}",
        barcode=f"890999{sfx}1",
        name="Casual Chappal Gold 40",
        category="Footwear",
        style_code="CH-03",
        color="GOLD",
        size="40",
        mrp=Decimal("1999.00"),
        price=Decimal("1999.00"),
        cost_price=Decimal("0.00"),
        gst_percentage=Decimal("18.00"),
        stock=12,
    )
    prod_high = Product(
        id=f"prd-high-{sfx}",
        company_id=comp.id,
        branch_id=br.id,
        code=f"BT-09-42-{sfx}",
        sku=f"BT-09-42-{sfx}",
        barcode=f"890999{sfx}2",
        name="Leather Boot 42",
        category="Footwear",
        style_code="BT-09",
        color="BLACK",
        size="42",
        mrp=Decimal("3200.00"),
        price=Decimal("3200.00"),
        cost_price=Decimal("1500.00"),
        gst_percentage=Decimal("5.00"),
        stock=5,
    )
    db.add_all([prod_low, prod_high])
    await db.commit()
    return comp, br, prod_low, prod_high


@pytest.mark.asyncio
async def test_wave1_retail_floor_endpoints_and_rbac(suite_db):
    comp, br, prod_low, _ = await _seed_company_branch_products(suite_db)
    transport = ASGITransport(app=app)

    # VIEWER cannot create advice slips
    with _override_auth(suite_db, comp.id, br.id, UserRole.VIEWER):
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            r_forb = await client.post(
                "/api/v1/retail-floor/advice-slips",
                json={"items": [{"product_id": prod_low.id, "quantity": 1}]},
            )
            assert r_forb.status_code == 403

    with _override_auth(suite_db, comp.id, br.id, UserRole.CASHIER):
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            # 1. Sales Advice Slip
            r_slip = await client.post(
                "/api/v1/retail-floor/advice-slips",
                json={
                    "customer_name": "Aarav Mehta",
                    "items": [{"product_id": prod_low.id, "quantity": 2}],
                },
            )
            assert r_slip.status_code == 201, r_slip.text
            slip = r_slip.json()
            assert slip["advice_no"].startswith("SA-")
            assert slip["total_qty"] == 2.0

            r_lookup = await client.get(f"/api/v1/retail-floor/advice-slips/by-no/{slip['advice_no']}")
            assert r_lookup.status_code == 200
            assert r_lookup.json()["id"] == slip["id"]

            # 2. Walk-in Register & Analytics
            r_wlk = await client.post(
                "/api/v1/retail-floor/walkins",
                json={
                    "visitor_name": "Neha Shah",
                    "party_size": 2,
                    "requested_article": "CH-03",
                    "requested_size": "41",
                    "converted_to_sale": False,
                    "lost_sale_reason": "Size Out of Stock",
                },
            )
            assert r_wlk.status_code == 201
            r_ana = await client.get("/api/v1/retail-floor/walkins/analytics")
            assert r_ana.status_code == 200
            assert r_ana.json()["lost_count"] >= 1

            # 3. Service Order intake & status transition
            r_srv = await client.post(
                "/api/v1/retail-floor/service-orders",
                json={
                    "customer_name": "Rohan Kapoor",
                    "item_description": "Resole Leather Sandal",
                    "work_type": "SOLE_REPAIR",
                    "estimated_charge": 250,
                    "advance_paid": 100,
                },
            )
            assert r_srv.status_code == 201
            srv = r_srv.json()
            r_st = await client.patch(
                f"/api/v1/retail-floor/service-orders/{srv['id']}/status",
                json={"status": "READY"},
            )
            assert r_st.status_code == 200
            assert r_st.json()["status"] == "READY"

            # 4. Item Tracker
            r_trk = await client.get(f"/api/v1/retail-floor/item-tracker?q={prod_low.barcode}")
            assert r_trk.status_code == 200
            assert r_trk.json()["product"]["code"] == prod_low.code


@pytest.mark.asyncio
async def test_wave2_franchisee_remittance_and_payin_slip(suite_db):
    comp, br, _, _ = await _seed_company_branch_products(suite_db)
    transport = ASGITransport(app=app)

    with _override_auth(suite_db, comp.id, br.id, UserRole.MANAGER):
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            r_rem = await client.post(
                "/api/v1/franchisee/remittances",
                json={"franchisee_branch_id": br.id, "payment_mode": "UPI", "amount": 5000},
            )
            assert r_rem.status_code == 201, r_rem.text
            rem_id = r_rem.json()["id"]

            r_ver = await client.post(
                f"/api/v1/franchisee/remittances/{rem_id}/verify",
                json={"approve": True},
            )
            assert r_ver.status_code == 200
            assert r_ver.json()["status"] == "VERIFIED"

            r_pis = await client.post(
                "/api/v1/franchisee/payin-slips",
                json={
                    "franchisee_branch_id": br.id,
                    "bank_name": "HDFC Bank",
                    "cash_amount": 3500,
                    "cheque_amount": 1500,
                    "cheque_count": 1,
                },
            )
            assert r_pis.status_code == 201
            assert r_pis.json()["total_amount"] == 5000.0


@pytest.mark.asyncio
async def test_wave3_supervisory_reopen_reclass_and_tax_recompute(suite_db):
    comp, br, prod_low, prod_high = await _seed_company_branch_products(suite_db)
    transport = ASGITransport(app=app)

    closed_dt = date.today() - timedelta(days=2)
    locked_dt = date.today() - timedelta(days=3)
    suite_db.add_all([
        StoreBusinessDay(
            id=f"sbd-c-{uuid.uuid4().hex[:6]}",
            company_id=comp.id,
            branch_id=br.id,
            business_date=closed_dt,
            status="CLOSED",
            opened_at=datetime.now(UTC),
            closed_at=datetime.now(UTC),
        ),
        StoreBusinessDay(
            id=f"sbd-l-{uuid.uuid4().hex[:6]}",
            company_id=comp.id,
            branch_id=br.id,
            business_date=locked_dt,
            status="LOCKED",
            opened_at=datetime.now(UTC),
            closed_at=datetime.now(UTC),
            locked_at=datetime.now(UTC),
        ),
    ])
    await suite_db.commit()

    with _override_auth(suite_db, comp.id, br.id, UserRole.SYSADMIN):
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            # LOCKED day must return 409
            r_locked = await client.post(
                "/api/v1/supervisory/reopen-day",
                json={"business_date": locked_dt.isoformat(), "branch_id": br.id, "reason": "Audit check"},
            )
            assert r_locked.status_code == 409

            # CLOSED day reopens to OPEN
            r_reopen = await client.post(
                "/api/v1/supervisory/reopen-day",
                json={"business_date": closed_dt.isoformat(), "branch_id": br.id, "reason": "Missed credit bill fix"},
            )
            assert r_reopen.status_code == 200
            assert r_reopen.json()["status"] == "OPEN"

            # Footwear MRP Slab tax recompute (<=2500 -> 5%, >2500 -> 18%)
            r_tax = await client.post(
                "/api/v1/supervisory/recompute-tax",
                json={"category": "Footwear", "rule_mode": "FOOTWEAR_MRP_SLAB", "dry_run": False},
            )
            assert r_tax.status_code == 200
            assert r_tax.json()["changed_count"] == 2

            # Cost variance check catches prod_low cost_price == 0
            r_var = await client.get("/api/v1/supervisory/cost-variances")
            assert r_var.status_code == 200
            assert r_var.json()["anomaly_count"] >= 1

            # Period readiness
            r_rdy = await client.get("/api/v1/supervisory/period-readiness")
            assert r_rdy.status_code == 200
            assert r_rdy.json()["open_business_days"] >= 1
