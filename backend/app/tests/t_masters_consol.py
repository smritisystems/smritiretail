"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 3.17.0
Created      : 2026-07-14
Modified     : 2026-07-14
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Internal
"""

import uuid
import pytest
from httpx import AsyncClient, ASGITransport
from sqlalchemy import select

from app.main import app
from app.models.auth import User, UserRole
from app.models.tenant import Company, Branch
from app.models.master_lookup import MasterType, MasterValue
from app.models.attributes import VariantTemplate
from app.api.deps import TenantContext, get_db, get_company_db, get_tenant_context
from app.core.security import hash_password, create_access_token
from app.tests.conftest import clear_db

pytestmark = pytest.mark.asyncio


@pytest.fixture(autouse=True)
async def override_db(db_session):
    await clear_db(db_session)

    async def _get_db():
        yield db_session
    app.dependency_overrides[get_db] = _get_db
    app.dependency_overrides[get_company_db] = _get_db
    try:
        yield
    finally:
        try:
            await clear_db(db_session)
        except Exception:
            pass
        app.dependency_overrides.pop(get_db, None)
        app.dependency_overrides.pop(get_company_db, None)
        app.dependency_overrides.pop(get_tenant_context, None)


async def _setup_admin_and_auth_headers(db_session):
    s = uuid.uuid4().hex[:6]
    company = Company(
        id=f"comp-test-{s}",
        name=f"Test Company {s}",
        gst_number="27ABCDE1234F1Z5",
        is_active=True,
    )
    branch = Branch(
        id=f"br-test-{s}",
        company_id=company.id,
        name=f"Test Branch {s}",
        code=f"BR-TEST-{s}",
        is_active=True,
    )
    user = User(
        id=f"usr-admin-{s}",
        username=f"admin_user_{s}",
        email=f"admin_{s}@smriti.test",
        hashed_password=hash_password("Admin@1234"),
        role=UserRole.SYSADMIN,
        is_active=True,
        is_deleted=False,
        company_id=company.id,
        branch_id=branch.id,
    )
    db_session.add_all([company, branch, user])
    await db_session.commit()

    token = create_access_token(data={
        "sub": user.id,
        "username": user.username,
        "role": user.role.value,
        "company_id": company.id,
        "branch_id": branch.id,
        "jti": str(uuid.uuid4()),
        "type": "access",
    })
    headers = {"Authorization": f"Bearer {token}"}
    async def _gt():
        return TenantContext(company_id=company.id, branch_id=branch.id)
    app.dependency_overrides[get_tenant_context] = _gt
    return company, branch, user, headers


# ===========================================================================
# Tier-2 masters tests
# ===========================================================================

async def test_company_crud(db_session):
    company, branch, user, headers = await _setup_admin_and_auth_headers(db_session)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        # 1. Create company
        res_create = await client.post("/api/v1/masters/companies", headers=headers, json={
            "name": "New Company LLC",
            "gstNumber": "27XXXXX1234F1ZX",
            "status": "Active"
        })
        assert res_create.status_code == 201
        data_create = res_create.json()
        assert "comp-" in data_create["id"]
        assert data_create["name"] == "New Company LLC"
        assert data_create["gstNumber"] == "27XXXXX1234F1ZX"
        assert data_create["status"] == "Active"

        new_comp_id = data_create["id"]

        # 2. Get list of companies
        res_list = await client.get("/api/v1/masters/companies", headers=headers)
        assert res_list.status_code == 200
        data_list = res_list.json()
        assert any(x["id"] == new_comp_id for x in data_list)

        # 3. Update company
        res_update = await client.put(f"/api/v1/masters/companies/{new_comp_id}", headers=headers, json={
            "name": "Updated Company LLC",
            "gstNumber": "27YYYYY1234F1ZX",
            "status": "Inactive"
        })
        assert res_update.status_code == 200
        data_update = res_update.json()
        assert data_update["name"] == "Updated Company LLC"
        assert data_update["gstNumber"] == "27YYYYY1234F1ZX"
        assert data_update["status"] == "Inactive"

        # 4. Delete (soft-delete) company
        res_delete = await client.delete(f"/api/v1/masters/companies/{new_comp_id}", headers=headers)
        assert res_delete.status_code == 200
        assert res_delete.json() == {"success": True, "deletedId": new_comp_id}

        # Check list again, it should be soft-deleted
        res_list_after = await client.get("/api/v1/masters/companies", headers=headers)
        assert res_list_after.status_code == 200
        data_list_after = res_list_after.json()
        assert not any(x["id"] == new_comp_id for x in data_list_after)


async def test_branch_warehouse_crud_and_store_retirement(db_session):
    company, branch, user, headers = await _setup_admin_and_auth_headers(db_session)
    s = uuid.uuid4().hex[:6]

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        # Create Branch
        res_branch = await client.post("/api/v1/masters/branches", headers=headers, json={
            "company": company.id,
            "name": f"Second Branch {s}",
            "code": f"BR-SEC-{s}"
        })
        assert res_branch.status_code == 201
        new_branch_id = res_branch.json()["id"]

        # Stores have been retired in Phase C; warehouses are the supported entity.
        res_store = await client.post("/api/v1/masters/stores", headers=headers, json={
            "branch": branch.id,
            "code": f"ST-{s}",
            "name": f"Main Retail Store {s}",
            "store_type": "Retail",
            "address": "123 Main Street",
            "status": "Active"
        })
        assert res_store.status_code == 410
        assert "retired" in res_store.json()["detail"].lower()

        # Create Warehouse
        res_wh = await client.post("/api/v1/masters/warehouses", headers=headers, json={
            "branch": branch.id,
            "code": f"WH-{s}",
            "name": f"Central Distribution Warehouse {s}",
            "is_transit": False,
            "address": "456 industrial area",
            "status": "Active"
        })
        assert res_wh.status_code == 201
        new_wh_id = res_wh.json()["id"]

        # Verify the active warehouse resource remains available.
        res_warehouses = await client.get("/api/v1/masters/warehouses", headers=headers)
        assert res_warehouses.status_code == 200
        assert any(x["id"] == new_wh_id for x in res_warehouses.json())


async def test_lookups_validation_and_soft_delete(db_session):
    company, branch, user, headers = await _setup_admin_and_auth_headers(db_session)
    dept_code = f"dept_{uuid.uuid4().hex[:6]}"

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        # 1. Create a MasterType (lookup definition)
        res_type = await client.post("/api/v1/masters/lookup-types", headers=headers, json={
            "code": dept_code,
            "label": "Company Department",
            "field_schema": {
                "type": "object",
                "properties": {
                    "cost_center": {"type": "string"},
                    "budget": {"type": "number"}
                },
                "required": ["cost_center"],
                "additionalProperties": False
            }
        })
        assert res_type.status_code == 201

        # 2. Attempt to create valid lookup value
        res_val_ok = await client.post(f"/api/v1/masters/lookup/{dept_code}/values", headers=headers, json={
            "code": "HR",
            "name": "Human Resources",
            "data": {"cost_center": "CC-HR-01", "budget": 50000}
        })
        assert res_val_ok.status_code == 201
        val_id = res_val_ok.json()["id"]

        # 3. Attempt to create invalid lookup value (fails schema validation)
        res_val_fail = await client.post(f"/api/v1/masters/lookup/{dept_code}/values", headers=headers, json={
            "code": "FIN",
            "name": "Finance",
            "data": {"cost_center": 12345}  # should be string
        })
        assert res_val_fail.status_code == 400
        assert "Validation failed" in res_val_fail.json()["detail"]

        # 4. Attempt to create invalid lookup value (violates additionalProperties)
        res_val_fail2 = await client.post(f"/api/v1/masters/lookup/{dept_code}/values", headers=headers, json={
            "code": "IT",
            "name": "Information Tech",
            "data": {"cost_center": "CC-IT-01", "extra": "garbage"}
        })
        assert res_val_fail2.status_code == 400

        # 5. List lookup values (should have 1 HR)
        res_list = await client.get(f"/api/v1/masters/lookup/{dept_code}/values", headers=headers)
        assert any(x["id"] == val_id for x in res_list.json())

        # 6. Soft delete lookup value
        res_del = await client.delete(f"/api/v1/masters/lookup/{dept_code}/values/{val_id}", headers=headers)
        assert res_del.status_code == 200
        assert res_del.json()["success"] is True

        # 7. Verify soft deleted item is filtered out from active list
        res_list_after = await client.get(f"/api/v1/masters/lookup/{dept_code}/values", headers=headers)
        assert not any(x["id"] == val_id for x in res_list_after.json())


async def test_lookup_delete_requires_no_live_vendor_style_article_links(db_session):
    """Linked vendor/style values are protected; unlinked values remain deletable."""
    company, branch, user, headers = await _setup_admin_and_auth_headers(db_session)
    suffix = uuid.uuid4().hex[:6].upper()
    vendor_type = await db_session.scalar(select(MasterType).where(MasterType.code == "vendor_code"))
    style_type = await db_session.scalar(select(MasterType).where(MasterType.code == "style_article"))
    assert vendor_type is not None
    assert style_type is not None

    vendor = MasterValue(
        master_type_id=vendor_type.id,
        company_id=company.id,
        code=f"VENDOR-{suffix}",
        name="Linked Vendor",
        data={},
        is_deleted=False,
    )
    style = MasterValue(
        master_type_id=style_type.id,
        company_id=company.id,
        code=f"STYLE-{suffix}",
        name="Linked Style",
        vendor_code=f"VENDOR-{suffix}",
        data={},
        is_deleted=False,
    )
    unlinked = MasterValue(
        master_type_id=vendor_type.id,
        company_id=company.id,
        code=f"UNLINKED-{suffix}",
        name="Unlinked Vendor",
        data={},
        is_deleted=False,
    )
    db_session.add_all([vendor, style, unlinked])
    await db_session.flush()
    template = VariantTemplate(
        id=f"vt-{suffix}",
        company_id=company.id,
        branch_id=branch.id,
        style_code=style.code,
        vendor_code=vendor.code,
        master_value_id=style.id,
        name="Linked Style Template",
        attribute_group_id=f"ag-{suffix}",
    )
    db_session.add(template)
    await db_session.commit()

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        style_delete = await client.delete(
            f"/api/v1/masters/lookup/{style_type.code}/values/{style.id}",
            headers=headers,
        )
        vendor_delete = await client.delete(
            f"/api/v1/masters/lookup/{vendor_type.code}/values/{vendor.id}",
            headers=headers,
        )
        unlinked_delete = await client.delete(
            f"/api/v1/masters/lookup/{vendor_type.code}/values/{unlinked.id}",
            headers=headers,
        )

    assert style_delete.status_code == 409
    assert vendor_delete.status_code == 409
    assert unlinked_delete.status_code == 200
    await db_session.refresh(style)
    await db_session.refresh(vendor)
    assert style.is_deleted is False
    assert vendor.is_deleted is False

    async def test_manager_cannot_cross_company_organizational_scope(db_session):
        suffix = uuid.uuid4().hex[:6]
        company_a = Company(id=f"comp-a-{suffix}", name=f"Company A {suffix}", is_active=True)
        branch_a = Branch(id=f"branch-a-{suffix}", company_id=company_a.id, name="Branch A", code=f"A-{suffix}", is_active=True)
        company_b = Company(id=f"comp-b-{suffix}", name=f"Company B {suffix}", is_active=True)
        branch_b = Branch(id=f"branch-b-{suffix}", company_id=company_b.id, name="Branch B", code=f"B-{suffix}", is_active=True)
        manager = User(
            id=f"manager-{suffix}", username=f"manager_{suffix}", email=f"manager_{suffix}@smriti.test",
            hashed_password=hash_password("Manager@1234"), role=UserRole.MANAGER,
            is_active=True, is_deleted=False, company_id=company_a.id, branch_id=branch_a.id,
        )
        db_session.add_all([company_a, branch_a, company_b, branch_b, manager])
        await db_session.commit()
        token = create_access_token(data={
            "sub": manager.id, "username": manager.username, "role": manager.role.value,
            "company_id": company_a.id, "branch_id": branch_a.id, "jti": str(uuid.uuid4()), "type": "access",
        })
        headers = {"Authorization": f"Bearer {token}"}

        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            listed = await client.get("/api/v1/masters/branches", headers=headers)
            foreign_update = await client.put(
                f"/api/v1/masters/branches/{branch_b.id}", headers=headers,
                json={"name": "Should Not Update"},
            )

        assert listed.status_code == 200
        assert {row["id"] for row in listed.json()} == {branch_a.id}
        assert foreign_update.status_code == 404


    async def test_manager_cannot_mutate_global_lookup_value(db_session):
        company, branch, _, _ = await _setup_admin_and_auth_headers(db_session)
        manager = User(
            id=f"manager-global-{uuid.uuid4().hex[:6]}", username=f"manager_global_{uuid.uuid4().hex[:6]}",
            email=f"manager_global_{uuid.uuid4().hex[:6]}@smriti.test", hashed_password=hash_password("Manager@1234"),
            role=UserRole.MANAGER, is_active=True, is_deleted=False, company_id=company.id, branch_id=branch.id,
        )
        master_type = MasterType(
            code=f"global_type_{uuid.uuid4().hex[:6]}", label="Global Type",
            field_schema={"type": "object"}, version=1,
        )
        db_session.add_all([manager, master_type])
        await db_session.commit()
        global_value = MasterValue(
            master_type_id=master_type.id, company_id=None, branch_id=None,
            code="GLOBAL", name="Global Value", data={}, active=True, is_deleted=False,
        )
        db_session.add(global_value)
        await db_session.commit()
        token = create_access_token(data={
            "sub": manager.id, "username": manager.username, "role": manager.role.value,
            "company_id": company.id, "branch_id": branch.id, "jti": str(uuid.uuid4()), "type": "access",
        })
        headers = {"Authorization": f"Bearer {token}"}

        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            update = await client.put(
                f"/api/v1/masters/lookup/{master_type.code}/values/{global_value.id}",
                headers=headers, json={"name": "Must Stay Global"},
            )
            delete = await client.delete(
                f"/api/v1/masters/lookup/{master_type.code}/values/{global_value.id}", headers=headers,
            )

        assert update.status_code == 404
        assert delete.status_code == 404
