"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 6.17.0
Created      : 2026-07-11
Modified     : 2026-10-27
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Internal
"""

from datetime import datetime, timezone
from sqlalchemy import Boolean, CheckConstraint, Column, String, Numeric, ForeignKey, Text, DateTime, Integer, Date, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import relationship
from ..db.base import BaseEntity, Base


class CashRegister(BaseEntity):
    """
    A physical POS terminal / POS profile at a branch.
    Maps 1-to-1 with the frontend POSProfile concept:
      name     = display name (e.g. "Counter 1")
      code     = machine code  (e.g. "REG-001")
      cashier  = assigned cashier name / role
      warehouse = warehouse code served by this terminal
      is_locked = True when the terminal is access-locked
    """
    __tablename__ = "cash_registers"

    name      = Column(String(100), nullable=False)          # e.g. "Counter 1"
    code      = Column(String(50),  nullable=False)          # e.g. "REG-001"
    notes     = Column(Text, nullable=True)
    cashier   = Column(String(100), nullable=True)           # assigned cashier
    warehouse_id = Column(String(50), ForeignKey("warehouses.id", ondelete="SET NULL"), nullable=True, index=True)
    warehouse = Column(String(100), nullable=True)           # serving warehouse code (compat)
    is_locked = Column(Boolean, default=False, nullable=False)  # terminal lock
    max_cash_limit = Column(Numeric(15, 2), nullable=True)
    alert_threshold_pct = Column(Integer, nullable=False, default=85, server_default=text("85"))
    is_center_cash = Column(Boolean, nullable=False, default=False, server_default=text("false"))

    warehouse_rel = relationship("Warehouse", foreign_keys=[warehouse_id])


class Shift(BaseEntity):
    """
    A cashier's work session on a specific register.

    Lifecycle:  OPEN → CLOSED

    Business rules:
    - Only one shift can be OPEN per register at a time.
    - Opening balance = cash counted in drawer at shift start.
    - Closing balance = cash counted at shift end.
    - expected_cash = opening_balance + cash_sales_total + cash_in_total - cash_drops_total - till_expenses_total
    - variance      = closing_balance − expected_cash
      (positive = overage, negative = shortage)
    """
    __tablename__ = "shifts"

    register_id      = Column(String(50), ForeignKey("cash_registers.id", ondelete="RESTRICT"), nullable=False)
    cashier_id       = Column(String(50), ForeignKey("users.id",          ondelete="RESTRICT"), nullable=False)
    status           = Column(String(20), nullable=False, default="OPEN")  # OPEN | CLOSED
    identity_code    = Column(String(100), nullable=True, unique=True, index=True)

    opened_at        = Column(DateTime(timezone=True), nullable=False)
    closed_at        = Column(DateTime(timezone=True), nullable=True)

    opening_balance  = Column(Numeric(15, 2), nullable=False, default=0.00)

    # Populated when shift is closed
    cash_sales_total = Column(Numeric(15, 2), nullable=False, default=0.00)
    card_sales_total = Column(Numeric(15, 2), nullable=False, default=0.00)
    upi_sales_total  = Column(Numeric(15, 2), nullable=False, default=0.00)
    total_sales      = Column(Numeric(15, 2), nullable=False, default=0.00)
    total_invoices   = Column(String(10),     nullable=False, default="0")

    # Mid-shift cash movement totals
    cash_drops_total    = Column(Numeric(15, 2), nullable=False, default=0.00)
    till_expenses_total = Column(Numeric(15, 2), nullable=False, default=0.00)
    cash_in_total       = Column(Numeric(15, 2), nullable=False, default=0.00)

    closing_balance  = Column(Numeric(15, 2), nullable=True)
    expected_cash    = Column(Numeric(15, 2), nullable=True)
    variance         = Column(Numeric(15, 2), nullable=True)
    actual_card_counted = Column(Numeric(15, 2), nullable=True)
    card_variance       = Column(Numeric(15, 2), nullable=True)
    actual_upi_counted  = Column(Numeric(15, 2), nullable=True)
    upi_variance        = Column(Numeric(15, 2), nullable=True)
    denominations    = Column(JSONB, nullable=True)
    closing_notes    = Column(Text, nullable=True)

    # Relationships
    cash_transactions = relationship("ShiftCashTransaction", back_populates="shift", cascade="all, delete-orphan")


class ShiftCashTransaction(BaseEntity):
    """
    Tracks cash movements during an active shift (CASH_DROP, TILL_EXPENSE, CASH_IN).
    Links directly to an automated General Ledger Journal Voucher.
    """
    __tablename__ = "shift_cash_transactions"

    shift_id         = Column(String(50), ForeignKey("shifts.id", ondelete="CASCADE"), nullable=False, index=True)
    transaction_type = Column(String(30), nullable=False)  # CASH_DROP | TILL_EXPENSE | CASH_IN
    amount           = Column(Numeric(15, 2), nullable=False)
    account_id       = Column(String(50), nullable=True)   # Target safe/bank or expense account
    reason           = Column(Text, nullable=False)
    performed_by     = Column(String(50), nullable=False)
    gl_voucher_id    = Column(String(50), nullable=True)
    gl_voucher_no    = Column(String(100), nullable=True)
    receipt_ref      = Column(String(100), nullable=True)
    idempotency_key  = Column(String(100), nullable=True, index=True)
    from_register_id = Column(String(50), ForeignKey("cash_registers.id", ondelete="RESTRICT"), nullable=True)
    to_register_id   = Column(String(50), ForeignKey("cash_registers.id", ondelete="RESTRICT"), nullable=True)
    denomination_breakdown_json = Column(JSONB, nullable=True)
    event_subtype    = Column(String(50), nullable=True)

    # Relationships
    shift            = relationship("Shift", back_populates="cash_transactions")


class TillDrawerEvent(Base):
    """
    Immutable audit log of every manual no-sale cash drawer kick at a POS till.
    """
    __tablename__ = "till_drawer_events"
    __table_args__ = (
        CheckConstraint(
            "length(trim(reason_code)) > 0 AND length(trim(reason_text)) > 0",
            name="ck_till_drawer_events_nonempty_reason",
        ),
    )

    id                    = Column(String(50), primary_key=True)
    company_id            = Column(String(50), ForeignKey("companies.id", ondelete="RESTRICT"), nullable=False, index=True)
    branch_id             = Column(String(50), ForeignKey("branches.id", ondelete="RESTRICT"), nullable=True)
    register_id           = Column(String(50), ForeignKey("cash_registers.id", ondelete="RESTRICT"), nullable=False, index=True)
    shift_id              = Column(String(50), ForeignKey("shifts.id", ondelete="RESTRICT"), nullable=False, index=True)
    user_id               = Column(String(50), ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)
    reason_code           = Column(String(50), nullable=False)
    reason_text           = Column(Text, nullable=False)
    hardware_command_sent = Column(Boolean, nullable=False, default=False, server_default=text("false"))
    supervisor_auth_id    = Column(String(50), ForeignKey("users.id", ondelete="RESTRICT"), nullable=True)
    created_at            = Column(DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc))


class POSParkedCart(BaseEntity):
    """
    F12 Bill Park & Recall cart snapshot in PostgreSQL durability layer.
    Allows high-speed cashier lane clearance with 4-hour automatic expiration window.
    """
    __tablename__ = "pos_parked_carts"

    # R-014 (2026-10-27): Added ForeignKey to branches.id. Previously an unguarded String.
    # Group B — legacy column in pos_parked_carts (NOT NULL in physical table/v1576 migration).
    tenant_id        = Column(String(50), nullable=False)
    branch_id        = Column(String(50), ForeignKey("branches.id", ondelete="RESTRICT"), nullable=False, index=True)
    session_id       = Column(String(100), nullable=False, index=True)
    cashier_id       = Column(String(50), nullable=False, index=True)
    hold_slip_number = Column(String(50), nullable=False, unique=True, index=True)
    customer_id      = Column(String(50), nullable=True)
    customer_name    = Column(String(255), nullable=True)
    customer_phone   = Column(String(50), nullable=True)
    items_count      = Column(Integer, nullable=False, default=0)
    total_amount     = Column(Numeric(15, 2), nullable=False, default=0.00)
    cart_snapshot    = Column(JSONB, nullable=False)
    status           = Column(String(20), nullable=False, default="PARKED")  # PARKED, RECALLED, CANCELLED, EXPIRED
    parked_at        = Column(DateTime(timezone=True), nullable=False)
    expires_at       = Column(DateTime(timezone=True), nullable=False)
    recalled_at      = Column(DateTime(timezone=True), nullable=True)
    recalled_by      = Column(String(50), nullable=True)


class POSShiftDenominationCount(Base):
    """
    Shift-end denomination count breakdown for cashier handover and manager balance sheet.
    """
    __tablename__ = "pos_shift_denomination_counts"

    id                 = Column(String(50), primary_key=True)
    # Group B — stores company_id value (legacy column naming). No FK to companies.
    # Written by services/pos.py as getattr(tenant, "tenant_id") or tenant.company_id.
    tenant_id          = Column(String(50), nullable=False)
    company_id         = Column(String(50), nullable=False)
    shift_id           = Column(String(50), ForeignKey("shifts.id", ondelete="CASCADE"), nullable=False, index=True)
    denomination_value = Column(Numeric(10, 2), nullable=False)
    expected_count     = Column(Integer, nullable=False, default=0)
    actual_count       = Column(Integer, nullable=False, default=0)
    expected_amount    = Column(Numeric(15, 2), nullable=False, default=0.00)
    actual_amount      = Column(Numeric(15, 2), nullable=False, default=0.00)
    variance_amount    = Column(Numeric(15, 2), nullable=False, default=0.00)
    reconciled_by      = Column(String(50), nullable=False)
    reconciled_at      = Column(DateTime(timezone=True), nullable=False)
    notes              = Column(Text, nullable=True)
    created_at         = Column(DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc))
    updated_at         = Column(DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc))
    is_active          = Column(Boolean, nullable=False, default=True)
    is_deleted         = Column(Boolean, nullable=False, default=False)


class StoreBusinessDay(BaseEntity):
    """
    Tracks one logical business day per store branch.

    Lifecycle:  OPEN -> CLOSED -> LOCKED

    Business rules:
    - Only one StoreBusinessDay can be OPEN per branch at a time
      (enforced by partial unique index ix_store_business_days_branch_open).
    - Closing is blocked at API layer if any ApprovalRequest for the branch
      is PENDING.
    - exception_summary_json is a read-only snapshot captured at close time;
      it is not a live query target.
    """
    __tablename__ = "store_business_days"

    business_date = Column(Date(), nullable=False, index=True)
    status        = Column(String(20), nullable=False, default="OPEN")
    # OPEN | CLOSED | LOCKED

    opened_at  = Column(DateTime(timezone=True), nullable=False)
    closed_at  = Column(DateTime(timezone=True), nullable=True)
    locked_at  = Column(DateTime(timezone=True), nullable=True)

    opened_by  = Column(String(100), nullable=True)
    closed_by  = Column(String(100), nullable=True)
    locked_by  = Column(String(100), nullable=True)

    sign_off_notes       = Column(Text, nullable=True)
    exception_summary_json = Column(JSONB, nullable=True)

    shift_assignments = relationship(
        "StoreDayShiftAssignment",
        back_populates="store_day",
        cascade="all, delete-orphan",
    )


class StoreDayShiftAssignment(BaseEntity):
    """
    Links one or more Shifts to a StoreBusinessDay.
    A shift can belong to exactly one business day (uq_shift_day_assignment).
    """
    __tablename__ = "store_day_shift_assignments"

    store_day_id = Column(
        String(50),
        ForeignKey("store_business_days.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    shift_id = Column(
        String(50),
        ForeignKey("shifts.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
        unique=True,   # mirrors uq_shift_day_assignment
    )
    assigned_at = Column(DateTime(timezone=True), nullable=False)
    assigned_by = Column(String(100), nullable=True)

    store_day = relationship("StoreBusinessDay", back_populates="shift_assignments")
    shift     = relationship("Shift")
