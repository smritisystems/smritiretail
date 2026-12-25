"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 6.99.21
Created      : 2026-12-25
Modified     : 2026-12-25
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Internal
"""

from datetime import UTC, datetime
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest

from app.api.v1.promotions import _campaign_rule_to_dto, bulk_manage_promotion_schemes
from app.schemas.promotions import PromotionSchemeBulkActionRequest, PromotionSchemeUpsertRequest


def _make_campaign_and_rule(
    camp_id: str = "camp-01",
    code: str = "EOSS20",
    archived: bool = False,
    is_active: bool = True,
    priority: int = 1,
):
    camp = SimpleNamespace(
        id=camp_id,
        promo_code=code,
        name=f"Promo {code}",
        description="Season Sale",
        priority=priority,
        min_order_amount=500.0,
        max_discount_amount=1000.0,
        customer_eligibility={"groups": ["VIP", "ALL"]},
        applicable_stores=["A01"],
        start_date=datetime(2026, 1, 1, tzinfo=UTC),
        end_date=datetime(2026, 12, 31, tzinfo=UTC),
        is_active=is_active,
        is_deleted=False,
        created_at=datetime(2026, 1, 1, tzinfo=UTC),
        modified_at=datetime(2026, 1, 2, tzinfo=UTC),
    )
    rule = SimpleNamespace(
        id=f"rule-{camp_id}",
        campaign_id=camp_id,
        rule_type="PERCENTAGE",
        discount_percent=20.0,
        discount_fixed_amount=0.0,
        buy_quantity=2,
        get_quantity=1,
        product_eligibility={
            "categories": ["Apparel"],
            "brands": ["Raymond"],
            "skus": ["SKU-001"],
            "barcodes": ["890123"],
        },
        bundle_offer_details={
            "level": "ITEM_LEVEL",
            "category": "ITEM_DISCOUNT_PERCENT",
            "is_happy_hours": True,
            "happy_hours_start": "14:00",
            "happy_hours_end": "17:00",
            "fixed_or_variable": "FIXED",
            "free_item_category": "Accessories",
            "recipe_id": "rec-01",
            "applied_on": "LOWEST_PRICE",
            "days_of_week": ["MON", "FRI"],
            "fixed_combo_price": 1999.0,
            "archived": archived,
        },
        is_active=is_active,
    )
    return camp, rule


def test_campaign_rule_to_dto_maps_extended_parity_fields():
    camp, rule = _make_campaign_and_rule(archived=True)
    dto = _campaign_rule_to_dto(camp, rule)

    assert dto.id == "camp-01"
    assert dto.code == "EOSS20"
    assert dto.applicable_stores == ["A01"]
    assert dto.applicable_skus == ["SKU-001"]
    assert dto.applicable_barcodes == ["890123"]
    assert dto.recipe_id == "rec-01"
    assert dto.applied_on == "LOWEST_PRICE"
    assert dto.days_of_week == ["MON", "FRI"]
    assert dto.fixed_combo_price == 1999.0
    assert dto.is_archived is True


def test_upsert_request_accepts_extended_fields():
    req = PromotionSchemeUpsertRequest(
        code="COMBO999",
        name="3 Shirts Combo",
        level="ITEM_LEVEL",
        category="ITEM_BUNDLE_COMBO",
        priority=2,
        discount_value=0.0,
        applicable_skus=["S1", "S2"],
        applicable_barcodes=["890001"],
        applicable_stores=["A01", "B02"],
        fixed_or_variable="VARIABLE",
        free_item_category="Socks",
        recipe_id="combo-999",
        applied_on="MRP",
        days_of_week=["SAT", "SUN"],
        fixed_combo_price=999.0,
        valid_from="2026-01-01",
        valid_to="2026-12-31",
        is_archived=False,
    )
    assert req.applicable_stores == ["A01", "B02"]
    assert req.fixed_combo_price == 999.0


@pytest.mark.asyncio
async def test_bulk_manage_promotion_schemes_archive_extend_priority():
    camp, rule = _make_campaign_and_rule(archived=False, is_active=True, priority=5)

    class _FakeScalarResult:
        def __init__(self, items):
            self._items = items

        def scalars(self):
            return self

        def all(self):
            return self._items

        def first(self):
            return self._items[0] if self._items else None

    db = MagicMock()
    db.execute = AsyncMock(side_effect=[
        _FakeScalarResult([camp]),
        _FakeScalarResult([rule]),
        _FakeScalarResult([camp]),
        _FakeScalarResult([rule]),
        _FakeScalarResult([camp]),
        _FakeScalarResult([rule]),
    ])
    db.commit = AsyncMock()
    db.refresh = AsyncMock()

    user = SimpleNamespace(company_id="tenant-01", id="usr-01")

    res_archive = await bulk_manage_promotion_schemes(
        PromotionSchemeBulkActionRequest(scheme_ids=["camp-01"], action="ARCHIVE"),
        db=db,
        current_user=user,
    )
    assert len(res_archive) == 1
    assert res_archive[0].is_archived is True
    assert res_archive[0].is_active is False

    res_extend = await bulk_manage_promotion_schemes(
        PromotionSchemeBulkActionRequest(scheme_ids=["camp-01"], action="EXTEND_DATES", valid_to="2027-06-30"),
        db=db,
        current_user=user,
    )
    assert res_extend[0].valid_to == "2027-06-30"

    res_priority = await bulk_manage_promotion_schemes(
        PromotionSchemeBulkActionRequest(scheme_ids=["camp-01"], action="SET_PRIORITY", priority=1),
        db=db,
        current_user=user,
    )
    assert res_priority[0].priority == 1
