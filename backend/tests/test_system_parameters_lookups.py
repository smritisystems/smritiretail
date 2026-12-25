"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 7.2.0
Created      : 2026-12-25
Modified     : 2026-12-25
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Internal — System Parameter Lookups, Display Order & Default Tracking Tests
"""

import json
import sys
from pathlib import Path
from types import SimpleNamespace

workspace_root = Path(__file__).resolve().parents[2]
backend_dir = workspace_root / "backend"
for p in [str(workspace_root), str(backend_dir)]:
    if p not in sys.path:
        sys.path.insert(0, p)

from app.api.v1.system_parameters import _to_response
from app.services.system_parameter import SystemParameterService


def test_lookups_blueprint_loaded_and_valid():
    """Verify sysparam_lookups.json loads cleanly with all 23 option-driven parameters."""
    SystemParameterService._lookups_map_cache = None
    lookups = SystemParameterService._get_lookups_map()
    assert len(lookups) >= 23

    expected_codes = {
        "StockOutActionInBill",
        "ActivateItemwiseSalesman",
        "DefaultPayModeInBilling",
        "CustomerInsertionsOnTheFly",
        "SMSelectionCompulsary",
        "ModeOfSPAppInBilling",
        "Multipleprices",
        "LowestHighestPricedItem",
    }
    assert expected_codes.issubset(set(lookups.keys()))
    for code in expected_codes:
        assert isinstance(lookups[code], list)
        assert len(lookups[code]) >= 2
        for opt in lookups[code]:
            assert "value" in opt and "label" in opt


def test_format_default_value_consistency():
    """Verify _format_default_value produces stable strings for UI diffing."""
    assert SystemParameterService._format_default_value("Boolean", True) == "true"
    assert SystemParameterService._format_default_value("Boolean", False) == "false"
    assert SystemParameterService._format_default_value("Integer", 3) == "3"
    assert SystemParameterService._format_default_value("Decimal", 12.5) == "12.5"
    assert SystemParameterService._format_default_value("Text", "MRP") == "MRP"
    assert SystemParameterService._format_default_value("Date", None) is None


def test_to_response_includes_lookups_order_and_default_value():
    """Verify SystemParameterResponse serializer emits display_order, default_value, and options_json."""
    fake_param = SimpleNamespace(
        id="SP-1",
        uuid="uuid-1",
        company_id="COMP-001",
        branch_id=None,
        param_code="ModeOfSPAppInBilling",
        canonical_code="SMRITI.BILLING.MODE_OF_SP_APP_IN_BILLING",
        category="11. Billing",
        category_name="Billing",
        description="Mode of SP Application",
        data_type="Integer",
        mutability="Variable",
        profile_type="RETAIL",
        val_boolean=None,
        val_integer=2,
        val_text="2",
        val_decimal=None,
        val_date=None,
        effective_value=2,
        scope_level="COMPANY",
        terminal_id="COMMON",
        is_locked=False,
        display_order=14,
        default_value="1",
        options_json=[{"value": 1, "label": "Auto Mode"}, {"value": 2, "label": "Manual Mode"}],
        created_at=None,
        modified_at=None,
    )
    resp = _to_response(fake_param)
    assert resp.display_order == 14
    assert resp.default_value == "1"
    assert resp.options_json == [
        {"value": 1, "label": "Auto Mode"},
        {"value": 2, "label": "Manual Mode"},
    ]
