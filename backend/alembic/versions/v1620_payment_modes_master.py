"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 7.4.0
Created      : 2026-12-25
Modified     : 2026-12-25
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Tenant Database Migration — Payment Mode Master & Shoper 9 1..10 Tender Seeding

Revision ID: v1620_payment_modes_master
Revises: v1619_tax_management_parity
# @migration_target('tenant')
"""

import json
import uuid
from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB

from alembic import context, op
from alembic.migration_contract import validate_migration_execution

revision: str = "v1620_payment_modes_master"
down_revision: str | Sequence[str] | None = "v1619_tax_management_parity"
branch_labels: str | Sequence[str] | None = None
depends_on = None

DEFAULT_PAYMENT_MODES = [
    ("CASH", "Cash", "CASH", 1, True, True, True, True, True, True, False, None, "0.00", "199999.99", "0.0000", None, False, False, 0, [], 10, "Primary cash tender (Sec 269ST ₹2L single-bill cap)."),
    ("UPI", "UPI / QR Instant", "UPI", None, True, False, True, True, True, True, False, None, None, None, "0.0000", "NPCI / Store QR", False, False, 0, [{"key": "ref_no", "label": "UTR / UPI Ref No.", "field_type": "text", "required": True}], 20, "Instant BharatQR / UPI POS tender."),
    ("CREDIT_CARD", "Credit Card", "CARD", 2, True, False, True, True, True, True, False, None, None, None, "1.8000", "Bank EDC POS Terminal", True, True, 4, [{"key": "card_last4", "label": "Card Last 4 Digits", "field_type": "text", "required": True}, {"key": "auth_code", "label": "Auth / Approval Code", "field_type": "text", "required": True}, {"key": "bank_name", "label": "Acquirer / Bank", "field_type": "text", "required": False}], 30, "Credit card EDC swipe with MDR tracking and batch submission."),
    ("DEBIT_CARD", "Debit Card", "CARD", 3, True, False, True, True, True, True, False, None, None, None, "0.9000", "Bank EDC POS Terminal", True, True, 4, [{"key": "card_last4", "label": "Card Last 4 Digits", "field_type": "text", "required": True}, {"key": "auth_code", "label": "Auth / RRN", "field_type": "text", "required": False}], 40, "Debit card RuPay / Visa / MasterCard EDC payment."),
    ("CHEQUE", "Cheque", "CHEQUE", 6, True, False, True, True, False, False, False, None, None, None, "0.0000", "Clearing Bank", True, True, 0, [{"key": "cheque_no", "label": "Cheque Number", "field_type": "text", "required": True}, {"key": "bank_name", "label": "Drawee Bank", "field_type": "text", "required": True}], 50, "Bank cheque subject to clearing/realisation."),
    ("BANK_TRANSFER", "NEFT / RTGS / IMPS", "BANK_TRANSFER", None, True, False, False, True, True, False, False, None, None, None, "0.0000", "Company Bank Account", False, True, 0, [{"key": "ref_no", "label": "UTR / Bank Reference", "field_type": "text", "required": True}, {"key": "bank_name", "label": "Remitting Bank", "field_type": "text", "required": False}], 60, "Direct B2B bank transfer settlement."),
    ("CREDIT_NOTE", "Credit Note Adjustment", "CREDIT_NOTE", 8, True, False, True, True, False, False, True, None, None, None, "0.0000", "Internal Ledger", False, False, 0, [{"key": "ref_no", "label": "Credit Note No.", "field_type": "text", "required": True}], 70, "Redeem issued customer return credit note."),
    ("GIFT_VOUCHER", "Gift Coupon / Voucher", "GIFT_VOUCHER", 5, True, False, True, False, False, False, True, None, None, None, "0.0000", "Store Gift Program", True, False, 0, [{"key": "voucher_serial", "label": "Voucher Serial No.", "field_type": "text", "required": True}], 80, "Serial-tracked store or corporate gift coupon."),
    ("LOYALTY", "Reward Points", "LOYALTY", 9, True, False, True, False, True, False, False, "50.00", None, None, "0.0000", "SMRITI Loyalty Engine", False, False, 0, [{"key": "ref_no", "label": "Member / OTP Ref", "field_type": "text", "required": False}], 90, "Redeem accumulated loyalty points up to configured bill % cap."),
    ("ADVANCE_RECEIPT", "Customer Advance Receipt", "ADVANCE_RECEIPT", 7, False, False, True, True, False, False, True, None, None, None, "0.0000", "Internal Advance Ledger", False, False, 0, [{"key": "ref_no", "label": "Advance Slip No.", "field_type": "text", "required": True}], 100, "Adjust prior booking or order advance receipt."),
    ("DISCOUNT_CARD", "Privilege / Discount Card", "CARD", 4, False, False, True, False, False, False, True, None, None, None, "0.0000", "Privilege Program", False, False, 0, [{"key": "ref_no", "label": "Privilege Card No.", "field_type": "text", "required": True}], 110, "Legacy Shoper discount card / corporate privilege instrument."),
    ("ON_ACCOUNT", "On-Account Credit Sale", "ON_ACCOUNT", 10, True, False, True, True, False, False, False, None, None, None, "0.0000", "Customer Receivables", False, False, 0, [{"key": "ref_no", "label": "Credit Approval Ref", "field_type": "text", "required": False}], 120, "Post balance to approved customer credit account."),
]


def upgrade() -> None:
    if not context.is_offline_mode():
        database = op.get_bind().execute(sa.text("SELECT current_database()")).scalar_one()
        validate_migration_execution("tenant", database)

    bind = op.get_bind()
    tables = set(sa.inspect(bind).get_table_names())
    if "payment_modes" not in tables:
        op.create_table(
            "payment_modes",
            sa.Column("id", sa.String(50), primary_key=True),
            sa.Column("uuid", sa.String(36), nullable=False, unique=True),
            sa.Column("company_id", sa.String(50), nullable=True),
            sa.Column("branch_id", sa.String(50), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("NOW()")),
            sa.Column("modified_at", sa.DateTime(timezone=True), server_default=sa.text("NOW()")),
            sa.Column("created_by", sa.String(100), nullable=True),
            sa.Column("updated_by", sa.String(100), nullable=True),
            sa.Column("is_active", sa.Boolean(), server_default=sa.text("true")),
            sa.Column("is_deleted", sa.Boolean(), server_default=sa.text("false")),
            sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("deleted_by", sa.String(100), nullable=True),
            sa.Column("version", sa.Integer(), server_default="1"),
            sa.Column("code", sa.String(40), nullable=False),
            sa.Column("name", sa.String(100), nullable=False),
            sa.Column("parent_tender_type", sa.String(30), nullable=False, server_default="CASH"),
            sa.Column("shoper_pay_mode_type", sa.Integer(), nullable=True),
            sa.Column("sub_code", sa.String(30), nullable=True),
            sa.Column("is_enabled", sa.Boolean(), nullable=False, server_default=sa.text("true")),
            sa.Column("is_default", sa.Boolean(), nullable=False, server_default=sa.text("false")),
            sa.Column("allow_in_pos", sa.Boolean(), nullable=False, server_default=sa.text("true")),
            sa.Column("allow_in_b2b", sa.Boolean(), nullable=False, server_default=sa.text("true")),
            sa.Column("allow_in_refund", sa.Boolean(), nullable=False, server_default=sa.text("true")),
            sa.Column("count_as_cash_sale", sa.Boolean(), nullable=False, server_default=sa.text("false")),
            sa.Column("serial_no_applicable", sa.Boolean(), nullable=False, server_default=sa.text("false")),
            sa.Column("percentage_of_bill_cap", sa.Numeric(6, 2), nullable=True),
            sa.Column("min_amount", sa.Numeric(15, 2), nullable=True),
            sa.Column("max_amount", sa.Numeric(15, 2), nullable=True),
            sa.Column("mdr_pct", sa.Numeric(6, 4), nullable=False, server_default="0.0000"),
            sa.Column("acquirer_name", sa.String(120), nullable=True),
            sa.Column("settlement_account_id", sa.String(50), nullable=True),
            sa.Column("requires_submission", sa.Boolean(), nullable=False, server_default=sa.text("false")),
            sa.Column("requires_realisation", sa.Boolean(), nullable=False, server_default=sa.text("false")),
            sa.Column("mask_digits", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("capture_fields_json", JSONB(), nullable=False, server_default=sa.text("'[]'")),
            sa.Column("sort_order", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("notes", sa.Text(), nullable=True),
        )
        op.create_index("idx_payment_modes_comp_code", "payment_modes", ["company_id", "code"])
        op.create_index("idx_payment_modes_comp_sort", "payment_modes", ["company_id", "sort_order"])

    # Seed for each company present in companies table
    comp_rows = bind.execute(sa.text("SELECT id FROM companies WHERE is_deleted = false")).all()
    company_ids = [r[0] for r in comp_rows] if comp_rows else ["COMP-001"]

    for cid in company_ids:
        for row in DEFAULT_PAYMENT_MODES:
            code = row[0]
            rec_id = f"PM-{cid}-{code}"[:50]
            bind.execute(
                sa.text(
                    """
                    INSERT INTO payment_modes (
                        id, uuid, company_id, branch_id, created_at, modified_at, is_active, is_deleted, version,
                        code, name, parent_tender_type, shoper_pay_mode_type,
                        is_enabled, is_default, allow_in_pos, allow_in_b2b, allow_in_refund,
                        count_as_cash_sale, serial_no_applicable,
                        percentage_of_bill_cap, min_amount, max_amount, mdr_pct, acquirer_name,
                        requires_submission, requires_realisation, mask_digits, capture_fields_json,
                        sort_order, notes
                    )
                    SELECT
                        :id, :uuid, :cid, NULL, NOW(), NOW(), true, false, 1,
                        :code, :name, :parent_type, :shoper_type,
                        :is_enabled, :is_default, :allow_pos, :allow_b2b, :allow_refund,
                        :count_cash, :serial_app,
                        CAST(:bill_cap AS numeric), CAST(:min_amt AS numeric), CAST(:max_amt AS numeric), CAST(:mdr AS numeric), :acquirer,
                        :req_sub, :req_real, :mask_digits, CAST(:fields_json AS jsonb),
                        :sort_order, :notes
                    WHERE NOT EXISTS (
                        SELECT 1 FROM payment_modes
                        WHERE company_id = :cid AND code = :code AND is_deleted = false
                    )
                    """
                ),
                {
                    "id": rec_id,
                    "uuid": str(uuid.uuid4()),
                    "cid": cid,
                    "code": code,
                    "name": row[1],
                    "parent_type": row[2],
                    "shoper_type": row[3],
                    "is_enabled": row[4],
                    "is_default": row[5],
                    "allow_pos": row[6],
                    "allow_b2b": row[7],
                    "allow_refund": row[8],
                    "count_cash": row[9],
                    "serial_app": row[10],
                    "bill_cap": row[11],
                    "min_amt": row[12],
                    "max_amt": row[13],
                    "mdr": row[14],
                    "acquirer": row[15],
                    "req_sub": row[16],
                    "req_real": row[17],
                    "mask_digits": row[18],
                    "fields_json": json.dumps(row[19]),
                    "sort_order": row[20],
                    "notes": row[21],
                },
            )


def downgrade() -> None:
    if not context.is_offline_mode():
        database = op.get_bind().execute(sa.text("SELECT current_database()")).scalar_one()
        validate_migration_execution("tenant", database)

    tables = set(sa.inspect(op.get_bind()).get_table_names())
    if "payment_modes" in tables:
        op.drop_table("payment_modes")
