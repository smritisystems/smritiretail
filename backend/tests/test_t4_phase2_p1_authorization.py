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
Classification: Security Regression Suite — T4 Phase 2 (P1) Route Authorization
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


def _uid() -> str:
    return uuid.uuid4().hex[:6].upper()


def _p_billing() -> dict:
    return {
        "context": {
            "company_id": "COMP-001",
            "branch_id": "BR-MAIN-001",
            "idempotency_key": f"t4-p1-bill-{_uid()}",
        },
        "items": [
            {
                "code": "NONEXISTENT-T4-P1",
                "quantity": 1,
                "unit_price": 100.0,
            }
        ],
    }


def _p_po_validate() -> dict:
    return {
        "invoice": {"customer_id": "cust-nonexistent-t4"},
        "lines": [{"customer_po_line_id": "pol-nonexistent-t4", "quantity": 1}],
    }


def _p_order_line_action() -> dict:
    return {"reason": "T4 P1 auth test"}


def _p_invoice_update() -> dict:
    return {"notes": "T4 P1 auth test"}


def _p_challan281() -> dict:
    return {
        "challan_no": f"CH-{_uid()}",
        "bsr_code": "0510001",
        "challan_date": "2026-12-25",
        "tax_amount": "100.00",
    }


def _p_payment_process() -> dict:
    return {
        "reference_doc_type": "SALES_INVOICE",
        "reference_doc_id": "nonexistent-inv-t4",
        "tenders": [{"tender_type": "CASH", "amount": 100.0}],
        "idempotency_key": f"t4-p1-pay-{_uid()}",
    }


def _p_payment_refund() -> dict:
    return {
        "payment_transaction_id": "nonexistent-pay-t4",
        "refund_amount": 10.0,
        "reason": "T4 P1 auth test",
        "idempotency_key": f"t4-p1-ref-{_uid()}",
    }


def _p_payment_allocate() -> dict:
    return {"invoice_id": "nonexistent-inv-t4", "allocated_amount": 10.0}


def _p_price_book() -> dict:
    u = _uid()
    return {"name": f"T4 Book {u}", "code": f"T4PB_{u}"}


def _p_price_book_entry() -> dict:
    return {"item_id": "nonexistent-item-t4", "selling_price": 100.0, "mrp": 120.0}


def _p_price_tier() -> dict:
    u = _uid()
    return {"name": f"T4 Tier {u}", "code": f"T4TR_{u}"}


def _p_customer_tier_assign() -> dict:
    return {"customer_id": "nonexistent-cust-t4", "price_tier_id": "nonexistent-tier-t4"}


def _p_pricing_resolve() -> dict:
    return {"item_id": "nonexistent-item-t4"}


def _p_pricing_bulk() -> dict:
    return {"items": [{"item_id": "nonexistent-item-t4"}]}


def _p_sales_factor() -> dict:
    u = _uid()
    return {"code": f"T4SF_{u}", "description": "T4 P1 Auth Factor"}


def _p_price_revision() -> dict:
    return {
        "variant_id": "nonexistent-var-t4",
        "revised_mrp": 120.0,
        "revised_selling_price": 100.0,
    }


def _p_price_revision_approve() -> dict:
    return {"action": "APPROVE"}


def _p_price_revision_reject() -> dict:
    return {"action": "REJECT", "rejection_reason": "T4 P1 auth test"}


def _p_price_revision_bulk() -> dict:
    return {"items": [{"sku_or_barcode": "NONEXISTENT-SKU-T4"}]}


def _p_promo_campaign() -> dict:
    return {
        "name": f"T4 Promo {_uid()}",
        "start_date": "2026-12-01T00:00:00Z",
        "end_date": "2026-12-31T23:59:59Z",
    }


def _p_promo_rule() -> dict:
    return {"rule_type": "PERCENTAGE", "discount_percent": 5.0}


def _p_coupon() -> dict:
    u = _uid()
    return {"campaign_id": "nonexistent-camp-t4", "code": f"T4CPN_{u}"}


def _p_promo_evaluate() -> dict:
    return {"items": [{"item_id": "nonexistent-item-t4", "unit_price": 100.0}]}


def _p_promo_redeem() -> dict:
    return {
        "campaign_id": "nonexistent-camp-t4",
        "reference_invoice_id": "nonexistent-inv-t4",
        "discount_applied": 10.0,
    }


def _p_promo_scheme() -> dict:
    u = _uid()
    return {
        "code": f"T4SCH_{u}",
        "name": f"T4 Scheme {u}",
        "valid_from": "2026-12-01",
        "valid_to": "2026-12-31",
    }


def _p_promo_scheme_bulk() -> dict:
    return {"scheme_ids": ["nonexistent-sch-t4"], "action": "ACTIVATE"}


def _p_promo_decline() -> dict:
    return {"promotion_id": "nonexistent-promo-t4", "reason": "T4 P1 auth test"}


def _p_approval_policy() -> dict:
    u = _uid()
    return {
        "name": f"T4 Policy {u}",
        "code": f"T4POL_{u}",
        "document_type": f"T4_P1_DOC_{u}",
        "required_role": "MANAGER",
    }


def _p_approval_enforce() -> dict:
    return {"document_type": "PURCHASE_ORDER", "document_amount": "1000.00"}


def _p_approval_request() -> dict:
    return {
        "reference_doc_type": "PURCHASE_ORDER",
        "reference_doc_id": "nonexistent-po-t4",
        "document_amount": "1000.00",
    }


def _p_approval_action() -> dict:
    return {"request_id": "nonexistent-apr-t4", "action": "APPROVE"}


def _p_approval_escalate() -> dict:
    return {"request_id": "nonexistent-apr-t4", "escalate_to_role": "MANAGER"}


def _p_tax_slab() -> dict:
    u = _uid()
    return {"code": f"T4GST_{u}", "name": f"T4 GST {u}", "rate": "18.00"}


def _p_tax_slab_update() -> dict:
    return {"name": "T4 Updated Slab"}


def _p_hsn_create() -> dict:
    return {"code": f"99{uuid.uuid4().hex[:6]}", "description": "T4 P1 HSN", "gst_rate": "18.00"}


def _p_hsn_update() -> dict:
    return {"description": "T4 Updated HSN"}


def _p_hsn_rule() -> dict:
    return {"rule_name": f"T4 Rule {_uid()}", "hsn_code": "62041100", "gst_rate": "12.00"}


def _p_purchase_itc_batch() -> dict:
    return {"product_ids": ["nonexistent-prod-t4"], "purchase_tax_rate": "18.00"}


def _p_tax_revision() -> dict:
    return {
        "title": f"T4 Tax Rev {_uid()}",
        "target_scope": "ALL_SKUS",
        "new_gst_rate": "18.00",
        "effective_date": "2026-12-31",
    }


def _p_payment_mode_create() -> dict:
    u = _uid()
    return {"code": f"T4PM_{u}", "name": f"T4 Pay Mode {u}"}


def _p_payment_mode_update() -> dict:
    return {"name": "T4 Updated Pay Mode"}


def _p_empty() -> dict:
    return {}


ALL_P1_ROUTES = [
    # Billing (2)
    ("billing_preview", "POST", "/api/v1/billing/preview", _p_billing),
    ("billing_checkout", "POST", "/api/v1/billing/checkout", _p_billing),
    # Sales aliases (18)
    ("sales_po_validate", "POST", "/api/v1/sales/customer-pos/nonexistent-po-t4/validate-billing", _p_po_validate),
    (
        "sales_inv_po_validate",
        "POST",
        "/api/v1/sales-invoices/customer-pos/nonexistent-po-t4/validate-billing",
        _p_po_validate,
    ),
    ("tattly_po_validate", "POST", "/api/v1/tattly/customer-pos/nonexistent-po-t4/validate-billing", _p_po_validate),
    ("sales_order_line_close", "POST", "/api/v1/sales/orders/nonexistent-ord-t4/lines/1/close", _p_order_line_action),
    (
        "sales_inv_order_line_close",
        "POST",
        "/api/v1/sales-invoices/orders/nonexistent-ord-t4/lines/1/close",
        _p_order_line_action,
    ),
    ("tattly_order_line_close", "POST", "/api/v1/tattly/orders/nonexistent-ord-t4/lines/1/close", _p_order_line_action),
    ("sales_put_id", "PUT", "/api/v1/sales/nonexistent-inv-t4", _p_invoice_update),
    ("sales_patch_id", "PATCH", "/api/v1/sales/nonexistent-inv-t4", _p_invoice_update),
    ("sales_put_invoices_id", "PUT", "/api/v1/sales/invoices/nonexistent-inv-t4", _p_invoice_update),
    ("sales_patch_invoices_id", "PATCH", "/api/v1/sales/invoices/nonexistent-inv-t4", _p_invoice_update),
    ("sales_inv_put_id", "PUT", "/api/v1/sales-invoices/nonexistent-inv-t4", _p_invoice_update),
    ("sales_inv_patch_id", "PATCH", "/api/v1/sales-invoices/nonexistent-inv-t4", _p_invoice_update),
    ("sales_inv_put_invoices_id", "PUT", "/api/v1/sales-invoices/invoices/nonexistent-inv-t4", _p_invoice_update),
    ("sales_inv_patch_invoices_id", "PATCH", "/api/v1/sales-invoices/invoices/nonexistent-inv-t4", _p_invoice_update),
    ("tattly_put_id", "PUT", "/api/v1/tattly/nonexistent-inv-t4", _p_invoice_update),
    ("tattly_patch_id", "PATCH", "/api/v1/tattly/nonexistent-inv-t4", _p_invoice_update),
    ("tattly_put_invoices_id", "PUT", "/api/v1/tattly/invoices/nonexistent-inv-t4", _p_invoice_update),
    ("tattly_patch_invoices_id", "PATCH", "/api/v1/tattly/invoices/nonexistent-inv-t4", _p_invoice_update),
    # TDS compliance (4)
    ("tds_tax_challan_create", "POST", "/api/v1/tax/tds/challan281", _p_challan281),
    ("tds_purchase_challan_create", "POST", "/api/v1/purchase/tax/tds/challan281", _p_challan281),
    ("tds_tax_challan_cancel", "POST", "/api/v1/tax/tds/challan281/nonexistent-ch-t4/cancel", _p_empty),
    ("tds_purchase_challan_cancel", "POST", "/api/v1/purchase/tax/tds/challan281/nonexistent-ch-t4/cancel", _p_empty),
    # Payments (3)
    ("payments_process", "POST", "/api/v1/payments/process", _p_payment_process),
    ("payments_refund", "POST", "/api/v1/payments/refund", _p_payment_refund),
    ("payments_allocate", "POST", "/api/v1/payments/nonexistent-pay-t4/allocate", _p_payment_allocate),
    # Pricing admin + revisions (11)
    ("pricing_books", "POST", "/api/v1/pricing/books", _p_price_book),
    ("pricing_book_entries", "POST", "/api/v1/pricing/books/nonexistent-pb-t4/entries", _p_price_book_entry),
    ("pricing_tiers", "POST", "/api/v1/pricing/tiers", _p_price_tier),
    ("pricing_customer_assign", "POST", "/api/v1/pricing/customer-assignments", _p_customer_tier_assign),
    ("pricing_sales_factors_upsert", "POST", "/api/v1/pricing/sales-factors", _p_sales_factor),
    ("pricing_sales_factors_delete", "DELETE", "/api/v1/pricing/sales-factors/nonexistent-sf-t4", _p_empty),
    ("pricing_revisions_create", "POST", "/api/v1/pricing/revisions", _p_price_revision),
    (
        "pricing_revisions_approve",
        "POST",
        "/api/v1/pricing/revisions/nonexistent-rev-t4/approve",
        _p_price_revision_approve,
    ),
    (
        "pricing_revisions_reject",
        "POST",
        "/api/v1/pricing/revisions/nonexistent-rev-t4/reject",
        _p_price_revision_reject,
    ),
    ("pricing_revisions_bulk", "POST", "/api/v1/pricing/revisions/bulk", _p_price_revision_bulk),
    ("pricing_revisions_activate", "POST", "/api/v1/pricing/revisions/activate-scheduled", _p_empty),
    # Pricing runtime compute & filter (5)
    ("pricing_resolve", "POST", "/api/v1/pricing/resolve", _p_pricing_resolve),
    ("pricing_so_resolve", "POST", "/api/v1/pricing/sales-order-resolve", _p_pricing_resolve),
    ("pricing_resolve_bulk", "POST", "/api/v1/pricing/resolve/bulk", _p_pricing_bulk),
    ("pricing_snapshot", "POST", "/api/v1/pricing/snapshot", _p_pricing_bulk),
    ("pricing_revisions_filter", "POST", "/api/v1/pricing/revisions/filter-items", _p_empty),
    # Promotions admin (6)
    ("promo_campaigns", "POST", "/api/v1/promotions/campaigns", _p_promo_campaign),
    ("promo_campaign_rules", "POST", "/api/v1/promotions/campaigns/nonexistent-camp-t4/rules", _p_promo_rule),
    ("promo_coupons", "POST", "/api/v1/promotions/coupons", _p_coupon),
    ("promo_schemes_upsert", "POST", "/api/v1/promotions/schemes", _p_promo_scheme),
    ("promo_schemes_bulk", "POST", "/api/v1/promotions/schemes/bulk-action", _p_promo_scheme_bulk),
    ("promo_schemes_delete", "DELETE", "/api/v1/promotions/schemes/nonexistent-sch-t4", _p_empty),
    # Promotions POS runtime (3)
    ("promo_evaluate", "POST", "/api/v1/promotions/evaluate", _p_promo_evaluate),
    ("promo_redeem", "POST", "/api/v1/promotions/redeem", _p_promo_redeem),
    ("promo_declines", "POST", "/api/v1/promotions/declines", _p_promo_decline),
    # Approval (5)
    ("approval_policies", "POST", "/api/v1/approval/policies", _p_approval_policy),
    ("approval_enforce", "POST", "/api/v1/approval/enforce", _p_approval_enforce),
    ("approval_requests", "POST", "/api/v1/approval/requests", _p_approval_request),
    ("approval_action", "POST", "/api/v1/approval/action", _p_approval_action),
    ("approval_escalate", "POST", "/api/v1/approval/escalate", _p_approval_escalate),
    # Tax management (11)
    ("tax_slabs_create", "POST", "/api/v1/tax-management/slabs", _p_tax_slab),
    ("tax_slabs_update", "PUT", "/api/v1/tax-management/slabs/nonexistent-slab-t4", _p_tax_slab_update),
    ("tax_hsn_create", "POST", "/api/v1/tax-management/hsn", _p_hsn_create),
    ("tax_hsn_update", "PUT", "/api/v1/tax-management/hsn/nonexistent-hsn-t4", _p_hsn_update),
    ("tax_hsn_rules_create", "POST", "/api/v1/tax-management/hsn-rules", _p_hsn_rule),
    ("tax_hsn_rules_delete", "DELETE", "/api/v1/tax-management/hsn-rules/nonexistent-hr-t4", _p_empty),
    ("tax_hsn_rules_apply", "POST", "/api/v1/tax-management/hsn-rules/nonexistent-hr-t4/apply", _p_empty),
    ("tax_purchase_itc_batch", "POST", "/api/v1/tax-management/purchase-itc/batch", _p_purchase_itc_batch),
    ("tax_revisions_create", "POST", "/api/v1/tax-management/revisions", _p_tax_revision),
    ("tax_revisions_apply", "POST", "/api/v1/tax-management/revisions/nonexistent-trev-t4/apply", _p_empty),
    ("tax_revisions_delete", "DELETE", "/api/v1/tax-management/revisions/nonexistent-trev-t4", _p_empty),
    # Payment modes (4)
    ("payment_modes_create", "POST", "/api/v1/payment-modes", _p_payment_mode_create),
    ("payment_modes_update", "PUT", "/api/v1/payment-modes/nonexistent-pm-t4", _p_payment_mode_update),
    ("payment_modes_toggle", "POST", "/api/v1/payment-modes/nonexistent-pm-t4/toggle", _p_empty),
    ("payment_modes_delete", "DELETE", "/api/v1/payment-modes/nonexistent-pm-t4", _p_empty),
]

ALL_NAMES = {r[0] for r in ALL_P1_ROUTES}
ROUTE_MAP = {name: (method, path, factory) for name, method, path, factory in ALL_P1_ROUTES}

BILLING_VIEW_ROUTES = {
    "billing_preview",
    "sales_po_validate",
    "sales_inv_po_validate",
    "tattly_po_validate",
}
BILLING_NEW_ROUTES = {"billing_checkout"}
SALES_EDIT_ROUTES = {
    "sales_order_line_close",
    "sales_inv_order_line_close",
    "tattly_order_line_close",
    "sales_put_id",
    "sales_patch_id",
    "sales_put_invoices_id",
    "sales_patch_invoices_id",
    "sales_inv_put_id",
    "sales_inv_patch_id",
    "sales_inv_put_invoices_id",
    "sales_inv_patch_invoices_id",
    "tattly_put_id",
    "tattly_patch_id",
    "tattly_put_invoices_id",
    "tattly_patch_invoices_id",
}
TDS_ROUTES = {
    "tds_tax_challan_create",
    "tds_purchase_challan_create",
    "tds_tax_challan_cancel",
    "tds_purchase_challan_cancel",
}
PAYMENT_ADMIN_ROUTES = {"payments_refund", "payments_allocate"}
PRICING_ADMIN_ROUTES = {
    "pricing_books",
    "pricing_book_entries",
    "pricing_tiers",
    "pricing_customer_assign",
    "pricing_sales_factors_upsert",
    "pricing_sales_factors_delete",
    "pricing_revisions_create",
    "pricing_revisions_approve",
    "pricing_revisions_reject",
    "pricing_revisions_bulk",
    "pricing_revisions_activate",
}
PRICING_RUNTIME_ROUTES = {
    "pricing_resolve",
    "pricing_so_resolve",
    "pricing_resolve_bulk",
    "pricing_snapshot",
    "pricing_revisions_filter",
}
PROMO_ADMIN_ROUTES = {
    "promo_campaigns",
    "promo_campaign_rules",
    "promo_coupons",
    "promo_schemes_upsert",
    "promo_schemes_bulk",
    "promo_schemes_delete",
}
PROMO_RUNTIME_ROUTES = {"promo_evaluate", "promo_redeem", "promo_declines"}
APPROVAL_SUBMIT_ROUTES = {"approval_enforce", "approval_requests"}
APPROVAL_DECIDE_ROUTES = {"approval_action", "approval_escalate"}

CASHIER_ALLOWED = (
    BILLING_VIEW_ROUTES
    | BILLING_NEW_ROUTES
    | {"payments_process"}
    | PRICING_RUNTIME_ROUTES
    | PROMO_RUNTIME_ROUTES
    | APPROVAL_SUBMIT_ROUTES
)
ACCOUNTANT_ALLOWED = (
    TDS_ROUTES
    | {"payments_process", "tax_purchase_itc_batch"}
    | PAYMENT_ADMIN_ROUTES
    | PRICING_RUNTIME_ROUTES
    | APPROVAL_SUBMIT_ROUTES
    | APPROVAL_DECIDE_ROUTES
)
INVENTORY_MANAGER_ALLOWED = (
    PRICING_ADMIN_ROUTES
    | PRICING_RUNTIME_ROUTES
    | APPROVAL_SUBMIT_ROUTES
    | APPROVAL_DECIDE_ROUTES
)


@contextmanager
def _as_role(role: UserRole):
    session_factory = get_company_sessionmaker("smriti_test_001")

    async def _override_user():
        return User(
            id=f"usr-t4p1-{role.value.lower()}",
            username=f"t4p1_{role.value.lower()}",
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
            user_id=f"usr-t4p1-{role.value.lower()}",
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
async def test_unauthenticated_requests_receive_401_on_all_p1_routes():
    """Unauthenticated request must return 401 on all 72 P1 routes."""
    app.dependency_overrides.clear()
    transport = ASGITransport(app=app)
    failures = []
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        for route_name, method, path, payload_factory in ALL_P1_ROUTES:
            resp = await client.request(method, path, json=payload_factory())
            if resp.status_code != 401:
                failures.append(f"{route_name} ({method} {path}): {resp.status_code} {resp.text}")
    assert not failures, "\n".join(failures)


@pytest.mark.asyncio
@pytest.mark.parametrize("role", [UserRole.VIEWER, UserRole.REPORT_USER, UserRole.AUDITOR])
async def test_read_and_audit_roles_receive_403_on_all_p1_routes(role: UserRole):
    """VIEWER, REPORT_USER, and AUDITOR must receive 403 on all 72 P1 routes."""
    transport = ASGITransport(app=app)
    failures = []
    with _as_role(role):
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            for route_name, method, path, payload_factory in ALL_P1_ROUTES:
                resp = await client.request(method, path, json=payload_factory())
                if resp.status_code != 403:
                    failures.append(f"{role.value} on {route_name} ({path}): {resp.status_code} {resp.text}")
    assert not failures, "\n".join(failures)


@pytest.mark.asyncio
@pytest.mark.parametrize("role", [UserRole.SYSADMIN, UserRole.MANAGER])
async def test_sysadmin_and_manager_authorized_on_all_p1_routes(role: UserRole):
    """SYSADMIN and MANAGER are authorized (not 401/403/422) on all 72 P1 routes."""
    transport = ASGITransport(app=app, raise_app_exceptions=False)
    failures = []
    with _as_role(role):
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            for route_name, method, path, payload_factory in ALL_P1_ROUTES:
                resp = await client.request(method, path, json=payload_factory())
                if resp.status_code in (401, 403, 422):
                    failures.append(
                        f"{role.value} on {route_name} ({method} {path}): {resp.status_code} {resp.text}"
                    )
    assert not failures, "\n".join(failures)


@pytest.mark.asyncio
async def test_store_manager_inherits_manager_require_role_on_p1_routes():
    """STORE_MANAGER inherits UserRole.MANAGER across require_role()-guarded P1 routes (incl. tax & payment modes)."""
    excluded = BILLING_VIEW_ROUTES | BILLING_NEW_ROUTES | SALES_EDIT_ROUTES
    target_routes = [r for r in ALL_P1_ROUTES if r[0] not in excluded]
    transport = ASGITransport(app=app, raise_app_exceptions=False)
    failures = []
    with _as_role(UserRole.STORE_MANAGER):
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            for route_name, method, path, payload_factory in target_routes:
                resp = await client.request(method, path, json=payload_factory())
                if resp.status_code in (401, 403, 422):
                    failures.append(
                        f"STORE_MANAGER on {route_name} ({method} {path}): {resp.status_code} {resp.text}"
                    )
    assert not failures, "\n".join(failures)


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "role,allowed_routes",
    [
        (UserRole.CASHIER, CASHIER_ALLOWED),
        (UserRole.ACCOUNTANT, ACCOUNTANT_ALLOWED),
        (UserRole.INVENTORY_MANAGER, INVENTORY_MANAGER_ALLOWED),
    ],
    ids=["CASHIER", "ACCOUNTANT", "INVENTORY_MANAGER"],
)
async def test_scoped_role_matrices_on_all_p1_routes(role: UserRole, allowed_routes: set[str]):
    """CASHIER, ACCOUNTANT, and INVENTORY_MANAGER match exact P1 allow/deny matrices across all 72 routes."""
    transport = ASGITransport(app=app, raise_app_exceptions=False)
    failures = []
    with _as_role(role):
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            for route_name, method, path, payload_factory in ALL_P1_ROUTES:
                resp = await client.request(method, path, json=payload_factory())
                if route_name in allowed_routes:
                    if resp.status_code in (401, 403, 422):
                        failures.append(
                            f"{role.value} (expected allowed) on {route_name} ({method} {path}): "
                            f"{resp.status_code} {resp.text}"
                        )
                elif resp.status_code != 403:
                    failures.append(
                        f"{role.value} (expected 403) on {route_name} ({method} {path}): "
                        f"{resp.status_code} {resp.text}"
                    )
    assert not failures, "\n".join(failures)


@pytest.mark.asyncio
async def test_approval_enforce_ignores_spoofed_caller_role_from_cashier():
    """POST /approval/enforce must evaluate authenticated caller role and ignore spoofed req.caller_role."""
    u = _uid()
    doc_type = f"T4_SPOOF_{u}"
    transport = ASGITransport(app=app)

    with _as_role(UserRole.MANAGER):
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            pol_res = await client.post(
                "/api/v1/approval/policies",
                json={
                    "name": f"T4 Spoof Check {u}",
                    "code": f"T4SPF_{u}",
                    "document_type": doc_type,
                    "min_amount": 100.0,
                    "required_role": "MANAGER",
                    "priority": 1,
                },
            )
            assert pol_res.status_code == 201, pol_res.text

    with _as_role(UserRole.CASHIER):
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            enf_res = await client.post(
                "/api/v1/approval/enforce",
                json={
                    "document_type": doc_type,
                    "document_amount": "500.00",
                    "caller_role": "SYSADMIN",
                },
            )
            assert enf_res.status_code == 200, enf_res.text
            body = enf_res.json()
            assert body["requires_approval"] is True, body
            assert body["required_role"] == "MANAGER", body
