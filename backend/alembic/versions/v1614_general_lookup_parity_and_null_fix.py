"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 6.99.11
Created      : 2026-12-24
Modified     : 2026-12-24
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Tenant Database Migration — General Lookup Parity & NULL Repair

Revision ID: v1614_general_lookup_parity_and_null_fix
Revises: v1613_customer_price_groups_master
# @migration_target('tenant')
"""

from collections.abc import Sequence
import json

import sqlalchemy as sa

from alembic import context, op
from alembic.migration_contract import validate_migration_execution

revision: str = "v1614_general_lookup_parity_and_null_fix"
down_revision: str | Sequence[str] | None = "v1613_customer_price_groups_master"
branch_labels: str | Sequence[str] | None = None
depends_on = None

# Core retail reason & operational lookup types to ensure complete General Lookup coverage
_NEW_LOOKUP_TYPES = (
    ("discount_reason", "Discount Reason", ["billing", "sales", "master_registry"]),
    ("sales_return_reason", "Sales Return Reason", ["billing", "sales_return", "master_registry"]),
    ("cash_receipt_reason", "Cash Receipt Reason", ["cash_desk", "accounting", "master_registry"]),
    ("cash_payout_reason", "Cash Payout Reason", ["cash_desk", "accounting", "master_registry"]),
    ("vendor_type", "Vendor Type", ["vendor_master", "procurement", "master_registry"]),
    ("stock_take_mode", "Stock Take Mode", ["physical_stock", "inventory", "master_registry"]),
)

# Default values for empty operational lookup types and the newly added retail reason categories
_SEED_VALUES: dict[str, list[tuple[str, str, str]]] = {
    "bank": [
        ("HDFC", "HDFC Bank Current Account", "Primary retail merchant settlement account"),
        ("SBI", "State Bank of India Corporate Account", "Treasury, tax payments & statutory remittance"),
        ("ICICI", "ICICI Bank Current Account", "EDC card swipe merchant current account"),
        ("AXIS", "Axis Bank Current Account", "Secondary operating current account"),
        ("KOTAK", "Kotak Mahindra Bank Account", "Vendor RTGS/NEFT disbursement account"),
        ("PNB", "Punjab National Bank Account", "Institutional banking clearing account"),
    ],
    "payment_mode": [
        ("CASH", "Cash Payment", "Physical currency tender deposited in cash drawer"),
        ("UPI", "UPI / QR Code", "Unified Payments Interface (PhonePe, GPay, Paytm, BHIM)"),
        ("CARD_CC", "Credit Card (POS Swipe/Chip)", "Visa, Mastercard, RuPay, Amex credit card swipe"),
        ("CARD_DC", "Debit Card (POS PIN/Tap)", "Bank debit card PIN tap or EDC terminal swipe"),
        ("NET_BANK", "Net Banking / Direct Transfer", "NEFT, RTGS or IMPS bank transfer"),
        ("WALLET", "Store Credit / Customer Wallet", "Store credit refund balance or customer loyalty points"),
        ("VOUCHER", "Gift Voucher / Promo Coupon", "Prepaid shopping card or authorized promotional gift voucher"),
        ("CHEQUE", "Bank Cheque", "Institutional clearing cheque with drawer details"),
    ],
    "designation": [
        ("STORE_MANAGER", "Store General Manager", "Overall retail store P&L and operations head"),
        ("ASST_MANAGER", "Assistant Store Manager", "Floor operations, shift supervisor & reconciliation"),
        ("CASHIER", "Head Cashier & Billing Clerk", "POS counter operations, cash drops & payment settlement"),
        ("SALES_ASSOCIATE", "Senior Sales Associate", "Customer assistance, merchandising & retail floor sales"),
        ("INVENTORY_SUPERVISOR", "Inventory / Stock Supervisor", "Physical audit, inward gate receipt & stock movements"),
        ("MERCHANDISER", "Retail Visual Merchandiser", "Display management, assortment & planogram upkeep"),
        ("AUDITOR", "Internal Stock & Compliance Auditor", "Discrepancy reconciliation & cycle count auditor"),
        ("IT_EXECUTIVE", "Systems & EDP Administrator", "Barcode hardware, thermal printer & network support"),
    ],
    "currency": [
        ("INR", "Indian Rupee (₹)", "Primary functional currency (ISO 4217: INR)"),
        ("USD", "United States Dollar ($)", "International trade standard (ISO 4217: USD)"),
        ("EUR", "Euro (€)", "European single currency (ISO 4217: EUR)"),
        ("GBP", "British Pound Sterling (£)", "United Kingdom currency (ISO 4217: GBP)"),
        ("AED", "United Arab Emirates Dirham (AED)", "Middle East GCC currency (ISO 4217: AED)"),
    ],
    "expense_category": [
        ("STORE_RENT", "Store Lease & Rent", "Monthly commercial showroom lease payment"),
        ("ELECTRICITY_UTILITY", "Electricity & Power Utility", "Commercial power bill, HVAC & diesel generator"),
        ("FREIGHT_INWARD", "Freight & Transporter Inward", "Logistics charges, docket fees & courier inward"),
        ("PACKAGING_MATERIAL", "Packaging & Bags", "Carry bags, thermal paper rolls, courier boxes & bubble wrap"),
        ("STAFF_WELFARE", "Staff Welfare & Tea", "Staff refreshments, pantry expenses & team lunches"),
        ("MARKETING_PROMO", "Local Marketing & Signage", "Hoardings, flyers, local ads & festival decorations"),
        ("OFFICE_STATIONERY", "Stationery & Consumables", "A4 paper, tag fasteners, barcode ribbons & office pens"),
        ("SOFTWARE_SUBS", "Software & Telecom", "Internet broadband, cloud hosting & SMS gateway balance"),
    ],
    "discount_reason": [
        ("01", "Generally Allowed Discount", "Standard POS discretionary discount within staff limit"),
        ("02", "Festival Discount", "Seasonal festive campaign markdown"),
        ("03", "Stock Clearance Discount", "End-of-season or slow-moving clearance markdown"),
        ("04", "Damaged / Display Piece Discount", "Minor defect, soiled, or display sample concession"),
        ("05", "VIP / Loyalty Courtesy", "Privilege discount for repeat or VIP tier customers"),
    ],
    "sales_return_reason": [
        ("SIZE_DIFF", "Size Difference", "Customer exchanging or returning due to size fit issue"),
        ("COLOR_CHG", "Color / Style Change", "Customer swapping shade or preferred article"),
        ("DEFECTIVE", "Manufacturing Defect", "Stitching, sole, or fabric defect noticed after sale"),
        ("DAMAGED", "Damaged Piece", "Physical damage reported on product inspection"),
        ("OTHER", "Customer Preference / Others", "Other authorized sales return reason"),
    ],
    "cash_receipt_reason": [
        ("GEN", "General Cash Receipt", "Standard miscellaneous cash inflow at counter"),
        ("ADV_RCPT", "Customer Advance Receipt", "Advance booking deposit for order or alteration"),
        ("CR_SETTLE", "Credit Bill Settlement", "Cash received against outstanding customer credit bill"),
    ],
    "cash_payout_reason": [
        ("GEN", "General Cash Payout", "Standard miscellaneous counter payout"),
        ("PETTY_EXP", "Petty Store Expense", "Authorized petty cash store disbursement"),
        ("CR_REFUND", "Credit Note Cash Refund", "Cash refund issued against settled credit note"),
        ("ADV_REFUND", "Customer Advance Refund", "Refund of unadjusted booking advance"),
    ],
    "vendor_type": [
        ("OEM", "Manufacturer / Brand OEM", "Direct brand factory or national brand supplier"),
        ("DISTRIBUTOR", "Authorized Distributor", "Regional authorized wholesale distributor"),
        ("WHOLESALER", "Wholesale Trader", "Open-market multi-brand wholesale supplier"),
        ("JOB_WORK", "Job Work / Agent", "Contract manufacturing or commission sourcing agent"),
    ],
    "stock_take_mode": [
        ("SCAN", "Live Barcode Scan", "Direct continuous USB/Bluetooth barcode gun audit"),
        ("PDT", "PDT Batch File Import", "Offline portable data terminal batch upload"),
        ("MANUAL", "Manual Count Sheet", "Physical count entry by style, size, and shelf"),
        ("CYCLE", "Targeted Cycle Count", "Department, brand, or bin-scoped periodic verification"),
    ],
}


def upgrade() -> None:
    if not context.is_offline_mode():
        database = op.get_bind().execute(sa.text("SELECT current_database()")).scalar_one()
        validate_migration_execution("tenant", database)

    bind = op.get_bind()
    inspector = sa.inspect(bind)
    tables = set(inspector.get_table_names())
    if "master_types" not in tables or "master_values" not in tables:
        return

    # 1. Normalize NULL is_deleted flags so previously seeded PO reasons become visible
    bind.execute(
        sa.text(
            "UPDATE master_values SET is_deleted = false WHERE is_deleted IS NULL"
        )
    )

    # 2. Soft-retire duplicate active size_group rows (keep earliest row per company + code)
    bind.execute(
        sa.text(
            """
            WITH ranked AS (
                SELECT mv.id,
                       ROW_NUMBER() OVER (
                           PARTITION BY mv.master_type_id, COALESCE(mv.company_id, ''), UPPER(BTRIM(mv.code))
                           ORDER BY mv.updated_at ASC NULLS LAST, mv.id::text ASC
                       ) AS rn
                FROM master_values mv
                JOIN master_types mt ON mt.id = mv.master_type_id
                WHERE mt.code = 'size_group'
                  AND COALESCE(mv.is_deleted, false) = false
            )
            UPDATE master_values
            SET is_deleted = true,
                deleted_at = NOW(),
                deleted_by = 'migration_v1614_dedup'
            WHERE id IN (SELECT id FROM ranked WHERE rn > 1)
            """
        )
    )

    # 3. Ensure new retail reason and operational master types exist
    for code, label, modules in _NEW_LOOKUP_TYPES:
        bind.execute(
            sa.text(
                """
                INSERT INTO master_types (
                    id, code, label, field_schema, ui_schema,
                    used_in_modules, version, evidence_level, created_by, created_at
                )
                VALUES (
                    gen_random_uuid(), :code, :label,
                    CAST(:field_schema AS jsonb), CAST(:ui_schema AS jsonb),
                    :modules, 1, 'A', 'system', NOW()
                )
                ON CONFLICT (code) DO NOTHING
                """
            ),
            {
                "code": code,
                "label": label,
                "field_schema": '{"type":"object","properties":{"description":{"type":"string"}}}',
                "ui_schema": '{"type":"object","valueFields":["code","name","description"]}',
                "modules": modules,
            },
        )

    # 4. Seed default values idempotently for empty operational and new retail reason types
    for type_code, rows in _SEED_VALUES.items():
        mt_id = bind.execute(
            sa.text("SELECT id FROM master_types WHERE code = :code LIMIT 1"),
            {"code": type_code},
        ).scalar()
        if not mt_id:
            continue

        # Only seed empty operational categories or our newly introduced categories
        existing_count = bind.execute(
            sa.text(
                "SELECT COUNT(*) FROM master_values "
                "WHERE master_type_id = :mt_id AND COALESCE(is_deleted, false) = false"
            ),
            {"mt_id": mt_id},
        ).scalar() or 0

        is_new_type = any(tc == type_code for tc, _, _ in _NEW_LOOKUP_TYPES)
        if existing_count > 0 and not is_new_type:
            continue

        for sort_idx, (val_code, val_name, val_desc) in enumerate(rows, start=1):
            bind.execute(
                sa.text(
                    """
                    INSERT INTO master_values (
                        id, master_type_id, company_id, branch_id,
                        code, name, data, active, sort_order, updated_at, is_deleted
                    )
                    SELECT
                        gen_random_uuid(), :mt_id, NULL, NULL,
                        :code, :name, CAST(:data_json AS jsonb), true, :sort_order, NOW(), false
                    WHERE NOT EXISTS (
                        SELECT 1 FROM master_values mv
                        WHERE mv.master_type_id = :mt_id
                          AND UPPER(BTRIM(mv.code)) = UPPER(BTRIM(:code))
                          AND COALESCE(mv.is_deleted, false) = false
                    )
                    """
                ),
                {
                    "mt_id": mt_id,
                    "code": val_code,
                    "name": val_name,
                    "data_json": json.dumps({"description": val_desc}),
                    "sort_order": sort_idx,
                },
            )


def downgrade() -> None:
    bind = op.get_bind()
    type_codes = [c for c, _, _ in _NEW_LOOKUP_TYPES]
    bind.execute(
        sa.text(
            "DELETE FROM master_values WHERE master_type_id IN ("
            "SELECT id FROM master_types WHERE code = ANY(:codes)"
            ")"
        ),
        {"codes": type_codes},
    )
    bind.execute(
        sa.text("DELETE FROM master_types WHERE code = ANY(:codes)"),
        {"codes": type_codes},
    )
