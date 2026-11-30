"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 3.8.0
Created      : 2026-07-11
Modified     : 2026-07-11
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
"""

import uuid
from decimal import Decimal
import pytest
from fastapi import HTTPException
from sqlalchemy import func, select
from app.db.session import async_session
from app.models.crm import Customer
from app.models.inventory import Product
from app.models.inventory import Warehouse
from app.models.master_lookup import MasterType, MasterValue
from app.models.tenant import Company, Branch
from app.schemas.crm import CustomerCreate, CustomerGroupCreate
from app.schemas.inventory import ProductCreate
from app.schemas.sales import SalesInvoiceCreate, SalesInvoiceItemCreate
from app.services.crm import CrmService
from app.services.inventory import InventoryService
from app.services.sales import SalesService
from app.services.stock_ledger import StockLedger
from app.services.billing_profile_service import BillingProfileService
from app.api.deps import TenantContext

pytestmark = pytest.mark.asyncio


async def _seed_product_catalog_values():
    values = {
        "brand": ["SMRITI"],
        "category": ["FOOTWEAR"],
        "color": ["BLACK"],
        "size": ["40"],
        "gender": ["UNISEX"],
        "department": ["FOOTWEAR"],
        "product_type": ["CHAPPAL"],
        "heel_type": ["FLAT"],
        "upper_material": ["SYNTHETIC"],
        "uom": ["PAIR"],
        "gst_rate": ["18"],
        "style_article": ["SERVICE-TEST-STYLE"],
    }
    async with async_session() as control_db:
        for code, codes in values.items():
            master_type = await control_db.scalar(
                select(MasterType).where(MasterType.code == code)
            )
            if master_type is None:
                master_type = MasterType(code=code, label=code.title(), field_schema={})
                control_db.add(master_type)
                await control_db.flush()
            for value in codes:
                existing = await control_db.scalar(
                    select(MasterValue).where(
                        MasterValue.master_type_id == master_type.id,
                        func.lower(MasterValue.code) == value.lower(),
                    )
                )
                if existing is None:
                    control_db.add(
                        MasterValue(
                            master_type_id=master_type.id,
                            code=value,
                            name=value,
                            active=True,
                            is_deleted=False,
                        )
                    )
        await control_db.commit()


async def _post_opening_stock(db_session, product, company_id: str, warehouse_id: str, quantity: int):
    await StockLedger.post_admin_opening_stock(
        db_session,
        company_id=company_id,
        product_id=product.id,
        quantity=Decimal(str(quantity)),
        reason="Service test opening stock",
        warehouse_id=warehouse_id,
        user_id="TEST",
    )
    await db_session.commit()
    await db_session.refresh(product)


async def test_crm_and_inventory_services(db_session):
    suffix = uuid.uuid4().hex[:8]
    company = Company(id=f"comp-{suffix}", name="Test Company", is_active=True)
    branch = Branch(id=f"br-{suffix}", company_id=company.id, name="Test Branch", code=f"BR-{suffix}", is_active=True)
    db_session.add_all([company, branch])
    await db_session.flush()
    db_session.add(Warehouse(
        id=f"wh-{suffix}", company_id=company.id, branch_id=branch.id,
        code=f"WH-{suffix}", name="Test Warehouse", pincode="440001", state="Maharashtra", is_active=True,
    ))
    await db_session.commit()

    tenant_ctx = TenantContext(company_id=company.id, branch_id=branch.id)
    crm_serv = CrmService(db_session, tenant_ctx)
    inv_serv = InventoryService(db_session, tenant_ctx)

    # 1. Create customer group
    group = await crm_serv.create_customer_group(
        CustomerGroupCreate(
            id=f"cg-{suffix}",
            name=f"Standard Group {suffix}",
            credit_limit=Decimal("500.00"),
            auto_block_sales=True
        )
    )
    assert group.name == f"Standard Group {suffix}"

    # Try duplicate group name
    with pytest.raises(HTTPException) as exc:
        await crm_serv.create_customer_group(
            CustomerGroupCreate(
                id=f"cg-{suffix}-dup",
                name=f"Standard Group {suffix}"
            )
        )
    assert exc.value.status_code == 400

    # 2. Create customer
    mobile_num = "".join(filter(str.isdigit, suffix))[:10].zfill(10)
    customer = await crm_serv.create_customer(
        CustomerCreate(
            id=f"cust-{suffix}",
            customer_group_id=f"cg-{suffix}",
            name="Test Customer",
            mobile=mobile_num
        )
    )
    assert customer.name == "Test Customer"

    # Try duplicate mobile
    with pytest.raises(HTTPException) as exc:
        await crm_serv.create_customer(
            CustomerCreate(
                id=f"cust-{suffix}-dup",
                customer_group_id=f"cg-{suffix}",
                name="Test Duplicate",
                mobile=mobile_num
            )
        )
    assert exc.value.status_code == 409

    # 3. Create product
    await _seed_product_catalog_values()
    product = await inv_serv.create_product(
        ProductCreate(
            id=f"prod-{suffix}",
            code=f"CODE{suffix}",
            style_code="SERVICE-TEST-STYLE",
            name="Test Product",
            price=Decimal("100.00"),
            mrp=Decimal("120.00"),
            gst_percentage=Decimal("18.00"),
            hsn_code="6403",
            category="FOOTWEAR",
            barcode=f"BC{suffix}",
            stock=10,
            brand="SMRITI",
            color="BLACK",
            size="40",
            gender="UNISEX",
            product_type="CHAPPAL",
            heel_type="FLAT",
            upper_material="SYNTHETIC",
            attributes={"department": "FOOTWEAR", "uom": "PAIR"},
        )
    )
    await _post_opening_stock(db_session, product, company.id, f"wh-{suffix}", 10)
    assert product.code == f"CODE{suffix.upper()}"
    assert product.stock == 10

    # Test stock availability checks
    assert await inv_serv.check_stock_availability(product.id, 5) is True
    assert await inv_serv.check_stock_availability(product.id, 15) is False


async def test_sales_invoice_service(db_session):
    suffix = uuid.uuid4().hex[:8]
    company = Company(
        id=f"comp-{suffix}",
        name="Sales Company",
        gst_number="27AABCU9603R1ZM",
        is_active=True,
    )
    branch = Branch(id=f"br-{suffix}", company_id=company.id, name="Sales Branch", code=f"BR-{suffix}", is_active=True)
    db_session.add_all([company, branch])
    await db_session.flush()
    db_session.add(Warehouse(
        id=f"wh-{suffix}", company_id=company.id, branch_id=branch.id,
        code=f"WH-{suffix}", name="Sales Warehouse", pincode="440001", state="Maharashtra", is_active=True,
    ))
    await db_session.commit()

    tenant_ctx = TenantContext(company_id=company.id, branch_id=branch.id)
    crm_serv = CrmService(db_session, tenant_ctx)
    inv_serv = InventoryService(db_session, tenant_ctx)
    sales_serv = SalesService(db_session, tenant_ctx)

    # Setup customer and product
    await crm_serv.create_customer_group(
        CustomerGroupCreate(
            id=f"cg-s-{suffix}",
            name=f"Sales Group {suffix}",
            credit_limit=Decimal("500.00"),
            auto_block_sales=True,
            tax_inclusive=False,
            can_purchase_on_credit=True,
        )
    )
    await crm_serv.create_customer(
        CustomerCreate(
            id=f"cust-s-{suffix}",
            customer_group_id=f"cg-s-{suffix}",
            name="Sales Customer",
            outstanding=Decimal("0.00")
        )
    )
    await _seed_product_catalog_values()
    product = await inv_serv.create_product(
        ProductCreate(
            id=f"prod-s-{suffix}",
            code=f"CODES{suffix}",
            style_code="SERVICE-TEST-STYLE",
            name="Sales Product",
            price=Decimal("100.00"),
            mrp=Decimal("120.00"),
            gst_percentage=Decimal("18.00"),
            hsn_code="6403",
            category="FOOTWEAR",
            barcode=f"BCS{suffix}",
            stock=5,
            brand="SMRITI",
            color="BLACK",
            size="40",
            gender="UNISEX",
            product_type="CHAPPAL",
            heel_type="FLAT",
            upper_material="SYNTHETIC",
            attributes={"department": "FOOTWEAR", "uom": "PAIR"},
        )
    )
    await _post_opening_stock(db_session, product, company.id, f"wh-{suffix}", 5)

    await BillingProfileService.setup_initial_profile(
        session=db_session,
        company_id=company.id,
        profile="B2C_ONLY",
        updated_by="test",
    )
    await BillingProfileService.update_configuration_overrides(
        session=db_session,
        company_id=company.id,
        overrides={
            "allowed_transactions": ["CASH", "CREDIT"],
            "default_transaction": "CREDIT",
        },
        updated_by="test",
    )

    # 1. Successful invoice creation
    invoice_in = SalesInvoiceCreate(
        invoice_no=f"INVS{suffix}",
        customer_id=f"cust-s-{suffix}",
        status="Settled",
        payment_mode="CREDIT",
        items=[
            SalesInvoiceItemCreate(
                product_id=product.id,
                code=f"CODES{suffix}",
                name="Sales Product",
                quantity=Decimal("2.00"),
                price=Decimal("100.00"),
                gst_rate=Decimal("18.00"),
                is_tax_inclusive=False,
                total_amount=Decimal("236.00")
            )
        ]
    )
    
    invoice = await sales_serv.create_sales_invoice(invoice_in)
    assert invoice.tax_total == Decimal("36.00")
    assert invoice.grand_total == Decimal("236.00")

    # Check product stock deduction (5 - 2 = 3)
    product_after = await db_session.get(Product, product.id)
    assert product_after.stock == 3

    # 2. Exceed Credit Limit (Outstanding is still checked during invoice creation)
    invoice_in_fail = SalesInvoiceCreate(
        invoice_no=f"INVF{suffix}",
        customer_id=f"cust-s-{suffix}",
        status="Settled",
        payment_mode="CREDIT",
        items=[
            SalesInvoiceItemCreate(
                product_id=product.id,
                code=f"CODES{suffix}",
                name="Sales Product",
                quantity=Decimal("3.00"),
                price=Decimal("100.00"),
                gst_rate=Decimal("18.00"),
                total_amount=Decimal("354.00")
            )
        ]
    )
    
    # The first credit invoice should have raised outstanding to 236.00.
    customer_db = await db_session.get(Customer, f"cust-s-{suffix}")
    assert customer_db.outstanding == Decimal("236.00")

    with pytest.raises(HTTPException) as exc:
        await sales_serv.create_sales_invoice(invoice_in_fail)
    assert "SMRITI-CREDIT-003" in exc.value.detail
    assert "exceeds available credit" in exc.value.detail.lower()


async def test_number_to_indian_words_sub_rupee_and_units():
    from app.services.invoice_pdf_service import number_to_indian_words

    # Sub-rupee amounts
    assert number_to_indian_words(0.50) == "Zero Rupees and Fifty Paisa Only"
    assert number_to_indian_words(0.05) == "Zero Rupees and Five Paisa Only"

    # Exact zero
    assert number_to_indian_words(0.00) == "Zero Rupees Only"
    assert number_to_indian_words(0) == "Zero Rupees Only"

    # Singular Rupee
    assert number_to_indian_words(1.00) == "One Rupee Only"
    assert number_to_indian_words(1.50) == "One Rupee and Fifty Paisa Only"

    # Plural standard amounts
    assert number_to_indian_words(2500.00) == "Two Thousand Five Hundred Rupees Only"
    assert number_to_indian_words(100000.00) == "One Lakh Rupees Only"
    assert number_to_indian_words(100000.75) == "One Lakh Rupees and Seventy Five Paisa Only"
    assert number_to_indian_words(10000000.00) == "One Crore Rupees Only"
    assert number_to_indian_words(12345678.90) == "One Crore Twenty Three Lakh Forty Five Thousand Six Hundred Seventy Eight Rupees and Ninety Paisa Only"
