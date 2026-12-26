"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 6.16.0
Created      : 2026-08-23
Modified     : 2026-08-23
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Internal
"""

from datetime import datetime, timezone
from sqlalchemy import CheckConstraint, Column, Date, String, Numeric, ForeignKey, DateTime, Text, UniqueConstraint
from sqlalchemy.orm import relationship
from ..db.base import Base, BaseEntity


class PaymentTransaction(BaseEntity):
    """
    Multi-tender payment transaction ledger recording individual tender settlements with idempotency guarantees.
    """
    __tablename__ = "payment_transactions"
    __table_args__ = (
        UniqueConstraint("idempotency_key", name="uq_payment_idempotency_key"),
    )

    transaction_no = Column(String(100), nullable=False, unique=True, index=True)
    reference_doc_type = Column(String(50), nullable=False)  # SALES_INVOICE, POS_BILL, PURCHASE_RECEIPT
    reference_doc_id = Column(String(50), nullable=False, index=True)
    party_id = Column(String(50), nullable=True, index=True)
    tender_type = Column(String(30), nullable=False)  # CASH, CARD, UPI, CREDIT_MEMO, CHEQUE, LOYALTY_POINTS
    amount = Column(Numeric(15, 2), nullable=False)
    currency = Column(String(10), nullable=False, default="INR")
    idempotency_key = Column(String(100), nullable=False, index=True)
    status = Column(String(30), nullable=False, default="SUCCESS")  # SUCCESS, REVERSED, FAILED, PENDING
    gateway_reference = Column(String(100), nullable=True)
    captured_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))

    # Relationships
    allocations = relationship("PaymentAllocation", back_populates="payment", cascade="all, delete-orphan")


class PaymentAllocation(BaseEntity):
    """
    Settlement link distributing a payment transaction across one or more invoice balances.
    """
    __tablename__ = "payment_allocations"

    payment_id = Column(String(50), ForeignKey("payment_transactions.id", ondelete="CASCADE"), nullable=False, index=True)
    invoice_id = Column(String(50), nullable=False, index=True)
    allocated_amount = Column(Numeric(15, 2), nullable=False)
    discount_allowed = Column(Numeric(15, 2), nullable=False, default=0.00)
    settled_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))

    # Relationships
    payment = relationship("PaymentTransaction", back_populates="allocations")


class InvoicePaymentAmendment(Base):
    """
    Immutable audit log for supervised post-bill invoice payment mode amendments.
    Preserves original PaymentTransaction alongside compensating reversal and new tender rows.
    """
    __tablename__ = "invoice_payment_amendments"
    __table_args__ = (
        CheckConstraint("amount > 0", name="ck_inv_pmt_amend_positive_amount"),
        CheckConstraint("length(trim(reason)) > 0", name="ck_inv_pmt_amend_nonempty_reason"),
    )

    id                     = Column(String(50), primary_key=True)
    company_id             = Column(String(50), ForeignKey("companies.id", ondelete="RESTRICT"), nullable=False, index=True)
    branch_id              = Column(String(50), ForeignKey("branches.id", ondelete="RESTRICT"), nullable=True)
    invoice_id             = Column(String(50), ForeignKey("sales_invoices.id", ondelete="RESTRICT"), nullable=False, index=True)
    original_payment_tx_id = Column(String(50), ForeignKey("payment_transactions.id", ondelete="RESTRICT"), nullable=False)
    reversal_payment_tx_id = Column(String(50), ForeignKey("payment_transactions.id", ondelete="RESTRICT"), nullable=False)
    new_payment_tx_id      = Column(String(50), ForeignKey("payment_transactions.id", ondelete="RESTRICT"), nullable=False)
    old_payment_mode_id    = Column(String(50), ForeignKey("payment_modes.id", ondelete="RESTRICT"), nullable=True)
    new_payment_mode_id    = Column(String(50), ForeignKey("payment_modes.id", ondelete="RESTRICT"), nullable=True)
    old_payment_mode       = Column(String(40), nullable=False)
    new_payment_mode       = Column(String(40), nullable=False)
    amount                 = Column(Numeric(15, 2), nullable=False)
    reason                 = Column(Text, nullable=False)
    amended_by             = Column(String(50), ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)
    supervisor_auth_id     = Column(String(50), ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)
    created_at             = Column(DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc))


class CardClearingBatch(BaseEntity):
    """
    Acquirer clearing batch tracking POS Card / Digital tender submission and bank realisation.
    Transitions PaymentTransaction.status from SUCCESS -> SUBMITTED -> REALISED so
    ChangePaymentMode automatically locks submitted slips against post-submission tampering.
    """
    __tablename__ = "card_clearing_batches"
    __table_args__ = (
        UniqueConstraint("company_id", "batch_no", name="uq_cc_batches_comp_no"),
        CheckConstraint(
            "total_gross_amount > 0 AND expected_mdr_amount >= 0 AND expected_net_amount >= 0",
            name="ck_cc_batches_non_neg_amounts",
        ),
        CheckConstraint(
            "status IN ('SUBMITTED', 'REALISED', 'DISPUTED', 'CANCELLED')",
            name="ck_cc_batches_status",
        ),
    )

    batch_no             = Column(String(80), nullable=False, index=True)
    acquirer_name        = Column(String(120), nullable=False)
    payment_mode_id      = Column(String(50), ForeignKey("payment_modes.id", ondelete="SET NULL"), nullable=True)
    submission_date      = Column(Date, nullable=False, default=lambda: datetime.now(timezone.utc).date())
    submitted_by         = Column(String(50), ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)
    total_gross_amount   = Column(Numeric(15, 2), nullable=False)
    expected_mdr_amount  = Column(Numeric(15, 2), nullable=False, default=0.00)
    expected_net_amount  = Column(Numeric(15, 2), nullable=False)
    realised_amount      = Column(Numeric(15, 2), nullable=True)
    mdr_variance_amount  = Column(Numeric(15, 2), nullable=False, default=0.00)
    bank_reference_no    = Column(String(100), nullable=True)
    realisation_date     = Column(Date, nullable=True)
    realised_by          = Column(String(50), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    status               = Column(String(30), nullable=False, default="SUBMITTED")
    remarks              = Column(Text, nullable=True)

    items = relationship("CardClearingBatchItem", back_populates="batch", cascade="all, delete-orphan")


class CardClearingBatchItem(BaseEntity):
    """Individual card slip / payment transaction line inside an acquirer clearing batch."""
    __tablename__ = "card_clearing_batch_items"
    __table_args__ = (
        UniqueConstraint("batch_id", "payment_tx_id", name="uq_cc_batch_items_tx"),
        CheckConstraint(
            "line_status IN ('SUBMITTED', 'REALISED', 'SHORT_PAID', 'HOLD')",
            name="ck_cc_batch_items_status",
        ),
    )

    batch_id        = Column(String(50), ForeignKey("card_clearing_batches.id", ondelete="CASCADE"), nullable=False, index=True)
    payment_tx_id   = Column(String(50), ForeignKey("payment_transactions.id", ondelete="RESTRICT"), nullable=False, index=True)
    invoice_id      = Column(String(50), ForeignKey("sales_invoices.id", ondelete="SET NULL"), nullable=True)
    gross_amount    = Column(Numeric(15, 2), nullable=False)
    mdr_pct         = Column(Numeric(6, 4), nullable=False, default=0.0000)
    mdr_amount      = Column(Numeric(15, 2), nullable=False, default=0.00)
    net_expected    = Column(Numeric(15, 2), nullable=False)
    realised_amount = Column(Numeric(15, 2), nullable=True)
    line_status     = Column(String(25), nullable=False, default="SUBMITTED")
    remarks         = Column(Text, nullable=True)

    batch = relationship("CardClearingBatch", back_populates="items")
