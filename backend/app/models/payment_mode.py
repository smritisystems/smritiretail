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
Classification: Internal — Tenant Payment Mode & Tender Master (Shoper 9 POSPayModes Parity)
"""

from decimal import Decimal
from sqlalchemy import Boolean, Column, Index, Integer, Numeric, String, Text, text
from sqlalchemy.dialects.postgresql import JSONB
from ..db.base import BaseEntity


class PaymentMode(BaseEntity):
    """
    Tenant-configurable Payment Mode & Tender Master.
    Combines Shoper 9 POSPayModes / AgencyCatHdr capabilities with modern
    Indian Retail tenders (Cash, UPI, Cards, Vouchers, Loyalty, Credit Notes, ON-ACC).
    """
    __tablename__ = "payment_modes"
    __table_args__ = (
        Index("idx_payment_modes_comp_code", "company_id", "code"),
        Index("idx_payment_modes_comp_sort", "company_id", "sort_order"),
    )

    code = Column(String(40), nullable=False, index=True)
    name = Column(String(100), nullable=False)
    parent_tender_type = Column(String(30), nullable=False, default="CASH")  # CASH, CARD, UPI, CHEQUE, BANK_TRANSFER, CREDIT_NOTE, GIFT_VOUCHER, LOYALTY, ADVANCE_RECEIPT, ON_ACCOUNT, WALLET
    shoper_pay_mode_type = Column(Integer, nullable=True)  # 1..10 parity with Shoper 9 POSPayModes.PayModeType
    sub_code = Column(String(30), nullable=True)  # e.g. HDFC_EDC, PHONEPE_QR

    # Channel & Operational Flags
    is_enabled = Column(Boolean, nullable=False, default=True, server_default=text("true"))
    is_default = Column(Boolean, nullable=False, default=False, server_default=text("false"))
    allow_in_pos = Column(Boolean, nullable=False, default=True, server_default=text("true"))
    allow_in_b2b = Column(Boolean, nullable=False, default=True, server_default=text("true"))
    allow_in_refund = Column(Boolean, nullable=False, default=True, server_default=text("true"))
    count_as_cash_sale = Column(Boolean, nullable=False, default=False, server_default=text("false"))
    serial_no_applicable = Column(Boolean, nullable=False, default=False, server_default=text("false"))

    # Caps, Limits & Acquirer / MDR Settings
    percentage_of_bill_cap = Column(Numeric(6, 2), nullable=True)
    min_amount = Column(Numeric(15, 2), nullable=True)
    max_amount = Column(Numeric(15, 2), nullable=True)
    mdr_pct = Column(Numeric(6, 4), nullable=False, default=Decimal("0.0000"), server_default=text("'0.0000'"))
    acquirer_name = Column(String(120), nullable=True)
    settlement_account_id = Column(String(50), nullable=True)

    # Clearing & Capture Rules
    requires_submission = Column(Boolean, nullable=False, default=False, server_default=text("false"))
    requires_realisation = Column(Boolean, nullable=False, default=False, server_default=text("false"))
    mask_digits = Column(Integer, nullable=False, default=0, server_default=text("0"))
    capture_fields_json = Column(JSONB, nullable=False, default=list, server_default=text("'[]'"))
    sort_order = Column(Integer, nullable=False, default=0, server_default=text("0"))
    notes = Column(Text, nullable=True)
