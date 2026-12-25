"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 6.99.22
Created      : 2026-12-25
Modified     : 2026-12-25
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Tenant Database Migration — Seed Starter Sales Promotions & Free-Item Guard Param

Revision ID: v1615_seed_starter_sales_promotions
Revises: v1614_general_lookup_parity_and_null_fix
# @migration_target('tenant')
"""

from collections.abc import Sequence
from datetime import datetime, timezone
import json

import sqlalchemy as sa

from alembic import context, op
from alembic.migration_contract import validate_migration_execution

revision: str = "v1615_seed_starter_sales_promotions"
down_revision: str | Sequence[str] | None = "v1614_general_lookup_parity_and_null_fix"
branch_labels: str | Sequence[str] | None = None
depends_on = None

_STARTER_PROMOTIONS = (
    {
        "camp_id": "camp-starter-eoss20",
        "camp_uuid": "c1500001-0001-4000-8000-000000000001",
        "rule_id": "rule-starter-eoss20",
        "rule_uuid": "d1500001-0001-4000-8000-000000000001",
        "code": "EOSS20",
        "name": "End of Season 20% Off",
        "description": "Flat 20% promotional discount on eligible Apparel & Footwear collections",
        "priority": 1,
        "min_order_amount": 0.0,
        "max_discount_amount": 2000.0,
        "customer_eligibility": {"groups": ["ALL"]},
        "rule_type": "PERCENTAGE",
        "discount_percent": 20.0,
        "discount_fixed_amount": 0.0,
        "buy_quantity": 1,
        "get_quantity": 0,
        "bundle_details": {
            "level": "ITEM_LEVEL",
            "category": "ITEM_DISCOUNT_PERCENT",
            "fixed_or_variable": "FIXED",
            "applied_on": "SELLING_PRICE",
            "days_of_week": ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"],
            "is_happy_hours": False,
            "archived": False,
        },
        "product_eligibility": {"categories": ["Apparel", "Footwear"], "brands": [], "skus": [], "barcodes": []},
    },
    {
        "camp_id": "camp-starter-b2g1",
        "camp_uuid": "c1500001-0002-4000-8000-000000000002",
        "rule_id": "rule-starter-b2g1",
        "rule_uuid": "d1500001-0002-4000-8000-000000000002",
        "code": "B2G1",
        "name": "Buy 2 Get 1 Free",
        "description": "Buy any 2 Apparel pieces and get the lowest priced 3rd item free",
        "priority": 2,
        "min_order_amount": 0.0,
        "max_discount_amount": 5000.0,
        "customer_eligibility": {"groups": ["ALL"]},
        "rule_type": "ITEM_OFFER_B2G1",
        "discount_percent": 0.0,
        "discount_fixed_amount": 0.0,
        "buy_quantity": 2,
        "get_quantity": 1,
        "bundle_details": {
            "level": "ITEM_LEVEL",
            "category": "ITEM_OFFER_B2G1",
            "fixed_or_variable": "FIXED",
            "applied_on": "LOWEST_PRICE",
            "days_of_week": ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"],
            "is_happy_hours": False,
            "archived": False,
        },
        "product_eligibility": {"categories": ["Apparel"], "brands": [], "skus": [], "barcodes": []},
    },
    {
        "camp_id": "camp-starter-vip-happy",
        "camp_uuid": "c1500001-0003-4000-8000-000000000003",
        "rule_id": "rule-starter-vip-happy",
        "rule_uuid": "d1500001-0003-4000-8000-000000000003",
        "code": "VIP_HAPPY",
        "name": "VIP Happy Hour 15% Off",
        "description": "Afternoon privilege discount for VIP & CPP members between 14:00 and 17:00",
        "priority": 3,
        "min_order_amount": 0.0,
        "max_discount_amount": 1500.0,
        "customer_eligibility": {"groups": ["VIP", "CPP"]},
        "rule_type": "PERCENTAGE",
        "discount_percent": 15.0,
        "discount_fixed_amount": 0.0,
        "buy_quantity": 1,
        "get_quantity": 0,
        "bundle_details": {
            "level": "ITEM_LEVEL",
            "category": "ITEM_DISCOUNT_PERCENT",
            "fixed_or_variable": "FIXED",
            "applied_on": "SELLING_PRICE",
            "days_of_week": ["MON", "TUE", "WED", "THU", "FRI"],
            "is_happy_hours": True,
            "happy_hours_start": "14:00",
            "happy_hours_end": "17:00",
            "archived": False,
        },
        "product_eligibility": {"categories": ["Apparel", "Footwear", "Accessories"], "brands": [], "skus": [], "barcodes": []},
    },
    {
        "camp_id": "camp-starter-save500",
        "camp_uuid": "c1500001-0004-4000-8000-000000000004",
        "rule_id": "rule-starter-save500",
        "rule_uuid": "d1500001-0004-4000-8000-000000000004",
        "code": "SAVE500",
        "name": "Spend ₹3,000 Get ₹500 Off",
        "description": "Flat ₹500 bill-level discount on invoices of ₹3,000 or above",
        "priority": 4,
        "min_order_amount": 3000.0,
        "max_discount_amount": 500.0,
        "customer_eligibility": {"groups": ["ALL"]},
        "rule_type": "FIXED_DISCOUNT",
        "discount_percent": 0.0,
        "discount_fixed_amount": 500.0,
        "buy_quantity": 1,
        "get_quantity": 0,
        "bundle_details": {
            "level": "BILL_LEVEL",
            "category": "BILL_DISCOUNT_FLAT",
            "fixed_or_variable": "FIXED",
            "applied_on": "SELLING_PRICE",
            "days_of_week": ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"],
            "is_happy_hours": False,
            "archived": False,
        },
        "product_eligibility": {"categories": [], "brands": [], "skus": [], "barcodes": []},
    },
)


def upgrade() -> None:
    if not context.is_offline_mode():
        database = op.get_bind().execute(sa.text("SELECT current_database()")).scalar_one()
        validate_migration_execution("tenant", database)

    bind = op.get_bind()
    inspector = sa.inspect(bind)
    tables = set(inspector.get_table_names())

    # 1. Seed starter promotional schemes only if tenant currently has zero campaigns
    if "promotion_campaigns" in tables and "promotion_rules" in tables:
        existing_count = bind.execute(
            sa.text("SELECT COUNT(*) FROM promotion_campaigns WHERE COALESCE(is_deleted, false) = false")
        ).scalar() or 0

        if existing_count == 0:
            company_id = bind.execute(sa.text("SELECT id FROM companies ORDER BY created_at ASC LIMIT 1")).scalar()
            now_dt = datetime.now(timezone.utc)
            start_dt = datetime(2026, 1, 1)
            end_dt = datetime(2026, 12, 31)

            for p in _STARTER_PROMOTIONS:
                bind.execute(
                    sa.text(
                        """
                        INSERT INTO promotion_campaigns (
                            id, uuid, company_id, name, promo_code, description,
                            start_date, end_date, min_order_amount, max_discount_amount,
                            applicable_stores, applicable_channels, customer_eligibility,
                            priority, is_exclusive, allow_stacking, max_stacked_discount_percent,
                            allow_combine_with_loyalty, allow_combine_with_referral,
                            is_active, is_deleted, created_by, version, created_at, modified_at
                        )
                        SELECT
                            :id, :uuid, :company_id, :name, :promo_code, :description,
                            :start_date, :end_date, :min_order_amount, :max_discount_amount,
                            CAST('[]' AS jsonb), CAST('["POS"]' AS jsonb), CAST(:customer_elig AS jsonb),
                            :priority, false, false, 50.00,
                            true, true,
                            true, false, 'system', 1, :now_dt, :now_dt
                        WHERE NOT EXISTS (
                            SELECT 1 FROM promotion_campaigns
                            WHERE id = :id OR promo_code = :promo_code OR name = :name
                        )
                        """
                    ),
                    {
                        "id": p["camp_id"],
                        "uuid": p["camp_uuid"],
                        "company_id": company_id,
                        "name": p["name"],
                        "promo_code": p["code"],
                        "description": p["description"],
                        "start_date": start_dt,
                        "end_date": end_dt,
                        "min_order_amount": p["min_order_amount"],
                        "max_discount_amount": p["max_discount_amount"],
                        "customer_elig": json.dumps(p["customer_eligibility"]),
                        "priority": p["priority"],
                        "now_dt": now_dt,
                    },
                )
                bind.execute(
                    sa.text(
                        """
                        INSERT INTO promotion_rules (
                            id, uuid, company_id, campaign_id, rule_type,
                            discount_percent, discount_fixed_amount, special_price,
                            buy_quantity, get_quantity, bundle_offer_details, product_eligibility,
                            is_active, is_deleted, created_by, version, created_at, modified_at
                        )
                        SELECT
                            :rule_id, :rule_uuid, :company_id, :camp_id, :rule_type,
                            :disc_pct, :disc_amt, 0.0,
                            :buy_qty, :get_qty, CAST(:bundle_json AS jsonb), CAST(:prod_json AS jsonb),
                            true, false, 'system', 1, :now_dt, :now_dt
                        WHERE EXISTS (SELECT 1 FROM promotion_campaigns WHERE id = :camp_id)
                          AND NOT EXISTS (SELECT 1 FROM promotion_rules WHERE id = :rule_id)
                        """
                    ),
                    {
                        "rule_id": p["rule_id"],
                        "rule_uuid": p["rule_uuid"],
                        "company_id": company_id,
                        "camp_id": p["camp_id"],
                        "rule_type": p["rule_type"],
                        "disc_pct": p["discount_percent"],
                        "disc_amt": p["discount_fixed_amount"],
                        "buy_qty": p["buy_quantity"],
                        "get_qty": p["get_quantity"],
                        "bundle_json": json.dumps(p["bundle_details"]),
                        "prod_json": json.dumps(p["product_eligibility"]),
                        "now_dt": now_dt,
                    },
                )

    # 2. Ensure ValidateFreeItemsInBill switch exists in system_parameters
    if "system_parameters" in tables:
        company_id = bind.execute(sa.text("SELECT id FROM companies ORDER BY created_at ASC LIMIT 1")).scalar()
        bind.execute(
            sa.text(
                """
                INSERT INTO system_parameters (
                    id, uuid, company_id, param_code, category, category_name,
                    description, data_type, mutability, profile_type,
                    val_boolean, val_text, scope_level, terminal_id, is_locked,
                    is_active, is_deleted, version, canonical_code
                )
                SELECT
                    'sp-validate-free-items', 'e1500001-0001-4000-8000-000000000001', :company_id,
                    'ValidateFreeItemsInBill', '11. Billing', '11. Billing & POS',
                    'Free Items Mandatory in Billing when promotional offer threshold qualifies',
                    'Boolean', 'Variable', 'COMMON',
                    false, '0', 'COMPANY', 'COMMON', false,
                    true, false, 1, 'SMRITI.POS.VALIDATE_FREE_ITEMS_IN_BILL'
                WHERE NOT EXISTS (
                    SELECT 1 FROM system_parameters
                    WHERE param_code = 'ValidateFreeItemsInBill' AND COALESCE(is_deleted, false) = false
                )
                """
            ),
            {"company_id": company_id},
        )


def downgrade() -> None:
    bind = op.get_bind()
    starter_ids = [p["camp_id"] for p in _STARTER_PROMOTIONS]
    bind.execute(
        sa.text("DELETE FROM promotion_rules WHERE campaign_id = ANY(:ids)"),
        {"ids": starter_ids},
    )
    bind.execute(
        sa.text("DELETE FROM promotion_campaigns WHERE id = ANY(:ids)"),
        {"ids": starter_ids},
    )
    bind.execute(
        sa.text("DELETE FROM system_parameters WHERE id = 'sp-validate-free-items'")
    )
