"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 3.40.0
Created      : 2026-10-25
Modified     : 2026-10-25
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Internal
Test Suite   : Postal Code Reference, Commercial Zone Resolution & Cross-Location Validation
"""

import sys
import os
import asyncio
import uuid
from pathlib import Path

# Add backend directory to path if run standalone
backend_dir = str(Path(__file__).resolve().parents[2])
if backend_dir not in sys.path:
    sys.path.insert(0, backend_dir)

try:
    import pytest
    asyncio_mark = pytest.mark.asyncio
except ImportError:
    def asyncio_mark(func):
        return func

from app.services.localization_svc import INDIAN_STATE_CODE_TO_ZONE, GlobalReferenceService


async def _ensure_maharashtra_state(db):
    from app.models.localization import CountryRef, StateRef
    from sqlalchemy import select

    country = (
        await db.execute(select(CountryRef).where(CountryRef.code == "IN"))
    ).scalars().first()
    if not country:
        country = CountryRef(
            id="postal-test-country-in",
            code="IN",
            iso3="IND",
            numeric_code="356",
            name="India",
            phone_code="+91",
            default_currency="INR",
        )
        db.add(country)
        await db.flush()

    state = (
        await db.execute(
            select(StateRef).where(
                StateRef.country_code == "IN",
                StateRef.state_code == "MH",
            )
        )
    ).scalars().first()
    if not state:
        db.add(
            StateRef(
                id="postal-test-state-mh",
                country_id=country.id,
                country_code="IN",
                state_code="MH",
                name="Maharashtra",
                gst_state_code="27",
                state_type="STATE",
            )
        )
        await db.flush()


def _mock_india_postal_api(monkeypatch):
    class Response:
        def __init__(self, postal_code):
            self.postal_code = postal_code

        def raise_for_status(self):
            return None

        def json(self):
            if self.postal_code != "400067":
                return [{"Status": "Error", "PostOffice": None}]
            return [{
                "Status": "Success",
                "PostOffice": [{
                    "Pincode": "400067",
                    "State": "Maharashtra",
                    "Region": "Mumbai",
                    "Division": "Mumbai North",
                    "District": "Mumbai",
                }],
            }]

    class AsyncClient:
        def __init__(self, timeout=None):
            self.timeout = timeout

        async def __aenter__(self):
            return self

        async def __aexit__(self, exc_type, exc, traceback):
            return None

        async def get(self, url):
            return Response(url.rstrip("/").rsplit("/", 1)[-1])

    monkeypatch.setattr("app.services.localization_svc.httpx.AsyncClient", AsyncClient)


@asyncio_mark
async def test_indian_state_code_to_zone_definitions():
    """Verify zone mapping coverage for standard Indian state codes."""
    assert INDIAN_STATE_CODE_TO_ZONE["MH"] == "West"
    assert INDIAN_STATE_CODE_TO_ZONE["GJ"] == "West"
    assert INDIAN_STATE_CODE_TO_ZONE["DL"] == "North"
    assert INDIAN_STATE_CODE_TO_ZONE["UP"] == "North"
    assert INDIAN_STATE_CODE_TO_ZONE["KA"] == "South"
    assert INDIAN_STATE_CODE_TO_ZONE["TN"] == "South"
    assert INDIAN_STATE_CODE_TO_ZONE["WB"] == "East"
    assert INDIAN_STATE_CODE_TO_ZONE["MP"] == "Central"
    assert INDIAN_STATE_CODE_TO_ZONE["AS"] == "North East"


@asyncio_mark
async def test_postal_code_direct_resolution_with_zone(monkeypatch, db_session):
    """Verify that get_postal_code directly populates state_name, gst_state_code and zone."""
    await _ensure_maharashtra_state(db_session)
    _mock_india_postal_api(monkeypatch)
    svc = GlobalReferenceService(db_session)
    record = await svc.get_postal_code("400067", country_code="IN")
    assert record is not None
    assert record.postal_code == "400067"
    assert record.state_code == "MH"
    assert record.state_name == "Maharashtra"
    assert record.gst_state_code == "27"
    assert record.zone == "West"


@asyncio_mark
async def test_postal_code_validation_service(db_session):
    """Verify validate_postal_location handles valid match, state/zone mismatch, and not found."""
    await _ensure_maharashtra_state(db_session)
    from app.models.localization import PostalCodeRef
    from sqlalchemy import select

    postal_ref = (
        await db_session.execute(
            select(PostalCodeRef).where(
                PostalCodeRef.country_code == "IN",
                PostalCodeRef.postal_code == "400067",
            )
        )
    ).scalars().first()
    if postal_ref is None:
        db_session.add(
            PostalCodeRef(
                id=f"postal-test-{uuid.uuid4().hex[:12]}",
                country_code="IN",
                state_code="MH",
                postal_code="400067",
                locality="Mumbai North",
                city="Mumbai",
            )
        )
        await db_session.flush()
    svc = GlobalReferenceService(db_session)

    # 1. Valid match (400067 in MH, West zone)
    res_valid = await svc.validate_postal_location("400067", state_code="MH", zone="West")
    assert res_valid["valid"] is True
    assert res_valid["status"] == "VALID"
    assert res_valid["expected_state"] == "Maharashtra"
    assert res_valid["expected_zone"] == "West"
    assert res_valid["state_matches"] is True
    assert res_valid["zone_matches"] is True

    # 2. Mismatch (400067 passed with UP and North zone)
    res_mismatch = await svc.validate_postal_location("400067", state_code="UP", zone="North")
    assert res_mismatch["valid"] is False
    assert res_mismatch["status"] == "MISMATCH"
    assert res_mismatch["expected_state"] == "Maharashtra"
    assert res_mismatch["expected_zone"] == "West"
    assert res_mismatch["state_matches"] is False
    assert res_mismatch["zone_matches"] is False

    unknown_pin = f"{uuid.uuid4().int % 1_000_000:06d}"
    if unknown_pin == "400067":
        unknown_pin = "400068"
    res_not_found = await svc.validate_postal_location(unknown_pin)
    assert res_not_found["valid"] is False
    assert res_not_found["status"] == "NOT_FOUND"


async def main():
    print("Executing test_indian_state_code_to_zone_definitions...")
    await test_indian_state_code_to_zone_definitions()
    print("Executing test_postal_code_direct_resolution_with_zone...")
    await test_postal_code_direct_resolution_with_zone()
    print("Executing test_postal_code_validation_service...")
    await test_postal_code_validation_service()
    print("SUCCESS: All 3 Postal Code & Zone validation backend tests passed cleanly!")


if __name__ == "__main__":
    asyncio.run(main())
