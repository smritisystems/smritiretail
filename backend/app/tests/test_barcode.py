"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 3.16.0
Created      : 2026-07-13
Modified     : 2026-07-13
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Internal
"""

import uuid
import pytest
from httpx import ASGITransport, AsyncClient

from app.api.deps import TenantContext, get_db, get_company_db, get_tenant_context, get_current_user
from app.db.session import get_db as session_get_db
from app.core.security import create_access_token, hash_password
from app.main import app
from app.models.auth import User, UserRole
from app.models.barcode import BarcodeLayout, PrintHistory
from app.models.tenant import Branch, Company
from app.tests.conftest import clear_db


@pytest.fixture(autouse=True)
async def override_db_and_tenant(db_session, monkeypatch):
    """
    Wire the test DB session into the app and clean all tables.
    """
    from app.services.po_policy_config_service import POPolicyConfigService

    orig_get_policy = POPolicyConfigService.get_policy

    async def _legacy_open_print_policy(self, include_canonical: bool = False):
        cfg = await orig_get_policy(self, include_canonical=include_canonical)
        cfg.enforce_grn_only_label_printing = False
        cfg.allow_non_gs1_print_default = True
        return cfg

    monkeypatch.setattr(POPolicyConfigService, "get_policy", _legacy_open_print_policy)
    await clear_db(db_session)

    async def _get_db():
        yield db_session
    app.dependency_overrides[get_db] = _get_db
    app.dependency_overrides[session_get_db] = _get_db
    app.dependency_overrides[get_company_db] = _get_db
    try:
        yield
    finally:
        try:
            await clear_db(db_session)
        except Exception:
            pass
        app.dependency_overrides.pop(get_db, None)
        app.dependency_overrides.pop(session_get_db, None)
        app.dependency_overrides.pop(get_company_db, None)
        app.dependency_overrides.pop(get_tenant_context, None)



async def _make_tenant(db_session, suffix):
    s = f"{suffix}_{uuid.uuid4().hex[:6]}"
    comp = Company(id=f"comp-bar-{s}", name=f"Bar Co {s}",
                   gst_number="27ABCDE1234F1Z5", is_active=True)
    br   = Branch(id=f"br-bar-{s}", company_id=comp.id,
                   name=f"Bar Br {s}", code=f"BRBAR-{s}", is_active=True)
    db_session.add_all([comp, br])
    await db_session.commit()
    return comp, br


async def _make_user(db_session, suffix, comp_id, br_id, role=UserRole.MANAGER):
    s = f"{suffix}_{uuid.uuid4().hex[:6]}"
    user = User(
        id=f"usr-bar-{s}", username=f"usr_bar_{s}",
        hashed_password=hash_password("Test@1234"),
        role=role, is_active=True, is_deleted=False,
        company_id=comp_id, branch_id=br_id,
    )
    db_session.add(user)
    await db_session.commit()
    return user


def _bearer(user: User, comp_id: str, br_id: str) -> dict:
    token = create_access_token({
        "sub": user.id, "username": user.username,
        "role": user.role.value, "company_id": comp_id, "branch_id": br_id,
        "jti": str(uuid.uuid4()), "type": "access",
    })
    return {"Authorization": f"Bearer {token}"}


def _set_tenant(db_session, comp_id, br_id, user=None):
    async def _gt():
        return TenantContext(company_id=comp_id, branch_id=br_id)
    app.dependency_overrides[get_tenant_context] = _gt
    if user:
        async def _gu():
            return user
        app.dependency_overrides[get_current_user] = _gu


@pytest.mark.asyncio
async def test_get_and_save_printer_settings(db_session):
    comp, br = await _make_tenant(db_session, "s1")
    manager = await _make_user(db_session, "mgr", comp.id, br.id, role=UserRole.MANAGER)
    headers = _bearer(manager, comp.id, br.id)
    _set_tenant(db_session, comp.id, br.id, manager)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        # Default settings
        res = await client.get("/api/v1/barcode/printer-settings", headers=headers)
        print("\nDEBUG GET SETTINGS RESPONSE STATUS:", res.status_code)
        print("DEBUG GET SETTINGS RESPONSE BODY:", res.text)
        assert res.status_code == 200
        assert res.json()["ip"] == "192.168.1.200"

        # Update settings
        payload = {"ip": "10.0.0.50", "port": 9200}
        res = await client.post("/api/v1/barcode/printer-settings", json=payload, headers=headers)
        assert res.status_code == 200
        assert res.json()["ip"] == "10.0.0.50"

        # Fetch again to verify persistence
        res = await client.get("/api/v1/barcode/printer-settings", headers=headers)
        assert res.status_code == 200
        assert res.json()["ip"] == "10.0.0.50"
        assert res.json()["port"] == 9200


@pytest.mark.asyncio
async def test_print_labels_recording_history(db_session):
    comp, br = await _make_tenant(db_session, "s2")
    manager = await _make_user(db_session, "mgr", comp.id, br.id, role=UserRole.MANAGER)
    headers = _bearer(manager, comp.id, br.id)
    _set_tenant(db_session, comp.id, br.id, manager)

    # Seed layout
    lay_id = f"lay-test-print-{uuid.uuid4().hex[:6]}"
    layout = BarcodeLayout(
        id=lay_id,
        name="Test Print Layout",
        width_mm=50,
        height_mm=25,
        columns=1,
        is_default=True,
        elements_json="[]",
        company_id=comp.id,
        created_by="SYSADMIN",
        updated_by="SYSADMIN"
    )
    db_session.add(layout)
    await db_session.commit()

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        # Trigger print labels
        payload = {
            "layoutId": lay_id,
            "items": [
                {
                    "code": "SKU-001",
                    "name": "Cool Sneaker",
                    "barcode": "12345678",
                    "price": "99.0",
                    "mrp": "120.0",
                    "size": "10",
                    "color": "Blue",
                    "qty": 3
                }
            ]
        }
        res = await client.post("/api/v1/barcode/print", json=payload, headers=headers)
        assert res.status_code == 400
        assert "failed to dispatch to printer" in res.json()["detail"]

        # Verify that print log was still captured as "Failed"
        res_history = await client.get("/api/v1/barcode/print-history", headers=headers)
        assert res_history.status_code == 200
        logs = res_history.json()
        assert len(logs) == 1
        assert logs[0]["itemCode"] == "SKU-001"
        assert logs[0]["status"] == "Failed"
        assert logs[0]["quantity"] == 3
        assert "refused" in logs[0]["errorMessage"].lower() or "timeout" in logs[0]["errorMessage"].lower() or "timed out" in logs[0]["errorMessage"].lower() or "unreachable" in logs[0]["errorMessage"].lower() or "connection" in logs[0]["errorMessage"].lower()


@pytest.mark.asyncio
async def test_print_labels_dynamic_placeholder_replacement(db_session):
    import json
    comp, br = await _make_tenant(db_session, "s3")
    manager = await _make_user(db_session, "mgr3", comp.id, br.id, role=UserRole.MANAGER)
    headers = _bearer(manager, comp.id, br.id)
    _set_tenant(db_session, comp.id, br.id, manager)

    # Seed layout with custom PRN template containing dynamic placeholders
    layout_data = {
        "elements": [],
        "prn_template": "^XA^FD{name}^FS^FD{custom_fabric}^FS^FD{custom_color}^FS^XZ"
    }
    lay_id = f"lay-test-dynamic-{uuid.uuid4().hex[:6]}"
    layout = BarcodeLayout(
        id=lay_id,
        name="Dynamic Print Layout",
        width_mm=50,
        height_mm=25,
        columns=1,
        is_default=False,
        elements_json=json.dumps(layout_data),
        company_id=comp.id,
        created_by="SYSADMIN",
        updated_by="SYSADMIN"
    )
    db_session.add(layout)
    await db_session.commit()

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        payload = {
            "layoutId": lay_id,
            "items": [
                {
                    "code": "SKU-002",
                    "name": "Linen Shirt",
                    "barcode": "87654321",
                    "price": "150.0",
                    "mrp": "200.0",
                    "qty": 1,
                    "custom_fabric": "100% Linen",
                    "custom_color": "Olive Green"
                }
            ]
        }
        res = await client.post("/api/v1/barcode/print", json=payload, headers=headers)
        assert res.status_code == 400
        assert "failed to dispatch to printer" in res.json()["detail"]

        # Verify that print log was captured
        res_history = await client.get("/api/v1/barcode/print-history", headers=headers)
        assert res_history.status_code == 200
        logs = res_history.json()
        assert len(logs) == 1
        log_codes = [l["itemCode"] for l in logs]
        assert "SKU-002" in log_codes

        # Verify diagnostics endpoint
        res_diag = await client.get("/api/v1/barcode/diagnostics", headers=headers)
        assert res_diag.status_code == 200
        diag_data = res_diag.json()
        assert diag_data["software_engines"]["zebra_zpl_engine"] == "VERIFIED"
        assert diag_data["software_engines"]["tsc_tspl_engine"] == "VERIFIED"
        assert diag_data["software_engines"]["escpos_receipt_engine"] == "VERIFIED"
        assert "physical_device_status" in diag_data["hardware_communication"]


@pytest.mark.asyncio
async def test_print_labels_qz_tray_mode(db_session):
    """Verify qz_tray mode returns payload, job_id, does not open socket, and sets status Pending."""
    comp, br = await _make_tenant(db_session, "qz1")
    manager = await _make_user(db_session, "mgr_qz", comp.id, br.id, role=UserRole.MANAGER)
    headers = _bearer(manager, comp.id, br.id)
    _set_tenant(db_session, comp.id, br.id, manager)

    lay_id = f"lay-qz-test-{uuid.uuid4().hex[:6]}"
    layout = BarcodeLayout(
        id=lay_id,
        name="QZ Test Layout",
        width_mm=50,
        height_mm=25,
        columns=1,
        is_default=True,
        elements_json="[]",
        company_id=comp.id,
        created_by="SYSADMIN",
        updated_by="SYSADMIN"
    )
    db_session.add(layout)
    await db_session.commit()

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        payload = {
            "layoutId": lay_id,
            "dispatch_mode": "qz_tray",
            "items": [
                {
                    "code": "SKU-QZ-01",
                    "name": "QZ T-Shirt",
                    "barcode": "8901112223334",
                    "price": "499.0",
                    "mrp": "599.0",
                    "qty": 2
                }
            ]
        }
        res = await client.post("/api/v1/barcode/print", json=payload, headers=headers)
        assert res.status_code == 200
        data = res.json()
        assert data["success"] is True
        assert data["dispatch_mode"] == "qz_tray"
        assert "job_id" in data
        assert data["language"] == "zpl"
        assert "^XA" in data["payload"]
        assert "^XZ" in data["payload"]

        # Verify PrintHistory is logged as Pending
        res_history = await client.get("/api/v1/barcode/print-history", headers=headers)
        assert res_history.status_code == 200
        logs = res_history.json()
        assert len(logs) >= 1
        qz_log = next(l for l in logs if l["id"] == data["job_id"])
        assert qz_log["status"] == "Pending"
        assert qz_log["itemCode"] == "SKU-QZ-01"


@pytest.mark.asyncio
async def test_print_labels_prn_mode(db_session):
    """Verify prn mode returns prn_content without opening socket."""
    comp, br = await _make_tenant(db_session, "prn1")
    manager = await _make_user(db_session, "mgr_prn", comp.id, br.id, role=UserRole.MANAGER)
    headers = _bearer(manager, comp.id, br.id)
    _set_tenant(db_session, comp.id, br.id, manager)

    lay_id = f"lay-prn-test-{uuid.uuid4().hex[:6]}"
    layout = BarcodeLayout(
        id=lay_id,
        name="PRN Test Layout",
        width_mm=50,
        height_mm=25,
        columns=1,
        is_default=True,
        elements_json="[]",
        company_id=comp.id,
        created_by="SYSADMIN",
        updated_by="SYSADMIN"
    )
    db_session.add(layout)
    await db_session.commit()

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        payload = {
            "layoutId": lay_id,
            "saveAsPrn": True,
            "items": [
                {
                    "code": "SKU-PRN-01",
                    "name": "PRN Denim",
                    "barcode": "8904445556667",
                    "price": "999.0",
                    "mrp": "1299.0",
                    "qty": 1
                }
            ]
        }
        res = await client.post("/api/v1/barcode/print", json=payload, headers=headers)
        assert res.status_code == 200
        data = res.json()
        assert data["success"] is True
        assert data["dispatch_mode"] == "prn"
        assert "^XA" in data["prn_content"]


@pytest.mark.asyncio
async def test_print_job_ack_endpoint_success_and_failure(db_session):
    """Verify POST /api/v1/barcode/print-jobs/{job_id}/ack updates PrintHistory status idempotently."""
    comp, br = await _make_tenant(db_session, "ack1")
    manager = await _make_user(db_session, "mgr_ack", comp.id, br.id, role=UserRole.MANAGER)
    headers = _bearer(manager, comp.id, br.id)
    _set_tenant(db_session, comp.id, br.id, manager)

    # Seed a Pending PrintHistory entry
    job_id = f"prn-test-ack-{uuid.uuid4().hex[:6]}"
    history = PrintHistory(
        id=job_id,
        user=manager.username,
        item_code="SKU-ACK-01",
        item_name="Ack Item",
        barcode="8909998887776",
        quantity=1,
        status="Pending",
        error_message="Awaiting QZ Tray client execution",
        company_id=comp.id,
        branch_id=br.id,
        created_by=manager.username,
        updated_by=manager.username
    )
    db_session.add(history)
    await db_session.commit()

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        # 1. Successful ACK
        ack_payload = {
            "success": True,
            "printer_name": "Zebra ZD420 (Local USB)"
        }
        res = await client.post(f"/api/v1/barcode/print-jobs/{job_id}/ack", json=ack_payload, headers=headers)
        assert res.status_code == 200
        data = res.json()
        assert data["success"] is True
        assert data["status"] == "Success"

        # Verify DB updated
        res_history = await client.get("/api/v1/barcode/print-history", headers=headers)
        logs = res_history.json()
        log = next(l for l in logs if l["id"] == job_id)
        assert log["status"] == "Success"
        assert "Zebra ZD420" in log["errorMessage"]

        # 2. Idempotent double-ACK / update to failure
        fail_ack = {
            "success": False,
            "error_message": "Paper out during batch print"
        }
        res_fail = await client.post(f"/api/v1/barcode/print-jobs/{job_id}/ack", json=fail_ack, headers=headers)
        assert res_fail.status_code == 200
        assert res_fail.json()["status"] == "Failed"


async def test_qz_certificate_and_signing_endpoints(db_session):
    """Verify GET /qz/certificate stays available and GET/POST /qz/sign enforce auth & roles."""
    comp, br = await _make_tenant(db_session, "qzauth")
    cashier = await _make_user(db_session, "qzcash", comp.id, br.id, role=UserRole.CASHIER)
    viewer = await _make_user(db_session, "qzview", comp.id, br.id, role=UserRole.VIEWER)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        # 1. Fetch public certificate
        res_cert = await client.get("/api/v1/barcode/qz/certificate")
        assert res_cert.status_code == 200
        assert "-----BEGIN CERTIFICATE-----" in res_cert.text
        assert "-----END CERTIFICATE-----" in res_cert.text

        # 2. Unauthenticated /qz/sign is rejected with 401
        res_unauth_get = await client.get("/api/v1/barcode/qz/sign?request=test-to-sign-unauth")
        assert res_unauth_get.status_code == 401
        res_unauth_post = await client.post("/api/v1/barcode/qz/sign", json={"request": "test-to-sign-unauth"})
        assert res_unauth_post.status_code == 401

        # 3. Disallowed role (VIEWER) is rejected with 403
        viewer_headers = _bearer(viewer, comp.id, br.id)
        res_view_post = await client.post(
            "/api/v1/barcode/qz/sign",
            json={"request": "test-to-sign-viewer"},
            headers=viewer_headers,
        )
        assert res_view_post.status_code == 403

        # 4. Allowed operational role (CASHIER) succeeds for both GET and POST
        cashier_headers = _bearer(cashier, comp.id, br.id)
        res_sign_get = await client.get("/api/v1/barcode/qz/sign?request=test-to-sign-12345", headers=cashier_headers)
        assert res_sign_get.status_code == 200
        assert len(res_sign_get.text.strip()) > 30

        res_sign_post = await client.post(
            "/api/v1/barcode/qz/sign",
            json={"request": "test-to-sign-67890"},
            headers=cashier_headers,
        )
        assert res_sign_post.status_code == 200
        assert len(res_sign_post.text.strip()) > 30



