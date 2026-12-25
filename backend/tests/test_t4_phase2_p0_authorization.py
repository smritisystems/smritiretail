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
Classification: Security Regression Suite — T4 Phase 2 (P0) Route Authorization
"""

from contextlib import contextmanager

import pytest
from httpx import ASGITransport, AsyncClient

from app.api.deps import get_company_db, get_current_user, get_tenant_context
from app.core.tenant_context import TenantContext
from app.db.session import get_company_sessionmaker
from app.main import app
from app.models.auth import User, UserRole


def _p_gov_system_params() -> dict:
    return {"key": "T4_P0_AUTH_KEY", "value": "1", "category": "General"}


def _p_gov_stock_method() -> str:
    return "AUTO"


def _p_gov_reopen_day() -> dict:
    return {"reopen_date": "2026-12-25", "reason": "T4 P0 auth test"}


def _p_gov_promotions() -> dict:
    return {
        "name": "T4 P0 Auth Promo",
        "promo_type": "FLAT",
        "value": 5.0,
        "start_date": "2026-12-01",
        "end_date": "2026-12-31",
    }


def _p_sysparam_single() -> dict:
    return {"value": "COMMON", "terminal_id": "COMMON", "scope_level": "COMPANY"}


def _p_sysparam_batch() -> dict:
    return {"items": []}


def _p_sysparam_seed() -> dict:
    return {"profile": "RETAIL", "overwrite_existing": False}


def _p_cap_flag_toggle() -> dict:
    return {"enable": False}


def _p_cap_tenant_toggle() -> dict:
    return {"capability_code": "NONEXISTENT_CAP_T4", "enable": False, "force": False}


def _p_debug_outbox() -> dict:
    return {
        "service_id": "einvoice",
        "action": "TEST_PING",
        "payload": "{}",
        "idempotency_key": "t4-p0-debug-idem",
    }


def _p_boundaries_gl_post() -> dict:
    return {
        "voucher_type": "JOURNAL",
        "narration": "T4 P0 auth test",
        "entries": [
            {"account_code": "1010", "debit_amount": 100.0, "credit_amount": 0.0},
            {"account_code": "4010", "debit_amount": 0.0, "credit_amount": 100.0},
        ],
    }


def _p_boundaries_stock_movements() -> dict:
    return {
        "product_id": "nonexistent-prod-t4",
        "quantity": 1.0,
        "movement_type": "IN",
    }


def _p_empty() -> dict:
    return {}


def _p_validate_code() -> dict:
    return {"company_code": "TST"}


def _p_company_profile() -> dict:
    return {"trade_name": "T4 P0 Auth Test Store"}


ALL_17_P0_ROUTES = [
    ("gov_system_params", "PUT", "/api/v1/governance/system-params", _p_gov_system_params),
    ("gov_stock_number_method", "PUT", "/api/v1/governance/stock-number-method", _p_gov_stock_method),
    ("gov_reopen_day", "POST", "/api/v1/governance/reopen-day", _p_gov_reopen_day),
    ("gov_promotions", "POST", "/api/v1/governance/promotions", _p_gov_promotions),
    ("sysparam_update_single", "PUT", "/api/v1/system-parameters/NONEXISTENT_PARAM_T4", _p_sysparam_single),
    ("sysparam_save_batch", "POST", "/api/v1/system-parameters/save-batch", _p_sysparam_batch),
    ("sysparam_seed_profile", "POST", "/api/v1/system-parameters/seed-profile", _p_sysparam_seed),
    (
        "cap_feature_flag_toggle",
        "POST",
        "/api/v1/capabilities/feature-flags/NONEXISTENT_FLAG/toggle",
        _p_cap_flag_toggle,
    ),
    ("cap_tenant_toggle", "POST", "/api/v1/capabilities/tenant/toggle", _p_cap_tenant_toggle),
    ("compliance_debug_outbox", "POST", "/api/v1/compliance/debug/outbox", _p_debug_outbox),
    ("boundaries_gl_post", "POST", "/api/v1/boundaries/gl/post", _p_boundaries_gl_post),
    ("boundaries_stock_movements", "POST", "/api/v1/boundaries/stock-movements", _p_boundaries_stock_movements),
    ("boundaries_stock_rebuild", "POST", "/api/v1/boundaries/stock/rebuild", _p_empty),
    ("cost_recalculate_wac_backfill", "POST", "/api/v1/cost/recalculate-wac-backfill", _p_empty),
    ("control_center_validate_code", "POST", "/api/v1/control-center/companies/validate-code", _p_validate_code),
    ("company_put_root", "PUT", "/api/v1/company", _p_company_profile),
    ("company_put_profile", "PUT", "/api/v1/company/profile", _p_company_profile),
]

ROUTE_MAP = {name: (method, path, factory) for name, method, path, factory in ALL_17_P0_ROUTES}

MANAGER_ALLOWED = {
    "company_put_root",
    "company_put_profile",
    "sysparam_update_single",
    "sysparam_save_batch",
    "boundaries_gl_post",
    "boundaries_stock_movements",
}

SYSADMIN_ONLY = {
    "gov_system_params",
    "gov_stock_number_method",
    "gov_reopen_day",
    "gov_promotions",
    "sysparam_seed_profile",
    "cap_feature_flag_toggle",
    "cap_tenant_toggle",
    "compliance_debug_outbox",
    "boundaries_stock_rebuild",
    "cost_recalculate_wac_backfill",
    "control_center_validate_code",
}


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


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "route_name,method,path,payload_factory",
    ALL_17_P0_ROUTES,
    ids=[r[0] for r in ALL_17_P0_ROUTES],
)
async def test_unauthenticated_requests_receive_401_on_all_17_p0_routes(
    route_name: str,
    method: str,
    path: str,
    payload_factory,
):
    """(a) Unauthenticated request (no override / no token) must return 401 on all 17 P0 routes."""
    app.dependency_overrides.clear()
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        resp = await client.request(method, path, json=payload_factory())
        assert resp.status_code == 401, f"Unauth on {route_name} ({method} {path}): {resp.status_code} {resp.text}"


@pytest.mark.asyncio
@pytest.mark.parametrize("role", [UserRole.VIEWER, UserRole.REPORT_USER, UserRole.AUDITOR, UserRole.CASHIER])
@pytest.mark.parametrize(
    "route_name,method,path,payload_factory",
    ALL_17_P0_ROUTES,
    ids=[r[0] for r in ALL_17_P0_ROUTES],
)
async def test_low_privilege_roles_receive_403_on_all_17_p0_routes(
    role: UserRole,
    route_name: str,
    method: str,
    path: str,
    payload_factory,
):
    """(b) VIEWER, REPORT_USER, AUDITOR, and CASHIER must receive 403 on all 17 P0 routes."""
    transport = ASGITransport(app=app)
    with _as_role(role):
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            resp = await client.request(method, path, json=payload_factory())
            assert resp.status_code == 403, f"{role.value} on {route_name} ({path}): {resp.status_code} {resp.text}"


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "route_name,method,path,payload_factory",
    ALL_17_P0_ROUTES,
    ids=[r[0] for r in ALL_17_P0_ROUTES],
)
async def test_sysadmin_is_authorized_on_all_17_p0_routes(
    route_name: str,
    method: str,
    path: str,
    payload_factory,
):
    """(c) SYSADMIN is authorized (not 401/403, not 422) on all 17 P0 routes."""
    transport = ASGITransport(app=app)
    with _as_role(UserRole.SYSADMIN):
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            resp = await client.request(method, path, json=payload_factory())
            assert resp.status_code not in (401, 403), (
                f"SYSADMIN on {route_name} ({method} {path}): {resp.status_code} {resp.text}"
            )
            assert resp.status_code != 422, f"Invalid test payload on {route_name}: {resp.text}"


@pytest.mark.asyncio
@pytest.mark.parametrize("route_name", sorted(MANAGER_ALLOWED))
async def test_manager_is_authorized_on_delegated_store_and_boundary_routes(route_name: str):
    """(d1) MANAGER is authorized on company profile, system-parameters writes, gl/post, and stock-movements."""
    method, path, payload_factory = ROUTE_MAP[route_name]
    transport = ASGITransport(app=app)
    with _as_role(UserRole.MANAGER):
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            resp = await client.request(method, path, json=payload_factory())
            assert resp.status_code not in (401, 403), (
                f"MANAGER on {route_name} ({method} {path}): {resp.status_code} {resp.text}"
            )
            assert resp.status_code != 422, f"Invalid test payload on {route_name}: {resp.text}"


@pytest.mark.asyncio
@pytest.mark.parametrize("route_name", sorted(SYSADMIN_ONLY))
async def test_manager_receives_403_on_all_sysadmin_only_routes(route_name: str):
    """(d2) MANAGER receives 403 on all 11 SYSADMIN-only P0 routes."""
    method, path, payload_factory = ROUTE_MAP[route_name]
    transport = ASGITransport(app=app)
    with _as_role(UserRole.MANAGER):
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            resp = await client.request(method, path, json=payload_factory())
            assert resp.status_code == 403, f"MANAGER on {route_name} ({path}): {resp.status_code} {resp.text}"


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "route_name",
    ["boundaries_gl_post", "boundaries_stock_movements", *sorted(SYSADMIN_ONLY)],
)
async def test_accountant_boundary_and_sysadmin_gates(route_name: str):
    """(e) ACCOUNTANT is authorized on boundaries/gl/post; 403 on stock-movements and SYSADMIN-only routes."""
    method, path, payload_factory = ROUTE_MAP[route_name]
    transport = ASGITransport(app=app)
    with _as_role(UserRole.ACCOUNTANT):
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            resp = await client.request(method, path, json=payload_factory())
            if route_name == "boundaries_gl_post":
                assert resp.status_code not in (401, 403, 422), (
                    f"ACCOUNTANT on {route_name}: {resp.status_code} {resp.text}"
                )
            else:
                assert resp.status_code == 403, f"ACCOUNTANT on {route_name}: {resp.status_code} {resp.text}"


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "route_name",
    ["boundaries_stock_movements", "boundaries_gl_post", *sorted(SYSADMIN_ONLY)],
)
async def test_inventory_manager_boundary_and_sysadmin_gates(route_name: str):
    """(f) INVENTORY_MANAGER is authorized on boundaries/stock-movements; 403 on gl/post and SYSADMIN-only routes."""
    method, path, payload_factory = ROUTE_MAP[route_name]
    transport = ASGITransport(app=app)
    with _as_role(UserRole.INVENTORY_MANAGER):
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            resp = await client.request(method, path, json=payload_factory())
            if route_name == "boundaries_stock_movements":
                assert resp.status_code not in (401, 403, 422), (
                    f"INVENTORY_MANAGER on {route_name}: {resp.status_code} {resp.text}"
                )
            else:
                assert resp.status_code == 403, (
                    f"INVENTORY_MANAGER on {route_name}: {resp.status_code} {resp.text}"
                )
