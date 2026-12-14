"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 7.2.0
Created      : 2026-12-14
Modified     : 2026-12-14
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Unit & Integration Tests — Configurable Billing Window Mode
"""

import uuid
import pytest
from fastapi import HTTPException
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.billing import BillingConfigurationUpdateRequest
from app.models.tenant import Company
from app.services.billing_profile_service import (
    B2B_DEFAULTS,
    B2C_DEFAULTS,
    BillingProfileService,
)


def test_billing_window_mode_defaults_and_schema():
    assert B2C_DEFAULTS["billing_window_mode"] == "STANDALONE_POPUP"
    assert B2B_DEFAULTS["billing_window_mode"] == "STANDALONE_POPUP"

    req = BillingConfigurationUpdateRequest(
        billing_window_mode="FOCUS_IN_TAB",
        default_price_level="WHOLESALE_PRICE",
        cashier_price_override="AUTHORIZED_ONLY",
    )
    assert req.billing_window_mode == "FOCUS_IN_TAB"
    assert req.default_price_level == "WHOLESALE_PRICE"
    assert req.cashier_price_override == "AUTHORIZED_ONLY"


@pytest.mark.asyncio
async def test_billing_window_mode_policy_persistence_and_validation(db_session: AsyncSession):
    company_id = f"CMP-{uuid.uuid4().hex[:8].upper()}"
    company = Company(id=company_id, name="Standalone Billing Policy Co", is_active=True)
    db_session.add(company)
    await db_session.commit()

    # Unconfigured fallback still defaults to STANDALONE_POPUP
    unconf = await BillingProfileService.resolve_transaction_configuration(db_session, company_id)
    assert unconf["billing_window_mode"] == "STANDALONE_POPUP"

    # Initial B2C_ONLY setup defaults billing_window_mode to STANDALONE_POPUP
    setup_res = await BillingProfileService.setup_initial_profile(
        session=db_session,
        company_id=company_id,
        profile="B2C_ONLY",
        updated_by="admin",
    )
    assert setup_res["effective_configuration"]["billing_window_mode"] == "STANDALONE_POPUP"

    # Company override -> FOCUS_IN_TAB
    updated = await BillingProfileService.update_configuration_overrides(
        session=db_session,
        company_id=company_id,
        overrides={"billing_window_mode": "FOCUS_IN_TAB"},
        updated_by="admin",
    )
    assert updated["effective_configuration"]["billing_window_mode"] == "FOCUS_IN_TAB"

    # Switch back -> STANDALONE_POPUP
    reverted = await BillingProfileService.update_configuration_overrides(
        session=db_session,
        company_id=company_id,
        overrides={"billing_window_mode": "STANDALONE_POPUP"},
        updated_by="admin",
    )
    assert reverted["effective_configuration"]["billing_window_mode"] == "STANDALONE_POPUP"

    # Invalid value must fail closed with HTTP 400
    with pytest.raises(HTTPException) as exc:
        await BillingProfileService.update_configuration_overrides(
            session=db_session,
            company_id=company_id,
            overrides={"billing_window_mode": "INVALID_MODE"},
            updated_by="admin",
        )
    assert exc.value.status_code == 400
    assert "billing_window_mode" in exc.value.detail
