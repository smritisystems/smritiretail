"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 1.0.0
Created      : 2026-12-25
Modified     : 2026-12-25
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Security Verification Suite — T3 /barcode/qz/sign Auth & RBAC
"""

import base64
import uuid
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest
from cryptography import x509
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import padding
from httpx import ASGITransport, AsyncClient

from app.api.deps import get_current_user, get_db
from app.main import app
from app.models.auth import UserRole


def _mock_user(role: UserRole) -> SimpleNamespace:
    return SimpleNamespace(
        id=f"usr-qz-{role.value.lower()}",
        username=f"qz_{role.value.lower()}",
        role=role,
        role_id=None,
        company_id="COMP-001",
        branch_id="MAIN",
        is_active=True,
        is_deleted=False,
    )


def _mock_control_db() -> AsyncMock:
    res = MagicMock()
    res.scalars.return_value.first.return_value = None
    db = AsyncMock()
    db.execute.return_value = res
    return db


@pytest.fixture(autouse=True)
def _clear_overrides():
    app.dependency_overrides.clear()
    yield
    app.dependency_overrides.clear()


@pytest.mark.asyncio
async def test_qz_sign_requires_authentication():
    """Unauthenticated GET and POST calls to /api/v1/barcode/qz/sign must return 401."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        res_get = await client.get("/api/v1/barcode/qz/sign?request=unsigned-challenge")
        assert res_get.status_code == 401, res_get.text

        res_post = await client.post("/api/v1/barcode/qz/sign", json={"request": "unsigned-challenge"})
        assert res_post.status_code == 401, res_post.text


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "disallowed_role",
    [
        UserRole.VIEWER,
        UserRole.REPORT_USER,
        UserRole.AUDITOR,
        UserRole.HR_EXECUTIVE,
        UserRole.ACCOUNTANT,
    ],
)
async def test_qz_sign_rejects_disallowed_roles(disallowed_role: UserRole):
    """Non-printing roles must receive 403 Forbidden on GET and POST /api/v1/barcode/qz/sign."""
    mock_db = _mock_control_db()
    user = _mock_user(disallowed_role)
    app.dependency_overrides[get_db] = lambda: mock_db
    app.dependency_overrides[get_current_user] = lambda: user

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        res_get = await client.get("/api/v1/barcode/qz/sign?request=forbidden-challenge")
        assert res_get.status_code == 403, f"Expected 403 for {disallowed_role.value} GET, got {res_get.status_code}"

        res_post = await client.post("/api/v1/barcode/qz/sign", json={"request": "forbidden-challenge"})
        assert res_post.status_code == 403, f"Expected 403 for {disallowed_role.value} POST, got {res_post.status_code}"


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "allowed_role",
    [
        UserRole.CASHIER,
        UserRole.SALES_EXECUTIVE,
        UserRole.INVENTORY_MANAGER,
        UserRole.PURCHASE_EXECUTIVE,
        UserRole.MANAGER,
        UserRole.STORE_MANAGER,
        UserRole.BRANCH_ADMIN,
        UserRole.ADMIN,
        UserRole.SYSADMIN,
    ],
)
async def test_qz_sign_allows_printing_roles_and_produces_verifiable_sha512_signature(allowed_role: UserRole):
    """Allowed operational/printing roles can fetch cert and sign QZ challenges with valid RSA-SHA512 signature."""
    mock_db = _mock_control_db()
    user = _mock_user(allowed_role)
    app.dependency_overrides[get_db] = lambda: mock_db
    app.dependency_overrides[get_current_user] = lambda: user

    challenge = f"qz-tray-challenge-{allowed_role.value}-{uuid.uuid4().hex}"
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        res_cert = await client.get("/api/v1/barcode/qz/certificate")
        assert res_cert.status_code == 200
        cert = x509.load_pem_x509_certificate(res_cert.text.encode("utf-8"))

        res_post = await client.post("/api/v1/barcode/qz/sign", json={"request": challenge})
        assert res_post.status_code == 200, res_post.text
        sig_bytes = base64.b64decode(res_post.text.strip())
        cert.public_key().verify(sig_bytes, challenge.encode("utf-8"), padding.PKCS1v15(), hashes.SHA512())

        res_get = await client.get(f"/api/v1/barcode/qz/sign?request={challenge}")
        assert res_get.status_code == 200, res_get.text
        sig_get_bytes = base64.b64decode(res_get.text.strip())
        cert.public_key().verify(sig_get_bytes, challenge.encode("utf-8"), padding.PKCS1v15(), hashes.SHA512())
