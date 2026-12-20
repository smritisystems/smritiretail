"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 7.2.0
Created      : 2026-12-20
Modified     : 2026-12-20
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Internal
Target Test  : MOD-07 CRM Router & Service Decomposition Characterization Suite
"""

from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest
from fastapi import HTTPException

from app.api.deps import TenantContext
from app.api.v1 import crm as crm_router_module
from app.services.crm_360_svc import Crm360Service, _derive_corporate_store_type
from app.services.crm_hierarchy_svc import CrmHierarchyService, extract_customer_hierarchy_meta
from app.services.crm_query_svc import CrmQueryService
from app.services.crm_segments_export_svc import CrmSegmentsExportService


def _tenant() -> TenantContext:
    return TenantContext(company_id="COMP-001", branch_id="MAIN")


def test_crm_router_has_no_direct_orm_calls():
    router_path = Path(__file__).resolve().parents[1] / "api" / "v1" / "crm.py"
    source = router_path.read_text(encoding="utf-8")
    forbidden_tokens = [
        "db.execute(",
        "db.scalar(",
        "db.add(",
        "db.commit(",
        "db.refresh(",
        "select(",
        "aliased(",
    ]
    for token in forbidden_tokens:
        assert token not in source, f"Unexpected direct ORM token '{token}' found in api/v1/crm.py"


def test_crm_router_preserves_legacy_symbol_and_route_contracts():
    assert callable(crm_router_module._extract_customer_hierarchy_meta)
    assert crm_router_module._extract_customer_hierarchy_meta is extract_customer_hierarchy_meta
    assert callable(crm_router_module.require_cross_company_customer_access)

    paths = {(route.path, tuple(sorted(route.methods or []))) for route in crm_router_module.router.routes}
    expected_paths = [
        ("/customers/directory", ("GET",)),
        ("/customers/validate-add", ("POST",)),
        ("/enterprise/customers/search", ("GET",)),
        ("/customers/{customer_id}/commercial-summary", ("GET",)),
        ("/customers/{customer_id}/corporate-360", ("GET",)),
        ("/customers/{customer_id}/dependants", ("GET",)),
        ("/customers/{customer_id}/dependants", ("POST",)),
        ("/customers/{customer_id}/hierarchy", ("GET",)),
        ("/customers/{customer_id}/bulk-assign-dependants", ("POST",)),
        ("/customers/{customer_id}/assignable-children", ("GET",)),
        ("/customers/{customer_id}/loyalty", ("GET",)),
        ("/customers/{customer_id}/credit", ("GET",)),
        ("/customers/{customer_id}/purchases", ("GET",)),
        ("/customers/{customer_id}/summary", ("GET",)),
        ("/customers/{customer_id}/360", ("GET",)),
        ("/customer-groups/{group_id}", ("PUT",)),
        ("/customer-groups/{group_id}", ("PATCH",)),
        ("/customer-groups/{group_id}/code", ("PATCH",)),
        ("/customer-price-groups", ("GET",)),
        ("/segments", ("GET",)),
        ("/segments", ("POST",)),
        ("/segments/{segment_id}", ("GET",)),
        ("/segments/{segment_id}/members", ("POST",)),
        ("/customers/{customer_id}/segments", ("GET",)),
        ("/export/customers", ("GET",)),
        ("/export/customers/batch", ("GET",)),
        ("/loyalty/members/{member_id}/bonus", ("POST",)),
        ("/loyalty/members/{member_id}/expire", ("POST",)),
    ]
    for path, methods in expected_paths:
        assert (path, methods) in paths, f"Missing expected CRM route {(path, methods)}"


@pytest.mark.asyncio
async def test_validate_customer_add_checks_existing_and_db_contacts():
    persisted_row = SimpleNamespace(mobile="9876543210", email="taken@example.com")
    scalars_mock = MagicMock()
    scalars_mock.all.return_value = [persisted_row]
    result_mock = MagicMock()
    result_mock.scalars.return_value = scalars_mock

    db = AsyncMock()
    db.execute.return_value = result_mock

    svc = CrmQueryService(db, _tenant())

    valid_res = await svc.validate_customer_add(
        {"name": "Acme Store", "mobile": "9123456789", "email": "acme@example.com", "customer_group_id": "CG-Retail"},
        existing_customers=[],
    )
    assert valid_res["valid"] is True
    assert valid_res["errors"] == []

    dup_res = await svc.validate_customer_add(
        {"name": "Acme Dup", "mobile": "9876543210", "email": "taken@example.com", "customer_group_id": "CG-Retail"},
        existing_customers=[],
    )
    assert dup_res["valid"] is False
    assert any("9876543210" in err for err in dup_res["errors"])
    assert any("taken@example.com" in err for err in dup_res["errors"])


@pytest.mark.asyncio
async def test_get_customer_credit_projects_group_and_policy_fields():
    grp = SimpleNamespace(
        id="CG-CORP",
        name="Corporate Group",
        credit_limit=100000.0,
        unlimited_credit=False,
        credit_days=45,
        credit_hold=False,
    )
    pol = SimpleNamespace(payment_term="Net 45", payment_category="CREDIT")
    cust = SimpleNamespace(
        id="cust-1",
        code="CUST-001",
        name="Retail Corp",
        outstanding=25000.0,
        group=grp,
        policy=pol,
    )
    scalars_mock = MagicMock()
    scalars_mock.first.return_value = cust
    result_mock = MagicMock()
    result_mock.scalars.return_value = scalars_mock

    db = AsyncMock()
    db.execute.return_value = result_mock

    svc = CrmQueryService(db, _tenant())
    credit = await svc.get_customer_credit("cust-1")

    assert credit["credit_limit"] == 100000.0
    assert credit["outstanding"] == 25000.0
    assert credit["available_credit"] == 75000.0
    assert credit["utilisation_pct"] == 25.0
    assert credit["payment_term"] == "Net 45"
    assert credit["payment_category"] == "CREDIT"


@pytest.mark.asyncio
async def test_loyalty_adjustment_enforces_manager_role_and_positive_points():
    db = AsyncMock()
    svc = CrmSegmentsExportService(db, _tenant())

    cashier = SimpleNamespace(id="u-cashier", role="CASHIER")
    with pytest.raises(HTTPException) as exc_info:
        await svc.adjust_loyalty_points(
            member_id="mem-1",
            points=10,
            reason="Test",
            reference_id="",
            current_user=cashier,
            mode="bonus",
        )
    assert exc_info.value.status_code == 403

    manager = SimpleNamespace(id="u-mgr", role="MANAGER")
    with pytest.raises(HTTPException) as val_exc:
        await svc.adjust_loyalty_points(
            member_id="mem-1",
            points=0,
            reason="Test",
            reference_id="",
            current_user=manager,
            mode="expire",
        )
    assert val_exc.value.status_code == 422


def test_store_type_and_hierarchy_service_instantiation():
    assert _derive_corporate_store_type("Mumbai NDC Hub", None) == "Distribution Center"
    assert _derive_corporate_store_type("Reliance Fresh Koramangala", None) == "Supermarket"
    assert Crm360Service is not None
    assert CrmHierarchyService is not None
