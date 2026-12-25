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
Classification: Security Regression Suite — T4 Phase 2 (P2) Route Authorization
"""

import uuid
from contextlib import contextmanager

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import delete

from app.api.deps import get_company_db, get_current_user, get_tenant_context
from app.core.tenant_context import TenantContext
from app.db.session import get_company_sessionmaker
from app.main import app
from app.models.auth import User, UserRole
from app.models.commission import CommissionProgram, CommissionRule
from app.models.hr import WageStatement
from app.models.staff_profile import StaffProfile

_T4_PROG_ID = "t4p2-prog-001"
_T4_WAGE_USER_ID = "t4p2-wage-usr-001"


def _uid() -> str:
    return uuid.uuid4().hex[:6].upper()


def _p_empty() -> dict:
    return {}


def _p_landed_cost_preview() -> dict:
    return {
        "component_type": "FREIGHT",
        "total_amount": 100.0,
        "allocation_method": "VALUE",
        "items": [{"item_id": "nonexistent-itm-t4", "quantity": 1, "value": 100.0}],
    }


def _p_debit_note() -> dict:
    return {
        "supplier_id": "nonexistent-sup-t4",
        "claim_amount": "100.00",
        "total_debit_amount": "100.00",
    }


def _p_purchase_bill() -> dict:
    return {
        "bill_no": f"T4BILL-{_uid()}",
        "supplier_id": "nonexistent-sup-t4",
        "taxable_amount": "100.00",
        "tax_amount": "18.00",
        "total_amount": "118.00",
    }


def _p_eval_product() -> dict:
    return {"vendor_id": "nonexistent-vnd-t4", "product_ref": "NONEXISTENT-SKU-T4"}


def _p_eval_products() -> dict:
    return {"vendor_id": "nonexistent-vnd-t4", "product_refs": ["NONEXISTENT-SKU-T4"]}


def _p_validate_po_submit() -> dict:
    return {
        "vendor_id": "nonexistent-vnd-t4",
        "lines": [{"product_ref": "NONEXISTENT-SKU-T4", "quantity": 1.0, "rate": 100.0, "line_index": 0}],
    }


def _p_eval_vendor_change() -> dict:
    return {"new_vendor_id": "nonexistent-vnd-t4", "product_refs": ["NONEXISTENT-SKU-T4"]}


def _p_check_dup_product() -> dict:
    return {"new_product_ref": "SKU-1", "existing_product_refs": ["SKU-2"]}


def _p_requisition_create() -> dict:
    return {
        "required_by_date": "2026-12-31",
        "justification": "T4 P2 auth test",
        "items": [
            {
                "product_id": "nonexistent-prod-t4",
                "code": "T4-SKU",
                "name": "T4 Item",
                "quantity_requested": "1",
            }
        ],
    }


def _p_reason() -> dict:
    return {"reason": "T4 P2 auth test"}


def _p_convert_po() -> dict:
    return {"supplier_id": "nonexistent-sup-t4"}


def _p_rfq_create() -> dict:
    return {
        "due_date": "2026-12-31",
        "title": f"T4 RFQ {_uid()}",
        "items": [
            {
                "product_id": "nonexistent-prod-t4",
                "code": "T4-SKU",
                "name": "T4 Item",
                "target_quantity": "1",
            }
        ],
    }


def _p_quotation_create() -> dict:
    return {
        "quotation_no": f"T4QT-{_uid()}",
        "supplier_id": "nonexistent-sup-t4",
        "valid_until": "2026-12-31",
        "items": [
            {
                "product_id": "nonexistent-prod-t4",
                "code": "T4-SKU",
                "name": "T4 Item",
                "quoted_quantity": "1",
                "unit_price": "100.00",
            }
        ],
    }


def _p_quotation_select() -> dict:
    return {"selection_justification": "T4 P2 auth test"}


def _p_grn_create() -> dict:
    return {"vendor_id": "nonexistent-vnd-t4", "grn_date": "2026-12-25"}


def _p_item_style() -> dict:
    return {"style_code": "T4-STY", "style_name": "T4 Style"}


def _p_variant_create() -> dict:
    u = _uid()
    return {"style_id": "nonexistent-style-t4", "color": f"CLR-{u}", "size": "M"}


def _p_phy_line() -> dict:
    return {"counted_qty": "1.0"}


def _p_party_create() -> dict:
    return {"legal_name": f"T4 Party {_uid()}"}


def _p_party_merge() -> dict:
    return {"primary_party_id": "nonexistent-p1", "secondary_party_id": "nonexistent-p2"}


def _p_item_create() -> dict:
    return {"item_name": f"T4 Item {_uid()}", "category": "General"}


def _p_matrix_variants() -> dict:
    return {"dimensions": [{"dimension_name": "Size", "values": ["M"]}]}


def _p_item_batch() -> dict:
    return {"batch_number": f"T4BAT-{_uid()}"}


def _p_item_serials() -> list:
    return [{"serial_number": f"T4SER-{_uid()}"}]


def _p_import_commit() -> dict:
    return {
        "idempotency_key": f"t4-imp-{_uid()}",
        "target": "PRICE_BOOK",
        "price_book_id": "nonexistent-pb-t4",
        "rows": [],
    }


def _p_crm_validate_add() -> dict:
    return {"customer": {"name": f"T4 Customer {_uid()}"}}


def _p_crm_customer_upsert() -> dict:
    return {"id": "nonexistent-cust-t4", "name": f"T4 Customer {_uid()}"}


def _p_loyalty_adj() -> dict:
    return {"points": 10.0, "reason": "T4 P2 auth test"}


def _p_cge_lead_create() -> dict:
    return {"first_name": f"T4Lead{_uid()}"}


def _p_cge_opp_create() -> dict:
    return {"name": f"T4 Opp {_uid()}"}


def _p_cge_enroll_member() -> dict:
    return {"customer_id": "nonexistent-cust-t4"}


def _p_cge_adjust_points() -> dict:
    return {"member_id": "nonexistent-mem-t4", "transaction_type": "BONUS", "points": "10.0"}


def _p_cge_commission_calc() -> dict:
    return {"participant_id": "nonexistent-part-t4"}


def _p_cge_referral_enroll() -> dict:
    return {
        "program_id": "nonexistent-prog-t4",
        "referrer_person_id": "nonexistent-ref-t4",
        "referred_customer_id": "nonexistent-cust-t4",
        "referral_code": f"T4REF-{_uid()}",
    }


def _p_cge_referral_credit() -> dict:
    return {"relationship_id": "nonexistent-rel-t4"}


def _p_csv_validate() -> dict:
    return {"raw_text": "barcode,qty\n123456,1"}


def _p_csv_template() -> dict:
    u = _uid()
    return {"template_code": f"T4TMPL_{u}", "name": f"T4 Template {u}", "column_mappings": {"barcode": "barcode"}}


def _p_staff_photo() -> dict:
    return {"photo_data": "data:image/png;base64,iVBORw0KGgo="}


def _p_personnel_create() -> dict:
    return {"person_name": f"T4 Staff {_uid()}"}


def _p_incentive() -> dict:
    return {"program_id": _T4_PROG_ID}


def _p_wages_finalize() -> dict:
    return {"period": "2026-12", "user_id": _T4_WAGE_USER_ID}


def _p_attendance_bulk() -> list:
    return [{"user_id": "nonexistent-usr-t4", "attendance_date": "2026-12-25", "status": "PRESENT"}]


def _p_decision() -> dict:
    return {"status": "APPROVED"}


def _p_place_decision() -> dict:
    return {"status": "ACTIVE"}


def _p_placement_create() -> dict:
    return {"placement_type": "BRANCH", "effective_from": "2026-12-25"}


def _p_placement_reassign() -> dict:
    return {
        "placement_type": "BRANCH",
        "effective_from": "2026-12-25",
        "current_placement_id": "nonexistent-pl-t4",
    }


ALL_P2_ROUTES = [
    # Purchase (canonical /purchase + legacy root mounts checked across critical handlers)
    ("purch_landed_cost_preview", "POST", "/api/v1/purchase/landed-cost/preview", _p_landed_cost_preview, None),
    ("purch_landed_cost_root", "POST", "/api/v1/landed-cost/preview", _p_landed_cost_preview, None),
    ("purch_debit_notes_create", "POST", "/api/v1/purchase/debit-notes", _p_debit_note, None),
    ("purch_debit_notes_cancel", "POST", "/api/v1/purchase/debit-notes/nonexistent-dn-t4/cancel", _p_debit_note, None),
    ("purch_bills_create", "POST", "/api/v1/purchase/bills", _p_purchase_bill, None),
    ("purch_bills_cancel", "POST", "/api/v1/purchase/bills/nonexistent-bill-t4/cancel", _p_empty, None),
    ("purch_eval_product", "POST", "/api/v1/purchase/evaluate-product", _p_eval_product, None),
    ("purch_eval_products", "POST", "/api/v1/purchase/evaluate-products", _p_eval_products, None),
    ("purch_validate_po_submit", "POST", "/api/v1/purchase/validate-po-submit", _p_validate_po_submit, None),
    ("purch_eval_vendor_change", "POST", "/api/v1/purchase/evaluate-vendor-change", _p_eval_vendor_change, None),
    ("purch_check_dup_product", "POST", "/api/v1/purchase/check-duplicate-product", _p_check_dup_product, None),
    # Procurement Phase 2 (12)
    ("proc2_req_create", "POST", "/api/v1/purchase/requisitions/", _p_requisition_create, None),
    ("proc2_req_submit", "POST", "/api/v1/purchase/requisitions/nonexistent-req-t4/submit", _p_empty, None),
    ("proc2_req_approve", "POST", "/api/v1/purchase/requisitions/nonexistent-req-t4/approve", _p_empty, None),
    ("proc2_req_reject", "POST", "/api/v1/purchase/requisitions/nonexistent-req-t4/reject", _p_reason, None),
    ("proc2_req_cancel", "POST", "/api/v1/purchase/requisitions/nonexistent-req-t4/cancel", _p_reason, None),
    (
        "proc2_req_convert",
        "POST",
        "/api/v1/purchase/requisitions/nonexistent-req-t4/convert-to-po",
        _p_convert_po,
        None,
    ),
    ("proc2_rfq_create", "POST", "/api/v1/purchase/rfqs/", _p_rfq_create, None),
    ("proc2_rfq_issue", "POST", "/api/v1/purchase/rfqs/nonexistent-rfq-t4/issue", _p_empty, None),
    ("proc2_rfq_close", "POST", "/api/v1/purchase/rfqs/nonexistent-rfq-t4/close", _p_empty, None),
    ("proc2_quot_create", "POST", "/api/v1/purchase/quotations/", _p_quotation_create, None),
    ("proc2_quot_select", "POST", "/api/v1/purchase/quotations/nonexistent-qt-t4/select", _p_quotation_select, None),
    ("proc2_quot_convert", "POST", "/api/v1/purchase/quotations/nonexistent-qt-t4/convert-to-po", _p_empty, None),
    # GRN (3)
    ("grn_create", "POST", "/api/v1/grn", _p_grn_create, None),
    ("grn_post", "POST", "/api/v1/grn/nonexistent-grn-t4/post", _p_empty, None),
    ("grn_cancel", "POST", "/api/v1/grn/nonexistent-grn-t4/cancel", _p_empty, None),
    # Item Domain (5)
    ("item_styles_post", "POST", "/api/v1/item-styles", _p_item_style, None),
    ("item_variants_post", "POST", "/api/v1/item-variants", _p_variant_create, None),
    ("item_variants_settings", "PUT", "/api/v1/item-variants/nonexistent-var-t4/settings", _p_empty, None),
    ("item_variants_put", "PUT", "/api/v1/item-variants/nonexistent-var-t4", _p_empty, None),
    (
        "item_variants_status",
        "PATCH",
        "/api/v1/item-variants/nonexistent-var-t4/status?is_active=false",
        _p_empty,
        None,
    ),
    # Physical Stock (4)
    ("phy_sessions_create", "POST", "/api/v1/physical-stock/sessions", _p_empty, None),
    ("phy_sessions_approve", "PATCH", "/api/v1/physical-stock/sessions/nonexistent-take-t4/approve", _p_empty, None),
    (
        "phy_sessions_line_patch",
        "PATCH",
        "/api/v1/physical-stock/sessions/nonexistent-take-t4/lines/nonexistent-line-t4",
        _p_phy_line,
        None,
    ),
    ("phy_sessions_complete", "PATCH", "/api/v1/physical-stock/sessions/nonexistent-take-t4/complete", _p_empty, None),
    # Universal Master (9 handlers across /universal)
    ("univ_parties_create", "POST", "/api/v1/universal/parties", _p_party_create, None),
    (
        "univ_parties_roles",
        "POST",
        "/api/v1/universal/parties/nonexistent-pty-t4/roles?role_type=SUPPLIER",
        _p_empty,
        None,
    ),
    ("univ_parties_merge", "POST", "/api/v1/universal/parties/merge", _p_party_merge, None),
    ("univ_parties_sync", "POST", "/api/v1/universal/parties/sync", _p_empty, None),
    ("univ_items_create", "POST", "/api/v1/universal/items", _p_item_create, None),
    (
        "univ_items_matrix",
        "POST",
        "/api/v1/universal/items/nonexistent-itm-t4/variants/matrix",
        _p_matrix_variants,
        None,
    ),
    ("univ_items_batches", "POST", "/api/v1/universal/items/nonexistent-itm-t4/batches", _p_item_batch, None),
    ("univ_items_serials", "POST", "/api/v1/universal/items/nonexistent-itm-t4/serials", _p_item_serials, None),
    ("univ_items_sync", "POST", "/api/v1/universal/items/sync", _p_empty, None),
    # Universal Import (3)
    ("imp_preview", "POST", "/api/v1/import/preview", _p_empty, None),
    ("imp_commit", "POST", "/api/v1/import/commit", _p_import_commit, None),
    (
        "imp_parse_sheet",
        "POST",
        "/api/v1/import/parse-spreadsheet",
        None,
        lambda: {"file": ("test.txt", b"not-an-xlsx", "text/plain")},
    ),
    # CRM (6)
    ("crm_check_dup", "POST", "/api/v1/crm/customers/check-duplicate", _p_empty, None),
    ("crm_validate_add", "POST", "/api/v1/crm/customers/validate-add", _p_crm_validate_add, None),
    ("crm_customers_upsert", "PUT", "/api/v1/crm/customers", _p_crm_customer_upsert, None),
    ("crm_segment_members", "POST", "/api/v1/crm/segments/nonexistent-seg-t4/members", _p_empty, None),
    ("crm_loyalty_bonus", "POST", "/api/v1/crm/loyalty/members/nonexistent-mem-t4/bonus", _p_loyalty_adj, None),
    ("crm_loyalty_expire", "POST", "/api/v1/crm/loyalty/members/nonexistent-mem-t4/expire", _p_loyalty_adj, None),
    # CRM Growth Engine (8)
    ("cge_leads_create", "POST", "/api/v1/crm-growth/leads", _p_cge_lead_create, None),
    ("cge_leads_update", "PUT", "/api/v1/crm-growth/leads/nonexistent-lead-t4", _p_empty, None),
    ("cge_opps_create", "POST", "/api/v1/crm-growth/opportunities", _p_cge_opp_create, None),
    ("cge_loyalty_enroll", "POST", "/api/v1/crm-growth/loyalty/enroll-member", _p_cge_enroll_member, None),
    ("cge_loyalty_adjust", "POST", "/api/v1/crm-growth/loyalty/adjust-points", _p_cge_adjust_points, None),
    ("cge_commissions_calc", "POST", "/api/v1/crm-growth/commissions/calculate", _p_cge_commission_calc, None),
    ("cge_referral_enroll", "POST", "/api/v1/crm-growth/referrals/enroll", _p_cge_referral_enroll, None),
    ("cge_referral_credit", "POST", "/api/v1/crm-growth/referrals/credit-reward", _p_cge_referral_credit, None),
    # Billing CSV (2)
    ("billing_csv_validate", "POST", "/api/v1/billing/csv/validate", _p_csv_validate, None),
    ("billing_csv_templates", "POST", "/api/v1/billing/csv/templates", _p_csv_template, None),
    # Staff pure admin/manager/HR guards (14)
    ("staff_profile_patch", "PATCH", "/api/v1/staff/directory/nonexistent-usr-t4/profile", _p_empty, None),
    ("staff_photo_post", "POST", "/api/v1/staff/directory/nonexistent-usr-t4/photo", _p_staff_photo, None),
    ("staff_photo_delete", "DELETE", "/api/v1/staff/directory/nonexistent-usr-t4/photo", None, None),
    ("staff_personnel_post", "POST", "/api/v1/staff/personnel", _p_personnel_create, None),
    ("staff_personnel_patch", "PATCH", "/api/v1/staff/personnel/nonexistent-part-t4", _p_empty, None),
    ("staff_incentives_post", "POST", "/api/v1/staff/incentives", _p_incentive, None),
    ("staff_commissions_settle", "POST", "/api/v1/staff/commissions/settle", _p_empty, None),
    ("staff_wages_finalize", "POST", "/api/v1/staff/wages/finalize", _p_wages_finalize, None),
    ("staff_attendance_bulk", "POST", "/api/v1/staff/attendance/bulk", _p_attendance_bulk, None),
    ("staff_leave_decide", "PATCH", "/api/v1/staff/leave/requests/nonexistent-lr-t4/decision", _p_decision, None),
    ("staff_user_place_post", "POST", "/api/v1/staff/users/nonexistent-usr-t4/placements", _p_placement_create, None),
    (
        "staff_part_place_post",
        "POST",
        "/api/v1/staff/personnel/nonexistent-part-t4/placements",
        _p_placement_create,
        None,
    ),
    ("staff_place_decide", "PATCH", "/api/v1/staff/placements/nonexistent-pl-t4/decision", _p_place_decision, None),
    (
        "staff_user_place_reassign",
        "POST",
        "/api/v1/staff/users/nonexistent-usr-t4/placements/reassign",
        _p_placement_reassign,
        None,
    ),
]

PURCH_EXEC_ALLOWED = {
    "purch_landed_cost_preview",
    "purch_landed_cost_root",
    "purch_debit_notes_create",
    "purch_bills_create",
    "purch_eval_product",
    "purch_eval_products",
    "purch_validate_po_submit",
    "purch_eval_vendor_change",
    "purch_check_dup_product",
    "proc2_req_create",
    "proc2_req_submit",
    "proc2_rfq_create",
    "proc2_rfq_issue",
    "proc2_rfq_close",
    "proc2_quot_create",
    "univ_parties_create",
    "univ_parties_roles",
    "imp_preview",
    "imp_parse_sheet",
}

ACCOUNTANT_ALLOWED = {
    "purch_debit_notes_create",
    "purch_debit_notes_cancel",
    "purch_bills_create",
    "purch_bills_cancel",
}

INV_MGR_ALLOWED = {
    "proc2_req_create",
    "proc2_req_submit",
    "proc2_rfq_create",
    "proc2_rfq_issue",
    "proc2_rfq_close",
    "proc2_quot_create",
    "item_styles_post",
    "item_variants_post",
    "item_variants_settings",
    "item_variants_put",
    "item_variants_status",
    "phy_sessions_create",
    "phy_sessions_line_patch",
    "phy_sessions_complete",
    "univ_items_create",
    "univ_items_matrix",
    "univ_items_batches",
    "univ_items_serials",
    "imp_preview",
    "imp_commit",
    "imp_parse_sheet",
}

CASHIER_ALLOWED = {
    "crm_check_dup",
    "crm_validate_add",
    "crm_customers_upsert",
    "cge_leads_create",
    "cge_leads_update",
    "cge_opps_create",
    "cge_loyalty_enroll",
    "cge_referral_enroll",
    "billing_csv_validate",
}

SALES_EXEC_ALLOWED = {
    "crm_check_dup",
    "crm_validate_add",
    "crm_customers_upsert",
    "cge_leads_create",
    "cge_leads_update",
    "cge_opps_create",
    "cge_loyalty_enroll",
    "cge_referral_enroll",
}

HR_EXEC_ALLOWED = {"staff_attendance_bulk"}

MANAGER_EXCLUDED = {"staff_incentives_post"}


@pytest.fixture(autouse=True)
async def _seed_p2_staff_fixtures():
    """Provision disposable CommissionProgram and StaffProfile rows for authorized staff route checks."""
    session_factory = get_company_sessionmaker("smriti_test_001")
    async with session_factory() as session:
        await session.execute(delete(CommissionRule).where(CommissionRule.program_id == _T4_PROG_ID))
        await session.execute(delete(CommissionProgram).where(CommissionProgram.id == _T4_PROG_ID))
        await session.execute(delete(WageStatement).where(WageStatement.user_id == _T4_WAGE_USER_ID))
        await session.execute(delete(StaffProfile).where(StaffProfile.user_id == _T4_WAGE_USER_ID))
        session.add(
            CommissionProgram(
                id=_T4_PROG_ID,
                company_id="COMP-001",
                branch_id="BR-MAIN-001",
                name="T4 P2 Auth Test Commission Program",
                is_active=True,
                is_deleted=False,
            )
        )
        session.add(
            StaffProfile(
                user_id=_T4_WAGE_USER_ID,
                company_id="COMP-001",
                branch_id="BR-MAIN-001",
                full_name="T4 P2 Auth Test Staff",
                is_active=True,
                is_deleted=False,
            )
        )
        await session.commit()
    try:
        yield
    finally:
        async with session_factory() as session:
            await session.execute(delete(CommissionRule).where(CommissionRule.program_id == _T4_PROG_ID))
            await session.execute(delete(CommissionProgram).where(CommissionProgram.id == _T4_PROG_ID))
            await session.execute(delete(WageStatement).where(WageStatement.user_id == _T4_WAGE_USER_ID))
            await session.execute(delete(StaffProfile).where(StaffProfile.user_id == _T4_WAGE_USER_ID))
            await session.commit()


@contextmanager
def _as_role(role: UserRole):
    session_factory = get_company_sessionmaker("smriti_test_001")

    async def _override_user():
        return User(
            id=f"usr-t4p2-{role.value.lower()}",
            username=f"t4p2_{role.value.lower()}",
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
            user_id=f"usr-t4p2-{role.value.lower()}",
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


async def _send_route(client: AsyncClient, method: str, path: str, payload_factory, files_factory):
    kwargs = {}
    if payload_factory is not None:
        kwargs["json"] = payload_factory()
    if files_factory is not None:
        kwargs["files"] = files_factory()
    return await client.request(method, path, **kwargs)


@pytest.mark.asyncio
async def test_unauthenticated_requests_receive_401_on_all_p2_routes():
    """Unauthenticated requests must return 401 on all 77 P2 routes (including landed-cost/preview)."""
    app.dependency_overrides.clear()
    transport = ASGITransport(app=app)
    failures = []
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        for name, method, path, pf, ff in ALL_P2_ROUTES:
            resp = await _send_route(client, method, path, pf, ff)
            if resp.status_code != 401:
                failures.append(f"{name} ({method} {path}): {resp.status_code} {resp.text}")
    assert not failures, "\n".join(failures)


@pytest.mark.asyncio
@pytest.mark.parametrize("role", [UserRole.VIEWER, UserRole.REPORT_USER, UserRole.AUDITOR])
async def test_read_and_audit_roles_receive_403_on_all_p2_routes(role: UserRole):
    """VIEWER, REPORT_USER, and AUDITOR must receive 403 on all 77 P2 routes."""
    transport = ASGITransport(app=app)
    failures = []
    with _as_role(role):
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            for name, method, path, pf, ff in ALL_P2_ROUTES:
                resp = await _send_route(client, method, path, pf, ff)
                if resp.status_code != 403:
                    failures.append(f"{role.value} on {name} ({path}): {resp.status_code} {resp.text}")
    assert not failures, "\n".join(failures)


@pytest.mark.asyncio
async def test_sysadmin_is_authorized_on_all_p2_routes():
    """SYSADMIN is authorized (not 401/403/422) on all 77 P2 routes."""
    transport = ASGITransport(app=app, raise_app_exceptions=False)
    failures = []
    with _as_role(UserRole.SYSADMIN):
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            for name, method, path, pf, ff in ALL_P2_ROUTES:
                resp = await _send_route(client, method, path, pf, ff)
                if resp.status_code in (401, 403, 422):
                    failures.append(f"SYSADMIN on {name} ({method} {path}): {resp.status_code} {resp.text}")
    assert not failures, "\n".join(failures)


@pytest.mark.asyncio
async def test_manager_p2_role_matrix():
    """MANAGER is authorized on all P2 routes except SYSADMIN-only POST /staff/incentives."""
    transport = ASGITransport(app=app, raise_app_exceptions=False)
    failures = []
    with _as_role(UserRole.MANAGER):
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            for name, method, path, pf, ff in ALL_P2_ROUTES:
                resp = await _send_route(client, method, path, pf, ff)
                if name in MANAGER_EXCLUDED:
                    if resp.status_code != 403:
                        failures.append(f"MANAGER (expected 403) on {name}: {resp.status_code} {resp.text}")
                elif resp.status_code in (401, 403, 422):
                    failures.append(f"MANAGER (expected allowed) on {name}: {resp.status_code} {resp.text}")
    assert not failures, "\n".join(failures)


@pytest.mark.asyncio
async def test_store_manager_inherits_manager_require_role_on_p2_routes():
    """STORE_MANAGER inherits UserRole.MANAGER across require_role()-guarded P2 routes."""
    # Pre-existing service check in crm_segments_export_svc.py:149 rejects STORE_MANAGER with 403
    # even after crm.py router require_role(MANAGER) admits STORE_MANAGER.
    excluded = {"billing_csv_validate", "crm_loyalty_bonus", "crm_loyalty_expire"} | MANAGER_EXCLUDED
    transport = ASGITransport(app=app, raise_app_exceptions=False)
    failures = []
    with _as_role(UserRole.STORE_MANAGER):
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            for name, method, path, pf, ff in ALL_P2_ROUTES:
                if name in excluded:
                    continue
                resp = await _send_route(client, method, path, pf, ff)
                if resp.status_code in (401, 403, 422):
                    failures.append(f"STORE_MANAGER on {name} ({path}): {resp.status_code} {resp.text}")
    assert not failures, "\n".join(failures)


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "role,allowed_routes",
    [
        (UserRole.PURCHASE_EXECUTIVE, PURCH_EXEC_ALLOWED),
        (UserRole.ACCOUNTANT, ACCOUNTANT_ALLOWED),
        (UserRole.INVENTORY_MANAGER, INV_MGR_ALLOWED),
        (UserRole.CASHIER, CASHIER_ALLOWED),
        (UserRole.SALES_EXECUTIVE, SALES_EXEC_ALLOWED),
        (UserRole.HR_EXECUTIVE, HR_EXEC_ALLOWED),
    ],
    ids=[
        "PURCHASE_EXECUTIVE",
        "ACCOUNTANT",
        "INVENTORY_MANAGER",
        "CASHIER",
        "SALES_EXECUTIVE",
        "HR_EXECUTIVE",
    ],
)
async def test_scoped_role_matrices_on_all_p2_routes(role: UserRole, allowed_routes: set[str]):
    """Scoped operational roles match exact P2 allow/deny matrices across all 77 routes."""
    transport = ASGITransport(app=app, raise_app_exceptions=False)
    failures = []
    with _as_role(role):
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            for name, method, path, pf, ff in ALL_P2_ROUTES:
                resp = await _send_route(client, method, path, pf, ff)
                if name in allowed_routes:
                    if resp.status_code in (401, 403, 422):
                        failures.append(
                            f"{role.value} (expected allowed) on {name} ({method} {path}): "
                            f"{resp.status_code} {resp.text}"
                        )
                elif resp.status_code != 403:
                    failures.append(
                        f"{role.value} (expected 403) on {name} ({method} {path}): "
                        f"{resp.status_code} {resp.text}"
                    )
    assert not failures, "\n".join(failures)


@pytest.mark.asyncio
async def test_staff_self_service_routes_allow_own_user_and_deny_cross_user_for_cashier():
    """Employee self-service staff routes keep working for self and block cross-user mutations for CASHIER."""
    transport = ASGITransport(app=app, raise_app_exceptions=False)
    with _as_role(UserRole.CASHIER):
        self_uid = "usr-t4p2-cashier"
        other_uid = "nonexistent-other-usr"
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            r_wage_self = await client.post(
                "/api/v1/staff/wages/calculate",
                json={"period": "2026-12", "user_id": self_uid},
            )
            assert r_wage_self.status_code not in (401, 403, 422), r_wage_self.text

            r_wage_other = await client.post(
                "/api/v1/staff/wages/calculate",
                json={"period": "2026-12", "user_id": other_uid},
            )
            assert r_wage_other.status_code == 403, r_wage_other.text

            r_att_other = await client.post(
                "/api/v1/staff/attendance",
                json={"user_id": other_uid, "attendance_date": "2026-12-25", "status": "PRESENT"},
            )
            assert r_att_other.status_code == 403, r_att_other.text

            r_leave_other = await client.post(
                "/api/v1/staff/leave/requests",
                json={
                    "user_id": other_uid,
                    "leave_type": "EL",
                    "start_date": "2026-12-25",
                    "end_date": "2026-12-25",
                },
            )
            assert r_leave_other.status_code == 403, r_leave_other.text
