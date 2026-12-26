"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 7.5.0
Created      : 2026-12-26
Modified     : 2026-12-26
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Internal — SMRITI Retail OS Location & Simple-WMS System Parameters Tests
"""

import sys
from pathlib import Path

import pytest

workspace_root = Path(__file__).resolve().parents[2]
backend_dir = workspace_root / "backend"
for p in [str(workspace_root), str(backend_dir)]:
    if p not in sys.path:
        sys.path.insert(0, p)

from app.db.session import async_session  # noqa: E402
from app.services.system_parameter import SystemParameterService  # noqa: E402


def test_supplemental_location_canonical_mapping():
    """All 5 SMRITI location/WMS simplicity params resolve to canonical SMRITI.* keys."""
    SystemParameterService._canonical_map_cache = None
    mapping = SystemParameterService._get_canonical_map()

    expected = {
        "LocationApplicable": "SMRITI.STOCK.LOCATION.LOCATION_APPLICABLE",
        "LocationCaption": "SMRITI.STOCK.LOCATION.LOCATION_CAPTION",
        "AllowCurrStockEditinShifting": "SMRITI.STOCK.SHIFTING.ALLOW_CURR_STOCK_EDIT",
        "WmsAdvancedMode": "SMRITI.STOCK.WMS.ADVANCED_MODE",
        "EnableServiceLocation": "SMRITI.DELIVERY.ENABLE_SERVICE_LOCATION",
    }
    for code, canonical in expected.items():
        assert mapping.get(code) == canonical


@pytest.mark.asyncio
async def test_seed_and_dual_key_resolve_location_wms_params():
    """seed_default_parameters seeds all 5 location/WMS simplicity params with defaults and dual-key resolution."""
    async with async_session() as db:
        await SystemParameterService.seed_default_parameters(
            db=db,
            profile="RETAIL",
            company_id="COMP-001",
            overwrite_existing=False,
        )

        res_map = await SystemParameterService.resolve_parameters_map(db, company_id="COMP-001")
        vals = res_map["values"]
        assert vals.get("LocationApplicable") in (False, True)
        assert vals.get("LocationCaption") == "Godown"
        assert vals.get("WmsAdvancedMode") is False
        assert vals.get("EnableServiceLocation") is False
        assert vals.get("AllowCurrStockEditinShifting") is False

        by_legacy = await SystemParameterService.resolve_parameter(
            db=db,
            param_code="LocationCaption",
            company_id="COMP-001",
        )
        by_canonical = await SystemParameterService.resolve_parameter(
            db=db,
            param_code="SMRITI.STOCK.LOCATION.LOCATION_CAPTION",
            company_id="COMP-001",
        )
        assert by_legacy is not None and by_canonical is not None
        assert by_legacy.id == by_canonical.id
        assert by_legacy.effective_value == "Godown"
