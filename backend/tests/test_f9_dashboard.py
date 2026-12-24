"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 7.3.0
Created      : 2026-12-24
Modified     : 2026-12-24
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Shoper 9 Parity F9 Business Analysis Dashboard Backend Unit Tests
"""

from datetime import date
from unittest.mock import AsyncMock, MagicMock

import pytest

from app.services.f9_dashboard_service import (
    DEFAULT_AREA_SLOTS,
    F9DashboardService,
    SHOPER_F9_CHART_CATALOG,
    get_financial_year_bounds,
)


def _mock_exec_result(rows=None, first=None, one=None):
    res = MagicMock()
    scalars = MagicMock()
    scalars.all.return_value = rows or []
    scalars.first.return_value = first
    res.scalars.return_value = scalars
    res.all.return_value = rows or []
    if one is not None:
        res.one.return_value = one
    return res


def test_shoper_f9_catalog_has_all_25_charts_including_gp_discount_and_comparisons():
    codes = [item["code"] for item in SHOPER_F9_CHART_CATALOG]
    assert len(codes) == 25
    assert codes[0] == "CHART0"
    assert codes[-1] == "CHART24"
    names = {item["code"]: item["name"] for item in SHOPER_F9_CHART_CATALOG}
    assert names["CHART20"] == "Gross Profit Monthly"
    assert names["CHART21"] == "Gross Profit Yearly"
    assert names["CHART22"] == "Discount Details (Top 20)"
    assert names["CHART23"] == "Year Wise Sales"
    assert names["CHART24"] == "Monthly Comparison (Fin. Year)"
    assert len(DEFAULT_AREA_SLOTS) == 6
    assert [s["area"] for s in DEFAULT_AREA_SLOTS] == ["A", "B", "C", "D", "E", "F"]


def test_indian_financial_year_bounds():
    s1, e1, l1 = get_financial_year_bounds(date(2026, 12, 24), "CURRENT")
    assert (s1, e1, l1) == (date(2026, 4, 1), date(2027, 3, 31), "2026-2027")

    s2, e2, l2 = get_financial_year_bounds(date(2026, 12, 24), "PREVIOUS")
    assert (s2, e2, l2) == (date(2025, 4, 1), date(2026, 3, 31), "2025-2026")

    s3, e3, l3 = get_financial_year_bounds(date(2026, 2, 10), "CURRENT")
    assert (s3, e3, l3) == (date(2025, 4, 1), date(2026, 3, 31), "2025-2026")


@pytest.mark.asyncio
async def test_f9_catalog_applies_cashier_restrictions_by_default():
    db = AsyncMock()
    db.execute.return_value = _mock_exec_result(rows=[], first=None)

    cat = await F9DashboardService.get_catalog_and_configs(
        db=db,
        company_id="cmp-1",
        user_id="usr-cashier",
        user_role="CASHIER",
    )
    returned_codes = {r["code"] for r in cat["reports"]}
    assert "CHART1" in returned_codes
    assert "CHART20" not in returned_codes
    assert "CHART21" not in returned_codes
    assert cat["policy"]["can_view_summary"] is False


@pytest.mark.asyncio
async def test_f9_query_dashboard_skips_none_slots_so_remaining_charts_resize():
    db = AsyncMock()
    db.execute.return_value = _mock_exec_result(rows=[], first=None)

    slots = [
        {"area": "A", "report_code": "CHART1", "chart_type": "Column", "value_type": "QTY", "display_type": "2D", "show_values": True},
        {"area": "B", "report_code": "CHART0", "chart_type": "Column", "value_type": "QTY", "display_type": "2D", "show_values": True},
        {"area": "C", "report_code": "CHART0", "chart_type": "Column", "value_type": "QTY", "display_type": "2D", "show_values": True},
    ]
    res = await F9DashboardService.query_dashboard(
        db=db,
        company_id="cmp-1",
        branch_id=None,
        user_id="usr-admin",
        user_role="ADMIN",
        slots=slots,
        financial_year_mode="CURRENT",
    )
    assert res["allowed"] is True
    assert len(res["charts"]) == 1
    assert res["charts"][0]["area"] == "A"
    assert res["charts"][0]["report_code"] == "CHART1"


@pytest.mark.asyncio
async def test_f9_summary_info_returns_kpis_and_blocks_restricted_roles():
    db = AsyncMock()
    db.execute.return_value = _mock_exec_result(rows=[], first=None)

    restricted = await F9DashboardService.get_summary_info(
        db=db,
        company_id="cmp-1",
        branch_id=None,
        user_id="usr-cashier",
        user_role="CASHIER",
        financial_year_mode="CURRENT",
    )
    assert restricted["allowed"] is False

    db.execute.side_effect = [
        _mock_exec_result(first=None),
        _mock_exec_result(one=(12, 48000.0, 2000.0, 2400.0)),
        _mock_exec_result(one=(95.0, 30000.0)),
        _mock_exec_result(rows=[("CASH", 8, 32000.0), ("UPI", 4, 16000.0)]),
    ]
    admin_sum = await F9DashboardService.get_summary_info(
        db=db,
        company_id="cmp-1",
        branch_id=None,
        user_id="usr-admin",
        user_role="ADMIN",
        financial_year_mode="CURRENT",
    )
    assert admin_sum["allowed"] is True
    assert admin_sum["kpis"]["bill_count"] == 12
    assert admin_sum["kpis"]["net_sales"] == 48000.0
    assert admin_sum["kpis"]["gross_profit"] == 18000.0
    assert admin_sum["kpis"]["gross_margin_pct"] == 37.5
