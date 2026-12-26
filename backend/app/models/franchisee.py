"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah <AITDL-Architect>
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 1.0.0
Created      : 2026-12-27
Modified     : 2026-12-27
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: SQLAlchemy Models — Franchisee Remittances & Bank Pay-in Slips
"""

from datetime import UTC, datetime
from decimal import Decimal

from sqlalchemy import Column, Date, DateTime, ForeignKey, Integer, Numeric, String, Text
from sqlalchemy.dialects.postgresql import JSONB

from ..db.base import BaseEntity


class FranchiseeRemittance(BaseEntity):
    __tablename__ = "franchisee_remittances"

    remittance_no = Column(String(40), nullable=False)
    remittance_date = Column(Date, nullable=False, default=lambda: datetime.now(UTC).date())
    franchisee_branch_id = Column(String(50), ForeignKey("branches.id", ondelete="RESTRICT"), nullable=False)
    franchisee_name = Column(String(200), nullable=False)
    payment_mode = Column(String(30), nullable=False, default="BANK_TRANSFER")
    reference_no = Column(String(100), nullable=True)
    amount = Column(Numeric(15, 2), nullable=False)
    status = Column(String(20), nullable=False, default="SUBMITTED")
    verified_by = Column(String(50), nullable=True)
    verified_at = Column(DateTime(timezone=True), nullable=True)
    remarks = Column(Text, nullable=True)


class FranchiseePayinSlip(BaseEntity):
    __tablename__ = "franchisee_payin_slips"

    slip_no = Column(String(40), nullable=False)
    deposit_date = Column(Date, nullable=False, default=lambda: datetime.now(UTC).date())
    franchisee_branch_id = Column(String(50), ForeignKey("branches.id", ondelete="RESTRICT"), nullable=False)
    franchisee_name = Column(String(200), nullable=False)
    bank_account_id = Column(String(50), ForeignKey("company_bank_accounts.id", ondelete="SET NULL"), nullable=True)
    bank_name = Column(String(160), nullable=False)
    cash_amount = Column(Numeric(15, 2), nullable=False, default=Decimal("0.00"))
    cheque_amount = Column(Numeric(15, 2), nullable=False, default=Decimal("0.00"))
    total_amount = Column(Numeric(15, 2), nullable=False)
    cheque_count = Column(Integer, nullable=False, default=0)
    denomination_json = Column(JSONB, nullable=True)
    status = Column(String(20), nullable=False, default="GENERATED")
    remarks = Column(Text, nullable=True)
