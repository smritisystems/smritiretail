"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah <AITDL-Architect>
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 1.0.0
Created      : 2026-12-25
Modified     : 2026-12-25
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Security Regression Suite — T4 Phase 1 Route Authorization
"""

import uuid
from contextlib import contextmanager

import pytest
from httpx import ASGITransport, AsyncClient

from app.api.deps import get_company_db, get_current_user, get_tenant_context
from app.core.tenant_context import TenantContext
from app.db.session import get_company_sessionmaker
from app.main import app
from app.models.auth import User, UserRole


def _payload_gift_card_issue() -> dict:
    return {
        "card_no": f"GC-AUTH-{uuid.uuid4().hex[:8].upper()}",
        "card_type": "DIGITAL",
        "face_value": "500.00",
        "currency": "INR",
    }


def _payload_gift_card_topup() -> dict:
    return {"amount": "100.00", "reference_no": "TOPUP-AUTH"}


def _payload_gift_card_redeem() -> dict:
    return {"amount": "50.00", "reference_no": "REDEEM-AUTH"}


def _payload_empty() -> dict:
    return {}


def _payload_gift_voucher_issue() -> dict:
    return {
        "voucher_no": f"GV-AUTH-{uuid.uuid4().hex[:8].upper()}",
        "voucher_type": "FIXED",
        "face_value": "250.00",
    }


def _payload_gift_voucher_redeem() -> dict:
    return {"invoice_no": "INV-AUTH-001", "order_value": "1000.00"}


def _payload_accounting_voucher() -> dict:
    return {
        "voucher_type": "JOURNAL",
        "currency": "INR",
        "lines": [
            {"account_code": "1010", "debit_amount": "100.00", "credit_amount": "0.00"},
            {"account_code": "4010", "debit_amount": "0.00", "credit_amount": "100.00"},
        ],
        "narration": "T4 auth verification",
    }


def _payload_einvoice_studio_generate() -> dict:
    return {
        "invoice_id": f"INV-{uuid.uuid4().hex[:8]}",
        "invoice_no": f"SMRITI/AUTH/{uuid.uuid4().hex[:6].upper()}",
        "gstin_supplier": "27AABCU9603R1ZM",
        "gstin_buyer": "27BBBCU9603R1ZM",
        "invoice_value": "1180.00",
    }


def _payload_einvoice_studio_cancel() -> dict:
    return {"irn": "0" * 64, "cancel_reason": "1", "cancel_remark": "Test auth guard"}


def _payload_einvoice_studio_batch() -> dict:
    return {"invoice_ids": ["INV-AUTH-001"], "notes": "Batch auth guard"}


def _payload_compliance_einvoice_generate() -> dict:
    suffix = uuid.uuid4().hex[:6].upper()
    return {
        "invoice_id": f"INV-COMP-{suffix}",
        "invoice_no": f"SMRITI/C/{suffix}",
        "invoice_date": "25/12/2026",
        "supplier_gstin": "27AABCU9603R1ZM",
        "supplier_legal_name": "SMRITI RETAIL",
        "supplier_address": "Mumbai",
        "supplier_pincode": "400001",
        "supplier_state_code": "27",
        "buyer_gstin": "27BBBCU9603R1ZM",
        "buyer_legal_name": "BUYER CO",
        "buyer_address": "Pune",
        "buyer_pincode": "411001",
        "buyer_state_code": "27",
        "items": [
            {
                "item_code": "SKU-1",
                "description": "Item 1",
                "hsn_code": "6203",
                "quantity": 1,
                "unit": "PCS",
                "unit_price": 1000.0,
                "gross_amount": 1000.0,
                "discount_amount": 0.0,
                "taxable_amount": 1000.0,
                "gst_rate": 12.0,
                "cgst_amount": 60.0,
                "sgst_amount": 60.0,
                "igst_amount": 0.0,
                "total_item_value": 1120.0,
            }
        ],
        "total_taxable_value": 1000.0,
        "total_cgst_value": 60.0,
        "total_sgst_value": 60.0,
        "total_igst_value": 0.0,
        "total_invoice_value": 1120.0,
        "financial_year": "2026-27",
    }


def _payload_compliance_cancel(doc_type: str) -> dict:
    return {
        "document_type": doc_type,
        "document_no": "0" * 64 if doc_type == "EINVOICE" else "999999999999",
        "reason": "Duplicate",
    }


def _payload_compliance_ewaybill_generate() -> dict:
    suffix = uuid.uuid4().hex[:6].upper()
    return {
        "invoice_id": f"INV-EWB-{suffix}",
        "doc_no": f"SMRITI/EWB/{suffix}",
        "doc_type": "INV",
        "from_gstin": "27AABCU9603R1ZM",
        "to_gstin": "27BBBCU9603R1ZM",
        "from_pincode": "400001",
        "to_pincode": "411001",
        "trans_distance_km": 120,
        "vehicle_no": "MH12AB1234",
        "total_invoice_value": 60000.0,
    }


def _payload_ewaybill_mgmt_preview() -> dict:
    return {
        "mode": "selected",
        "invoice_ids": ["nonexistent-inv-id"],
        "distance_km": 50,
        "trans_mode": "1",
        "vehicle_no": "MH12AB1234",
    }


def _payload_ewaybill_mgmt_generate() -> dict:
    return {
        "mode": "selected",
        "invoice_ids": ["nonexistent-inv-id"],
        "distance_km": 50,
        "trans_mode": "1",
        "vehicle_no": "MH12AB1234",
    }


def _payload_sales_eway_bill() -> dict:
    return {
        "invoice_id": "nonexistent-inv-id",
        "consignment_value": "55000.00",
        "transport_mode": "Road",
        "distance_km": "50",
    }


ALL_23_PHASE1_ROUTES = [
    ("gift_card_issue", "/api/v1/gift-cards-engine/gift-cards", _payload_gift_card_issue),
    ("gift_card_topup", "/api/v1/gift-cards-engine/gift-cards/nonexistent-card/topup", _payload_gift_card_topup),
    ("gift_card_redeem", "/api/v1/gift-cards-engine/gift-cards/nonexistent-card/redeem", _payload_gift_card_redeem),
    ("gift_card_block", "/api/v1/gift-cards-engine/gift-cards/nonexistent-card/block", _payload_empty),
    ("gift_voucher_issue", "/api/v1/gift-cards-engine/gift-vouchers", _payload_gift_voucher_issue),
    (
        "gift_voucher_redeem",
        "/api/v1/gift-cards-engine/gift-vouchers/nonexistent-voucher/redeem",
        _payload_gift_voucher_redeem,
    ),
    ("gift_voucher_cancel", "/api/v1/gift-cards-engine/gift-vouchers/nonexistent-voucher/cancel", _payload_empty),
    ("accounting_voucher_post", "/api/v1/accounting/vouchers", _payload_accounting_voucher),
    ("einvoice_studio_generate", "/api/v1/einvoice-studio/einvoice/generate", _payload_einvoice_studio_generate),
    ("einvoice_studio_cancel", "/api/v1/einvoice-studio/einvoice/cancel", _payload_einvoice_studio_cancel),
    ("einvoice_studio_batch", "/api/v1/einvoice-studio/einvoice/batch", _payload_einvoice_studio_batch),
    ("compliance_einvoice_generate", "/api/v1/compliance/einvoice/generate", _payload_compliance_einvoice_generate),
    (
        "compliance_einvoice_cancel",
        "/api/v1/compliance/einvoice/cancel",
        lambda: _payload_compliance_cancel("EINVOICE"),
    ),
    ("compliance_ewaybill_generate", "/api/v1/compliance/ewaybill/generate", _payload_compliance_ewaybill_generate),
    (
        "compliance_ewaybill_cancel",
        "/api/v1/compliance/ewaybill/cancel",
        lambda: _payload_compliance_cancel("EWAYBILL"),
    ),
    (
        "compliance_ewaybill_mgmt_preview",
        "/api/v1/compliance/ewaybill-management/preview",
        _payload_ewaybill_mgmt_preview,
    ),
    (
        "compliance_ewaybill_mgmt_generate",
        "/api/v1/compliance/ewaybill-management/generate",
        _payload_ewaybill_mgmt_generate,
    ),
    ("sales_eway_bill", "/api/v1/sales/eway-bills", _payload_sales_eway_bill),
    ("sales_eway_bill_slash", "/api/v1/sales/eway-bills/", _payload_sales_eway_bill),
    ("sales_invoices_eway_bill", "/api/v1/sales-invoices/eway-bills", _payload_sales_eway_bill),
    ("sales_invoices_eway_bill_slash", "/api/v1/sales-invoices/eway-bills/", _payload_sales_eway_bill),
    ("tattly_eway_bill", "/api/v1/tattly/eway-bills", _payload_sales_eway_bill),
    ("tattly_eway_bill_slash", "/api/v1/tattly/eway-bills/", _payload_sales_eway_bill),
]

ROUTE_MAP = {name: (path, factory) for name, path, factory in ALL_23_PHASE1_ROUTES}


@contextmanager
def _as_role(role: UserRole):
    session_factory = get_company_sessionmaker("smriti_test_001")

    async def _override_user():
        return User(
            id=f"usr-t4-{role.value.lower()}",
            username=f"t4_{role.value.lower()}",
            role=role,
            role_id=None,
            company_id="COMP-001",
            branch_id="BR-MAIN-001",
            is_active=True,
            is_deleted=False,
        )

    async def _override_tenant():
        return TenantContext(
            company_id="COMP-001",
            branch_id="BR-MAIN-001",
            role=role,
            user_id=f"usr-t4-{role.value.lower()}",
        )

    async def _override_company_db():
        async with session_factory() as session:
            yield session

    app.dependency_overrides[get_current_user] = _override_user
    app.dependency_overrides[get_tenant_context] = _override_tenant
    app.dependency_overrides[get_company_db] = _override_company_db
    try:
        yield
    finally:
        app.dependency_overrides.clear()


@pytest.mark.asyncio
@pytest.mark.parametrize("role", [UserRole.VIEWER, UserRole.REPORT_USER, UserRole.AUDITOR])
@pytest.mark.parametrize(
    "route_name,path,payload_factory",
    ALL_23_PHASE1_ROUTES,
    ids=[r[0] for r in ALL_23_PHASE1_ROUTES],
)
async def test_readonly_and_audit_roles_receive_403_on_all_23_routes(
    role: UserRole,
    route_name: str,
    path: str,
    payload_factory,
):
    """(a) VIEWER, REPORT_USER, and AUDITOR must receive 403 on all 23 Phase 1 mutating routes."""
    transport = ASGITransport(app=app)
    with _as_role(role):
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            resp = await client.post(path, json=payload_factory())
            assert resp.status_code == 403, f"{role.value} on {route_name} ({path}): {resp.status_code} {resp.text}"


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "route_name",
    [
        "gift_card_block",
        "gift_voucher_issue",
        "gift_voucher_cancel",
        "accounting_voucher_post",
        "einvoice_studio_batch",
        "einvoice_studio_cancel",
        "compliance_einvoice_cancel",
        "compliance_ewaybill_cancel",
        "compliance_ewaybill_generate",
        "compliance_ewaybill_mgmt_generate",
        "sales_eway_bill",
        "sales_eway_bill_slash",
        "sales_invoices_eway_bill",
        "sales_invoices_eway_bill_slash",
        "tattly_eway_bill",
        "tattly_eway_bill_slash",
    ],
)
async def test_cashier_receives_403_on_restricted_management_and_cancel_routes(route_name: str):
    """(b) CASHIER receives 403 on block, voucher issue/cancel, journal, batch/cancel, and e-waybill generate."""
    path, payload_factory = ROUTE_MAP[route_name]
    transport = ASGITransport(app=app)
    with _as_role(UserRole.CASHIER):
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            resp = await client.post(path, json=payload_factory())
            assert resp.status_code == 403, f"CASHIER on {route_name} ({path}): {resp.status_code} {resp.text}"


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "route_name,path,payload_factory",
    ALL_23_PHASE1_ROUTES,
    ids=[r[0] for r in ALL_23_PHASE1_ROUTES],
)
async def test_manager_is_authorized_on_all_23_routes(
    route_name: str,
    path: str,
    payload_factory,
):
    """(c1) MANAGER is authorized (not 401/403) across all 23 Phase 1 routes."""
    transport = ASGITransport(app=app)
    with _as_role(UserRole.MANAGER):
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            resp = await client.post(path, json=payload_factory())
            assert resp.status_code not in (401, 403), (
                f"MANAGER on {route_name} ({path}): {resp.status_code} {resp.text}"
            )
            assert resp.status_code != 422, f"Invalid test payload on {route_name}: {resp.text}"


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "route_name",
    [
        "accounting_voucher_post",
        "einvoice_studio_generate",
        "einvoice_studio_cancel",
        "einvoice_studio_batch",
        "compliance_einvoice_generate",
        "compliance_einvoice_cancel",
        "compliance_ewaybill_cancel",
    ],
)
async def test_accountant_is_authorized_on_statutory_and_voucher_routes(route_name: str):
    """(c2) ACCOUNTANT is authorized (not 401/403) on voucher, e-invoice, and e-waybill cancel routes."""
    path, payload_factory = ROUTE_MAP[route_name]
    transport = ASGITransport(app=app)
    with _as_role(UserRole.ACCOUNTANT):
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            resp = await client.post(path, json=payload_factory())
            assert resp.status_code not in (401, 403), (
                f"ACCOUNTANT on {route_name} ({path}): {resp.status_code} {resp.text}"
            )
            assert resp.status_code != 422, f"Invalid test payload on {route_name}: {resp.text}"


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "route_name",
    [
        "gift_card_issue",
        "gift_card_topup",
        "gift_card_redeem",
        "gift_voucher_redeem",
        "einvoice_studio_generate",
        "compliance_einvoice_generate",
        "compliance_ewaybill_mgmt_preview",
    ],
)
async def test_cashier_is_authorized_on_pos_counter_routes(route_name: str):
    """(d) CASHIER is authorized (not 401/403) on gift card issue/topup/redeem, voucher redeem, and e-invoice gen."""
    path, payload_factory = ROUTE_MAP[route_name]
    transport = ASGITransport(app=app)
    with _as_role(UserRole.CASHIER):
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            resp = await client.post(path, json=payload_factory())
            assert resp.status_code not in (401, 403), (
                f"CASHIER on {route_name} ({path}): {resp.status_code} {resp.text}"
            )
            assert resp.status_code != 422, f"Invalid test payload on {route_name}: {resp.text}"
