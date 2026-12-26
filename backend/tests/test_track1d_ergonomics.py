"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah <AITDL-Architect>
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 1.0.0
Created      : 2026-12-26
Modified     : 2026-12-26
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Track 1D Regression Suite — Cost Cipher, Role Redaction & 40/80-Col Thermal DSL
"""

import uuid
from decimal import Decimal

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient

from app.api.deps import TenantContext, get_company_db, get_current_user, get_tenant_context
from app.db.session import get_company_sessionmaker
from app.main import app
from app.models.auth import User, UserRole
from app.models.inventory import Product
from app.models.tenant import Branch, Company
from app.services.system_parameter import SystemParameterService
from app.services.thermal_receipt_dsl import (
    ThermalReceiptItemLine,
    ThermalReceiptPayload,
    ThermalTenderRow,
    build_thermal_preview_response,
    render_thermal_receipt_escpos,
    render_thermal_receipt_lines,
)
from app.utils.cost_mask import (
    apply_cost_mask,
    can_view_raw_cost,
    encode_cost_price,
    validate_cost_mask_cipher,
)


@pytest_asyncio.fixture
async def db_session():
    session_factory = get_company_sessionmaker("smriti_test_001")
    async with session_factory() as session:
        yield session


def test_cost_mask_cipher_validation_and_encoding():
    assert validate_cost_mask_cipher("SMRITBOKXY") == "SMRITBOKXY"
    # Note: 10 distinct characters required:
    assert validate_cost_mask_cipher("ABCDEFGHIJ") == "ABCDEFGHIJ"
    assert validate_cost_mask_cipher("BLACKHORSE") == "BLACKHORSE"

    with pytest.raises(ValueError, match="10 characters"):
        validate_cost_mask_cipher("ABC")

    with pytest.raises(ValueError, match="10 unique characters"):
        validate_cost_mask_cipher("AABBCCDDEE")

    with pytest.raises(ValueError, match="whitespace"):
        validate_cost_mask_cipher("ABCD EFGHI")

    # Encoding 1250 with ABCDEFGHIJ -> BCFA
    assert encode_cost_price(Decimal("1250.00"), "ABCDEFGHIJ") == "BCFA"
    assert encode_cost_price(Decimal("125.50"), "ABCDEFGHIJ") == "BCF.FA"
    assert can_view_raw_cost("CASHIER") is False
    assert can_view_raw_cost("SALES_EXECUTIVE") is False
    assert can_view_raw_cost("MANAGER") is True
    assert can_view_raw_cost("SYSADMIN") is True


def test_apply_cost_mask_redacts_cashier_preserves_manager():
    sample = {
        "sku": "SHOE-01",
        "cost_price": 450.0,
        "buying_price": 450.0,
        "variants": [{"variant_sku": "SHOE-01-42", "cost_price": 475.25}],
    }
    cashier_view = apply_cost_mask(dict(sample), role="CASHIER", cipher="ABCDEFGHIJ")
    # Deep clone variants check
    assert cashier_view["cost_price"] is None
    assert cashier_view["buying_price"] is None
    assert cashier_view["cost_masked"] is True
    assert cashier_view["cost_code"] == "EFA"

    mgr_view = apply_cost_mask(
        {"sku": "SHOE-01", "cost_price": 450.0, "buying_price": 450.0},
        role="MANAGER",
        cipher="ABCDEFGHIJ",
    )
    assert mgr_view["cost_price"] == 450.0
    assert mgr_view["cost_masked"] is False
    assert mgr_view["cost_code"] == "EFA"


@pytest.mark.parametrize("width_cols", [40, 80])
def test_thermal_receipt_dsl_width_alignment_and_escpos_speed(width_cols: int):
    payload = ThermalReceiptPayload(
        width_cols=width_cols,
        store_name="SMRITI Flagship Footwear Store",
        branch_name="Andheri West Branch",
        store_address="Shop 12, Link Road, Andheri West, Mumbai 400053",
        store_gstin="27AABCS1234F1Z5",
        store_phone="+91-9820000001",
        invoice_no="POS-2026-00981",
        invoice_date="2026-12-26",
        register_code="POS-01",
        cashier_name="Ramesh",
        customer_name="Priya Deshmukh",
        customer_phone="9820123456",
        items=[
            ThermalReceiptItemLine(
                name="Classic Leather Derby Black Size 42 Extra Long Title",
                sku="DERBY-BLK-42",
                hsn_code="6403",
                qty=Decimal("2"),
                rate=Decimal("1499.00"),
                discount=Decimal("100.00"),
                tax_rate=Decimal("12"),
                tax_amount=Decimal("310.50"),
                line_total=Decimal("2898.00"),
            ),
            ThermalReceiptItemLine(
                name="Cotton Ankle Socks",
                sku="SOCK-01",
                hsn_code="6115",
                qty=Decimal("1"),
                rate=Decimal("199.00"),
                discount=Decimal("0.00"),
                tax_rate=Decimal("5"),
                tax_amount=Decimal("9.48"),
                line_total=Decimal("199.00"),
            ),
        ],
        tenders=[
            ThermalTenderRow(mode="CASH", amount=Decimal("1097.00")),
            ThermalTenderRow(mode="UPI", amount=Decimal("2000.00"), reference="UTR4455"),
        ],
        subtotal=Decimal("3197.00"),
        total_discount=Decimal("100.00"),
        total_tax=Decimal("319.98"),
        round_off=Decimal("0.00"),
        grand_total=Decimal("3097.00"),
        tendered_amount=Decimal("3097.00"),
        change_due=Decimal("0.00"),
    )

    lines = render_thermal_receipt_lines(payload)
    assert len(lines) > 15
    for idx, line in enumerate(lines):
        assert len(line) <= width_cols, f"Line {idx} exceeds {width_cols} cols ({len(line)}): {line!r}"
    assert "-" * width_cols in lines
    assert "=" * width_cols in lines

    escpos = render_thermal_receipt_escpos(payload)
    assert escpos.startswith(b"\x1b@")
    assert escpos.endswith(b"\x1dV\x42\x03")

    preview = build_thermal_preview_response(payload)
    assert preview["width_cols"] == width_cols
    assert preview["render_ms"] < 150.0


@pytest.mark.asyncio
async def test_api_redacts_cost_for_cashier_and_validates_cipher_param(db_session):
    sfx = uuid.uuid4().hex[:6]
    comp = Company(id=f"comp-1d-{sfx}", name=f"Mask Co {sfx}", gst_number="27ABCDE1234F1Z5", is_active=True)
    br = Branch(id=f"br-1d-{sfx}", company_id=comp.id, name="Main", code=f"BR-{sfx}", is_active=True)
    db_session.add_all([comp, br])
    await db_session.flush()

    cashier = User(
        id=f"usr-1d-c-{sfx}",
        username=f"cashier_{sfx}",
        email=f"cashier_{sfx}@test.local",
        hashed_password="x",
        role=UserRole.CASHIER,
        company_id=comp.id,
        branch_id=br.id,
        is_active=True,
        is_deleted=False,
    )
    mgr = User(
        id=f"usr-1d-m-{sfx}",
        username=f"mgr_{sfx}",
        email=f"mgr_{sfx}@test.local",
        hashed_password="x",
        role=UserRole.MANAGER,
        company_id=comp.id,
        branch_id=br.id,
        is_active=True,
        is_deleted=False,
    )
    prod = Product(
        id=f"prod-1d-{sfx}",
        company_id=comp.id,
        branch_id=br.id,
        code=f"SKU-{sfx}",
        sku=f"SKU-{sfx}",
        barcode=f"890{sfx}",
        name="Masked Cost Sneaker",
        category="Footwear",
        price=Decimal("1999.00"),
        mrp=Decimal("2499.00"),
        buying_price=Decimal("850.00"),
        cost_price=Decimal("850.00"),
        stock=Decimal("12"),
        is_active=True,
        is_deleted=False,
    )
    db_session.add_all([cashier, mgr, prod])
    await db_session.commit()

    await SystemParameterService.seed_default_parameters(db_session, profile="RETAIL", company_id=comp.id)

    # Custom 10-char cipher: BLACKHORSE => 0=B,1=L,2=A,3=C,4=K,5=H,6=O,7=R,8=S,9=E
    # 850 -> SHB
    await SystemParameterService.update_parameter(
        db_session,
        "PolicyCostMaskCipher",
        "BLACKHORSE",
        company_id=comp.id,
        updated_by=mgr.id,
    )

    from fastapi import HTTPException

    with pytest.raises(HTTPException) as bad_exc:
        await SystemParameterService.update_parameter(
            db_session,
            "PolicyCostMaskCipher",
            "BAD",
            company_id=comp.id,
            updated_by=mgr.id,
        )
    assert bad_exc.value.status_code == 422

    async def _db():
        yield db_session

    def _bind(u):
        async def _user():
            return u

        async def _tenant():
            return TenantContext(company_id=comp.id, branch_id=br.id, role=u.role, user_id=u.id)

        app.dependency_overrides[get_company_db] = _db
        app.dependency_overrides[get_current_user] = _user
        app.dependency_overrides[get_tenant_context] = _tenant

    try:
        _bind(cashier)
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            r_cashier = await client.get(f"/api/v1/products/resolve?identifier={prod.barcode}")
        assert r_cashier.status_code == 200, r_cashier.text
        body_c = r_cashier.json()
        assert body_c["cost_price"] is None
        assert body_c["cost_masked"] is True
        assert body_c["cost_code"] == "SHB"
        if body_c.get("product"):
            assert body_c["product"].get("cost_price") is None

        _bind(mgr)
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            r_mgr = await client.get(f"/api/v1/products/resolve?identifier={prod.barcode}")
        assert r_mgr.status_code == 200, r_mgr.text
        body_m = r_mgr.json()
        assert Decimal(str(body_m["cost_price"])) == Decimal("850.00")
        assert body_m["cost_masked"] is False
        assert body_m["cost_code"] == "SHB"
    finally:
        app.dependency_overrides.clear()
