"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 7.2.0
Created      : 2026-12-15
Modified     : 2026-12-15
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Internal — Backend Product Resolution Unit Tests (Bugs 3 & 4)
"""

import asyncio
from decimal import Decimal
from types import SimpleNamespace

from app.api.v1.universal_master import resolve_item
from app.services.product_resolution_service import ProductResolutionService


class _FakeScalars:
    def all(self):
        return []

    def first(self):
        return None


class _FakeBeginNested:
    async def __aenter__(self):
        return self

    async def __aexit__(self, exc_type, exc, tb):
        return False


class _FakeResult:
    def __init__(self, row_dict):
        self._row = SimpleNamespace(_mapping=row_dict) if row_dict is not None else None

    def fetchone(self):
        return self._row

    def fetchall(self):
        return []

    def scalar_one_or_none(self):
        return None

    def scalar(self):
        return 0.0

    def scalars(self):
        return _FakeScalars()


class _FakeAsyncSession:
    def __init__(self, canonical_row):
        self.canonical_row = canonical_row
        self.queries = []

    def begin_nested(self):
        return _FakeBeginNested()

    async def execute(self, stmt, params=None):
        self.queries.append(str(stmt))
        return _FakeResult(self.canonical_row)


def test_canonical_barcode_resolution_surfaces_attributes_and_zero_safe_price_sql():
    fake_row = {
        "matched_by": "BARCODE",
        "item_id": "itm-ch-01",
        "item_code": "CH-01-A",
        "item_name": "TATTLY THREADS BASIC CHAPPAL, CREAM, 36",
        "brand": "Tattly Threads",
        "category": "Footwear",
        "category_code": "FTW",
        "item_status": "ACTIVE",
        "item_is_active": True,
        "primary_uom": "PAIR",
        "variant_id": "var-ch-01-36",
        "variant_sku": "CH-01-A-CREAM-36",
        "variant_name": "TATTLY THREADS BASIC CHAPPAL, CREAM, 36",
        "variant_is_active": True,
        "hsn_code": "640411",
        "tax_rate": Decimal("5.00"),
        "barcode": "8904551000002",
        "article_no": "CH-01-A",
        "color": "CREAM",
        "size": "36",
        "selling_price": Decimal("1899.00"),
        "mrp": Decimal("1899.00"),
        "wholesale_price": Decimal("0.00"),
        "price_book_price": None,
        "cost_price": Decimal("900.00"),
        "legacy_product_id": "prod-ch-01",
        "disposition": None,
    }
    session = _FakeAsyncSession(fake_row)

    res = asyncio.run(
        ProductResolutionService.resolve_by_barcode(
            session=session,
            company_id="COMP-001",
            barcode="8904551000002",
        )
    )

    assert res.success is True
    assert res.selling_price == Decimal("1899.00")
    assert res.mrp == Decimal("1899.00")
    assert res.article_no == "CH-01-A"
    assert res.color == "CREAM"
    assert res.size == "36"
    assert "NULLIF(p.mrp, 0)" in session.queries[0]
    assert "item_sales_settings iss" in session.queries[0]

    api_res = asyncio.run(
        resolve_item(
            query="8904551000002",
            currency="INR",
            db=_FakeAsyncSession(fake_row),
            current_user={"company_id": "COMP-001"},
        )
    )
    assert api_res.mrp == 1899.0
    assert api_res.selling_price == 1899.0
    assert api_res.color == "CREAM"
    assert api_res.size == "36"
    assert api_res.customer_article == "CH-01-A"
