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
Classification: Security Regression Suite — Communicator Delivery Webhook (T5)
"""

import hashlib
import hmac
import json
import uuid

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select

from app.core.security import create_access_token
from app.db.session import (
    async_session,
    get_company_sessionmaker,
    invalidate_company_database_cache,
)
from app.main import app
from app.models.communicator import CommunicatorLog
from app.models.company_registry import CompanyDatabaseRegistry
from app.models.integration_hub import IntegrationCredentialReference, IntegrationRegistry
from app.models.tenant import Branch, Company


def _sign_sha256_hex(secret: str, body: bytes) -> str:
    return "sha256=" + hmac.new(secret.encode("utf-8"), body, hashlib.sha256).hexdigest()


async def _ensure_company_registry(company_id: str, db_name: str, branch_id: str) -> None:
    async with async_session() as ctrl:
        comp = await ctrl.get(Company, company_id)
        if not comp:
            ctrl.add(
                Company(
                    id=company_id,
                    name=f"Test Retail Co {company_id}",
                    is_active=True,
                    is_deleted=False,
                )
            )
            await ctrl.flush()
        br = await ctrl.get(Branch, branch_id)
        if not br:
            existing_default = (
                await ctrl.execute(
                    select(Branch).where(
                        Branch.company_id == company_id,
                        Branch.is_default.is_(True),
                    )
                )
            ).scalars().first()
            ctrl.add(
                Branch(
                    id=branch_id,
                    company_id=company_id,
                    name=f"Branch {branch_id}",
                    code=branch_id,
                    is_active=True,
                    is_deleted=False,
                    is_default=existing_default is None,
                )
            )
        reg = (
            await ctrl.execute(
                select(CompanyDatabaseRegistry).where(CompanyDatabaseRegistry.company_id == company_id)
            )
        ).scalars().first()
        if not reg:
            ctrl.add(
                CompanyDatabaseRegistry(
                    company_id=company_id,
                    database_id=db_name,
                    database_name=db_name,
                    status="READY",
                )
            )
        else:
            reg.database_name = db_name
            reg.status = "READY"
        await ctrl.commit()
    invalidate_company_database_cache(company_id)

    sf = get_company_sessionmaker(db_name)
    async with sf() as tenant_db:
        t_comp = await tenant_db.get(Company, company_id)
        if not t_comp:
            tenant_db.add(
                Company(
                    id=company_id,
                    name=f"Test Retail Co {company_id}",
                    is_active=True,
                    is_deleted=False,
                )
            )
            await tenant_db.flush()
        t_br = await tenant_db.get(Branch, branch_id)
        if not t_br:
            t_existing_default = (
                await tenant_db.execute(
                    select(Branch).where(
                        Branch.company_id == company_id,
                        Branch.is_default.is_(True),
                    )
                )
            ).scalars().first()
            tenant_db.add(
                Branch(
                    id=branch_id,
                    company_id=company_id,
                    name=f"Branch {branch_id}",
                    code=branch_id,
                    is_active=True,
                    is_deleted=False,
                    is_default=t_existing_default is None,
                )
            )
        await tenant_db.commit()


def _user_headers(company_id: str, branch_id: str, role: str = "STORE_MANAGER") -> dict:
    token = create_access_token(
        data={
            "sub": "usr-super",
            "username": "usr_super",
            "role": role,
            "company_id": company_id,
            "branch_id": branch_id,
            "is_active": True,
        }
    )
    return {
        "Authorization": f"Bearer {token}",
        "X-Company-ID": company_id,
        "X-Branch-ID": branch_id,
    }


@pytest.mark.asyncio
async def test_webhook_rejects_unsigned_and_invalid_signature_even_with_jwt(monkeypatch):
    """
    Unsigned or wrongly signed delivery webhook callbacks must always fail closed with 401,
    even if a logged-in user JWT or COMP-001 log exists.
    """
    await _ensure_company_registry("COMP-001", "smriti_test_001", "BR-MAIN-001")
    signing_key = f"unit-key-{uuid.uuid4().hex[:8]}"
    monkeypatch.setenv(
        "COMMUNICATOR_WEBHOOK_CONFIG",
        json.dumps(
            {
                "meta_whatsapp_cloud": {
                    "company_id": "COMP-001",
                    "secret": signing_key,
                }
            }
        ),
    )

    gw_id = f"wamid.unauth_{uuid.uuid4().hex[:10]}"
    session_factory = get_company_sessionmaker("smriti_test_001")
    async with session_factory() as db:
        db.add(
            CommunicatorLog(
                id=f"log-{uuid.uuid4().hex[:10]}",
                company_id="COMP-001",
                branch_id="BR-MAIN-001",
                channel="WHATSAPP",
                recipient="+919800001111",
                rendered_body="Test dispatch",
                status="SENT",
                gateway_response=json.dumps({"gateway_message_id": gw_id}),
            )
        )
        await db.commit()

    payload = json.dumps(
        {
            "provider": "META_WHATSAPP_CLOUD",
            "gateway_message_id": gw_id,
            "status": "DELIVERED",
            "recipient": "+919800001111",
        }
    ).encode("utf-8")

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # 1. Missing provider signature (even with user JWT) -> 401
        r_missing = await client.post(
            "/api/v1/communicator/webhook/meta_whatsapp",
            content=payload,
            headers={**_user_headers("COMP-001", "BR-MAIN-001"), "Content-Type": "application/json"},
        )
        assert r_missing.status_code == 401

        # 2. Tampered signature (even with user JWT) -> 401
        r_bad = await client.post(
            "/api/v1/communicator/webhook/meta_whatsapp",
            content=payload,
            headers={
                **_user_headers("COMP-001", "BR-MAIN-001"),
                "Content-Type": "application/json",
                "X-Hub-Signature-256": _sign_sha256_hex("wrong-secret", payload),
            },
        )
        assert r_bad.status_code == 401

    async with session_factory() as db:
        row = (
            await db.execute(select(CommunicatorLog).where(CommunicatorLog.gateway_response.ilike(f"%{gw_id}%")))
        ).scalars().one()
        assert row.status == "SENT"


@pytest.mark.asyncio
async def test_webhook_resolves_non_comp001_company_from_trusted_config_without_jwt(monkeypatch):
    """
    A signed provider callback without any user JWT must verify the provider HMAC signature,
    resolve the target company (COMP-002 -> smriti_test_002) from trusted configuration,
    and must NEVER touch COMP-001 or fall back to COMP-001.
    """
    await _ensure_company_registry("COMP-001", "smriti_test_001", "BR-MAIN-001")
    await _ensure_company_registry("COMP-002", "smriti_test_002", "BR-002")

    secret_comp002 = f"unit-comp002-{uuid.uuid4().hex[:8]}"
    monkeypatch.setenv(
        "COMMUNICATOR_WEBHOOK_CONFIG",
        json.dumps(
            {
                "meta_whatsapp_cloud": {
                    "company_id": "COMP-002",
                    "secret": secret_comp002,
                }
            }
        ),
    )

    gw_id = f"wamid.comp2_{uuid.uuid4().hex[:10]}"
    log_comp1_id = f"log1-{uuid.uuid4().hex[:10]}"
    log_comp2_id = f"log2-{uuid.uuid4().hex[:10]}"

    sf1 = get_company_sessionmaker("smriti_test_001")
    async with sf1() as db1:
        db1.add(
            CommunicatorLog(
                id=log_comp1_id,
                company_id="COMP-001",
                branch_id="BR-MAIN-001",
                channel="WHATSAPP",
                recipient="+919800002222",
                rendered_body="COMP-001 isolation decoy",
                status="SENT",
                gateway_response=json.dumps({"gateway_message_id": gw_id}),
            )
        )
        await db1.commit()

    sf2 = get_company_sessionmaker("smriti_test_002")
    async with sf2() as db2:
        db2.add(
            CommunicatorLog(
                id=log_comp2_id,
                company_id="COMP-002",
                branch_id="BR-002",
                channel="WHATSAPP",
                recipient="+919800002222",
                rendered_body="COMP-002 dispatch",
                status="SENT",
                gateway_response=json.dumps({"gateway_message_id": gw_id}),
            )
        )
        await db2.commit()

    payload = json.dumps(
        {
            "provider": "META_WHATSAPP_CLOUD",
            "gateway_message_id": gw_id,
            "status": "DELIVERED",
            "recipient": "+919800002222",
        }
    ).encode("utf-8")

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # Spoofed unconfigured company header must fail closed
        r_spoof = await client.post(
            "/api/v1/communicator/webhook/meta_whatsapp",
            content=payload,
            headers={
                "Content-Type": "application/json",
                "X-Company-ID": "COMP-001",
                "X-Hub-Signature-256": _sign_sha256_hex(secret_comp002, payload),
            },
        )
        assert r_spoof.status_code in (401, 403)

        # Real signed provider request (no user JWT, no COMP-001 fallback) resolves COMP-002
        r_ok = await client.post(
            "/api/v1/communicator/webhook/meta_whatsapp",
            content=payload,
            headers={
                "Content-Type": "application/json",
                "X-Hub-Signature-256": _sign_sha256_hex(secret_comp002, payload),
            },
        )
        assert r_ok.status_code == 200, r_ok.text
        body = r_ok.json()
        assert body["acknowledged"] is True
        assert body["log_id"] == log_comp2_id
        assert body["updated_status"] == "DELIVERED"

    # Verify COMP-001 decoy remained untouched while COMP-002 updated
    async with sf1() as db1:
        row1 = await db1.get(CommunicatorLog, log_comp1_id)
        assert row1 is not None and row1.status == "SENT"
    async with sf2() as db2:
        row2 = await db2.get(CommunicatorLog, log_comp2_id)
        assert row2 is not None and row2.status == "DELIVERED"


@pytest.mark.asyncio
async def test_webhook_resolves_company_from_control_plane_integration_registry(monkeypatch):
    """
    When COMMUNICATOR_WEBHOOK_CONFIG is absent, webhook resolves (company_id, secret_env)
    from smritisys IntegrationRegistry + IntegrationCredentialReference and verifies HMAC.
    """
    await _ensure_company_registry("COMP-002", "smriti_test_002", "BR-002")
    monkeypatch.delenv("COMMUNICATOR_WEBHOOK_CONFIG", raising=False)
    secret_env_name = "TEST_GUPSHUP_COMP002_WEBHOOK_SECRET"
    secret_val = f"unit-gupshup-{uuid.uuid4().hex[:8]}"
    monkeypatch.setenv(secret_env_name, secret_val)

    int_code = f"COMM_WH_GUPSHUP_{uuid.uuid4().hex[:6].upper()}"
    async with async_session() as ctrl:
        ctrl.add(
            IntegrationRegistry(
                id=f"int-{uuid.uuid4().hex[:8]}",
                uuid=str(uuid.uuid4()),
                code=int_code,
                version=1,
                name="Gupshup SMS Webhook COMP-002",
                connector_code="GUPSHUP_SMS",
                provider_code="GUPSHUP_SMS",
                integration_category="COMMUNICATION",
                direction="INBOUND",
                trigger_mode="WEBHOOK",
                config_defaults={"company_id": "COMP-002", "webhook_provider": "gupshup_sms"},
                uses_outbox=False,
                status="ACTIVE",
                is_active=True,
                is_deleted=False,
            )
        )
        ctrl.add(
            IntegrationCredentialReference(
                id=f"cred-{uuid.uuid4().hex[:8]}",
                integration_code=int_code,
                credential_key="webhook_secret",
                credential_type="API_KEY",
                env_var_name=secret_env_name,
                is_required=True,
                is_active=True,
            )
        )
        await ctrl.commit()

    gw_id = f"sms_reg_{uuid.uuid4().hex[:10]}"
    log_id = f"logreg-{uuid.uuid4().hex[:10]}"
    sf2 = get_company_sessionmaker("smriti_test_002")
    async with sf2() as db2:
        db2.add(
            CommunicatorLog(
                id=log_id,
                company_id="COMP-002",
                branch_id="BR-002",
                channel="SMS",
                recipient="+919800003333",
                rendered_body="Registry webhook test",
                status="SENT",
                gateway_response=json.dumps({"message_id": gw_id}),
            )
        )
        await db2.commit()

    payload = json.dumps(
        {
            "provider": "GUPSHUP_SMS",
            "gateway_message_id": gw_id,
            "status": "DELIVERED",
            "recipient": "+919800003333",
        }
    ).encode("utf-8")

    try:
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            r = await client.post(
                "/api/v1/communicator/webhook/gupshup_sms",
                content=payload,
                headers={
                    "Content-Type": "application/json",
                    "X-Communicator-Signature": hmac.new(
                        secret_val.encode("utf-8"), payload, hashlib.sha256
                    ).hexdigest(),
                },
            )
            assert r.status_code == 200, r.text
            assert r.json()["log_id"] == log_id
            assert r.json()["updated_status"] == "DELIVERED"
    finally:
        async with async_session() as ctrl:
            cred = (
                await ctrl.execute(
                    select(IntegrationCredentialReference).where(
                        IntegrationCredentialReference.integration_code == int_code
                    )
                )
            ).scalars().first()
            if cred:
                await ctrl.delete(cred)
            reg_row = (
                await ctrl.execute(select(IntegrationRegistry).where(IntegrationRegistry.code == int_code))
            ).scalars().first()
            if reg_row:
                await ctrl.delete(reg_row)
            await ctrl.commit()


@pytest.mark.asyncio
async def test_webhook_rejects_provider_mismatch_and_unconfigured_provider(monkeypatch):
    """
    A signed callback whose payload provider contradicts the {provider} path segment or
    targets an unconfigured provider must fail closed.
    """
    await _ensure_company_registry("COMP-002", "smriti_test_002", "BR-002")
    secret = f"unit-mismatch-{uuid.uuid4().hex[:8]}"
    monkeypatch.setenv(
        "COMMUNICATOR_WEBHOOK_CONFIG",
        json.dumps({"meta_whatsapp_cloud": {"company_id": "COMP-002", "secret": secret}}),
    )

    payload = json.dumps(
        {
            "provider": "TWILIO_SMS",
            "gateway_message_id": "wamid.mismatch",
            "status": "DELIVERED",
        }
    ).encode("utf-8")

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        r_mismatch = await client.post(
            "/api/v1/communicator/webhook/meta_whatsapp",
            content=payload,
            headers={
                "Content-Type": "application/json",
                "X-Hub-Signature-256": _sign_sha256_hex(secret, payload),
            },
        )
        assert r_mismatch.status_code == 422

        r_unconf = await client.post(
            "/api/v1/communicator/webhook/aws_ses",
            content=payload,
            headers={
                "Content-Type": "application/json",
                "X-Hub-Signature-256": _sign_sha256_hex(secret, payload),
            },
        )
        assert r_unconf.status_code == 401
