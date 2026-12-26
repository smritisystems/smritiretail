"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 3.22.0
Created      : 2026-07-11
Modified     : 2026-08-23  (idempotency_key made mandatory on public financial request schemas)
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
"""

from decimal import Decimal
from datetime import datetime, timezone
from typing import List, Literal, Optional, Dict, Any
from pydantic import AliasChoices, BaseModel, Field, field_validator


class CashRegisterCreate(BaseModel):
    id:                  str = Field(..., max_length=50)
    name:                str = Field(..., min_length=2, max_length=100)
    code:                str = Field(..., min_length=2, max_length=50)
    notes:               Optional[str] = Field(None, max_length=500)
    cashier:             Optional[str] = None
    warehouse_id:        Optional[str] = None
    warehouse:           Optional[str] = None
    max_cash_limit:      Optional[Decimal] = Field(None, ge=Decimal("0.00"))
    alert_threshold_pct: int = Field(85, ge=1, le=100)
    is_center_cash:      bool = False


class CashRegisterResponse(BaseModel):
    id:                  str
    name:                str
    code:                str
    notes:               Optional[str] = None
    is_active:           bool
    created_at:          datetime
    modified_at:         datetime
    total_shifts:        int = 0
    total_sales:         Decimal = Decimal("0.00")
    active_shift_id:     Optional[str] = None
    active_cashier_id:   Optional[str] = None
    active_shift_opened: Optional[datetime] = None
    is_locked:           bool = False
    cashier:             Optional[str] = None
    warehouse_id:        Optional[str] = None
    warehouse:           Optional[str] = None
    max_cash_limit:      Optional[Decimal] = None
    alert_threshold_pct: int = 85
    is_center_cash:      bool = False
    company_id:          Optional[str] = None
    branch_id:           Optional[str] = None
    model_config = {"from_attributes": True}


# ─── POS Profile aliases (frontend POSProfile concept = CashRegister in FastAPI) ─

class POSProfileCreate(BaseModel):
    """Maps the frontend PosProfilesTab create form to CashRegister fields."""
    name:                str = Field(default="Counter 01 - Express Billing", min_length=2, max_length=100)
    code:                Optional[str] = Field(default="REG-01", max_length=50)
    cashier:             Optional[str] = Field(default="EMP001 - John Doe", max_length=100)
    warehouse_id:        Optional[str] = Field(default=None, max_length=50,
                                               description="FK to warehouses.id — preferred over the legacy warehouse text field.")
    warehouse:           Optional[str] = Field(default=None, max_length=100,
                                               description="Legacy warehouse code text — kept for backward compat. Prefer warehouse_id.")
    is_locked:           Optional[bool] = False
    notes:               Optional[str] = Field(default="Default installation POS terminal profile", max_length=500)
    max_cash_limit:      Optional[Decimal] = Field(default=None, ge=Decimal("0.00"))
    alert_threshold_pct: int = Field(default=85, ge=1, le=100)
    is_center_cash:      bool = False


class POSProfileResponse(BaseModel):
    """Frontend-facing view of a CashRegister as a POS Profile."""
    id:                  str
    name:                str
    code:                str
    cashier:             Optional[str] = None
    warehouse_id:        Optional[str] = None  # R-001: governed FK column
    warehouse:           Optional[str] = None  # Legacy text — retained for backward compat
    is_locked:           bool = False
    is_active:           bool = True
    max_cash_limit:      Optional[Decimal] = None
    alert_threshold_pct: int = 85
    is_center_cash:      bool = False
    created_at:          datetime
    modified_at:         datetime
    model_config = {"from_attributes": True}

    @classmethod
    def from_register(cls, reg: Any) -> "POSProfileResponse":
        now = datetime.now(timezone.utc)
        return cls(
            id=reg.id,
            name=reg.name,
            code=reg.code,
            cashier=getattr(reg, "cashier", None),
            warehouse_id=getattr(reg, "warehouse_id", None),  # R-001
            warehouse=getattr(reg, "warehouse", None),
            is_locked=getattr(reg, "is_locked", False),
            is_active=reg.is_active,
            max_cash_limit=getattr(reg, "max_cash_limit", None),
            alert_threshold_pct=int(getattr(reg, "alert_threshold_pct", 85) or 85),
            is_center_cash=bool(getattr(reg, "is_center_cash", False)),
            created_at=reg.created_at or now,
            modified_at=reg.modified_at or now,
        )


class ShiftOpen(BaseModel):
    id:              Optional[str] = Field(None, max_length=50, description="REJECTED if provided. Persistent technical IDs must not be supplied by clients; they are governed and generated server-side by IdentityEngine.")
    register_id:     str = Field(..., max_length=50)
    opening_balance: Decimal = Field(Decimal("0.00"), ge=Decimal("0.00"))

    @field_validator("id")
    @classmethod
    def reject_client_supplied_id(cls, v: Optional[str]) -> Optional[str]:
        if v is not None and v.strip():
            raise ValueError("Persistent technical ID cannot be supplied by client; it is governed and generated server-side by IdentityEngine.")
        return None


class CashDenominationBreakdown(BaseModel):
    notes_2000:  int = Field(0, ge=0)
    notes_500:   int = Field(0, ge=0)
    notes_200:   int = Field(0, ge=0)
    notes_100:   int = Field(0, ge=0)
    notes_50:    int = Field(0, ge=0)
    notes_20:    int = Field(0, ge=0)
    notes_10:    int = Field(0, ge=0)
    notes_5:     int = Field(0, ge=0)
    notes_2:     int = Field(0, ge=0)
    notes_1:     int = Field(0, ge=0)
    coins_total: Decimal = Field(Decimal("0.00"), ge=Decimal("0.00"))

    def calculate_total(self) -> Decimal:
        return (
            Decimal(str(self.notes_2000 * 2000)) +
            Decimal(str(self.notes_500 * 500)) +
            Decimal(str(self.notes_200 * 200)) +
            Decimal(str(self.notes_100 * 100)) +
            Decimal(str(self.notes_50 * 50)) +
            Decimal(str(self.notes_20 * 20)) +
            Decimal(str(self.notes_10 * 10)) +
            Decimal(str(self.notes_5 * 5)) +
            Decimal(str(self.notes_2 * 2)) +
            Decimal(str(self.notes_1 * 1)) +
            self.coins_total
        ).quantize(Decimal("0.01"))


class ShiftCashInRequest(BaseModel):
    """
    Cash In — treasury float injection into the open shift drawer.

    `idempotency_key` is REQUIRED. Callers must generate a stable,
    client-side UUID (or equivalent) before submitting. On a network
    retry, resubmit the same key. Submitting without a key is rejected
    at schema-validation time so that automatic random key generation
    is never silently used as a deduplication substitute.
    """
    amount:            Decimal = Field(..., gt=Decimal("0.00"))
    source_account_id: Optional[str] = Field(None, max_length=50)  # Defaults to 1020 (Bank) or 1010 vault
    reason:            str = Field(..., min_length=3, max_length=255)
    receipt_ref:       Optional[str] = Field(None, max_length=100)
    idempotency_key:   str = Field(..., min_length=8, max_length=100,
                                   description="Stable client-generated key. Resubmit unchanged on retry.")


class ShiftCashDropRequest(BaseModel):
    """
    Cash Drop — mid-shift transfer of surplus cash from drawer to safe/bank.

    `idempotency_key` is REQUIRED. See ShiftCashInRequest for the same
    client-idempotency contract.
    """
    amount:            Decimal = Field(..., gt=Decimal("0.00"))
    target_account_id: Optional[str] = Field(None, max_length=50)  # Defaults to 1020 (Bank) or 1010 vault
    reason:            str = Field(..., min_length=3, max_length=255)
    receipt_ref:       Optional[str] = Field(None, max_length=100)
    idempotency_key:   str = Field(..., min_length=8, max_length=100,
                                   description="Stable client-generated key. Resubmit unchanged on retry.")


class ShiftTillExpenseRequest(BaseModel):
    """
    Till Expense — petty cash payout from drawer for operational expenses.

    `idempotency_key` is REQUIRED. See ShiftCashInRequest for the same
    client-idempotency contract.
    """
    amount:             Decimal = Field(..., gt=Decimal("0.00"))
    expense_account_id: Optional[str] = Field(None, max_length=50)  # Defaults to 5000 (Expenses)
    reason:             str = Field(..., min_length=3, max_length=255)
    receipt_ref:        Optional[str] = Field(None, max_length=100)
    idempotency_key:    str = Field(..., min_length=8, max_length=100,
                                    description="Stable client-generated key. Resubmit unchanged on retry.")


class ShiftCashTransactionResponse(BaseModel):
    id:               str
    shift_id:         str
    transaction_type: str
    event_subtype:    Optional[str] = None
    from_register_id: Optional[str] = None
    to_register_id:   Optional[str] = None
    amount:           Decimal
    account_id:       Optional[str] = None
    reason:           str
    performed_by:     str
    gl_voucher_id:    Optional[str] = None
    gl_voucher_no:    Optional[str] = None
    receipt_ref:      Optional[str] = None
    idempotency_key:  Optional[str] = None
    created_at:       datetime
    model_config = {"from_attributes": True}


class ShiftClose(BaseModel):
    closing_balance: Optional[Decimal] = Field(None, ge=Decimal("0.00"))
    actual_card_counted: Optional[Decimal] = Field(None, ge=Decimal("0.00"))
    actual_upi_counted: Optional[Decimal] = Field(None, ge=Decimal("0.00"))
    denominations:   Optional[CashDenominationBreakdown] = None
    closing_notes:   Optional[str] = Field(
        None,
        max_length=500,
        description="Required when the cash, card, or UPI closeout has a non-zero variance.",
    )
    idempotency_key: Optional[str] = Field(None, max_length=100)


class ShiftResponse(BaseModel):
    id:                  str
    identity_code:       Optional[str] = None
    register_id:         str
    cashier_id:          str
    status:              str
    opened_at:           datetime
    closed_at:           Optional[datetime] = None
    opening_balance:     Decimal
    cash_sales_total:    Decimal
    card_sales_total:    Decimal
    upi_sales_total:     Decimal
    total_sales:         Decimal
    total_invoices:      str
    cash_drops_total:    Decimal = Decimal("0.00")
    till_expenses_total: Decimal = Decimal("0.00")
    cash_in_total:       Decimal = Decimal("0.00")
    closing_balance:     Optional[Decimal] = None
    expected_cash:       Optional[Decimal] = None
    variance:            Optional[Decimal] = None
    actual_card_counted: Optional[Decimal] = None
    card_variance:       Optional[Decimal] = None
    actual_upi_counted:  Optional[Decimal] = None
    upi_variance:        Optional[Decimal] = None
    denominations:       Optional[Dict[str, Any]] = None
    closing_notes:       Optional[str] = None
    company_id:          Optional[str] = None
    branch_id:           Optional[str] = None
    model_config = {"from_attributes": True}


class POSZReportResponse(BaseModel):
    shift_id:            str
    register_id:         str
    cashier_id:          str
    status:              str
    opened_at:           datetime
    closed_at:           Optional[datetime] = None
    opening_balance:     Decimal
    cash_sales_total:    Decimal
    card_sales_total:    Decimal
    upi_sales_total:     Decimal
    total_sales:         Decimal
    total_invoices:      int
    tax_total:           Decimal = Decimal("0.00")
    discount_total:      Decimal = Decimal("0.00")
    cash_drops_total:    Decimal = Decimal("0.00")
    till_expenses_total: Decimal = Decimal("0.00")
    cash_in_total:       Decimal = Decimal("0.00")
    expected_cash:       Decimal
    closing_balance:     Decimal
    variance:            Decimal
    actual_card_counted: Optional[Decimal] = None
    card_variance:       Optional[Decimal] = None
    actual_upi_counted:  Optional[Decimal] = None
    upi_variance:        Optional[Decimal] = None
    denominations:       Optional[Dict[str, Any]] = None
    closing_notes:       Optional[str] = None
    gl_voucher_id:       Optional[str] = None
    gl_voucher_no:       Optional[str] = None
    company_id:          Optional[str] = None
    branch_id:           Optional[str] = None
    cash_movements:      Optional[List[ShiftCashTransactionResponse]] = None
    model_config = {"from_attributes": True}



# ─────────────────────────── POS Checkout ───────────────────────────


class POSCheckoutItem(BaseModel):
    """
    A single line item in a POS sale.
    Mirrors the SalesInvoiceItem shape so the same stock-deduction
    logic in POSService can be reused without conversion.
    """
    product_id: str
    variant_id: Optional[str] = None
    code:       str
    name:       str
    quantity:   Decimal           = Field(..., gt=Decimal("0.00"))
    price:      Decimal           = Field(..., ge=Decimal("0.00"))
    hsn_code:   Optional[str]     = None
    gst_rate:   Decimal           = Field(Decimal("0.00"), ge=Decimal("0.00"))
    mrp:        Optional[Decimal] = Field(None, ge=Decimal("0.00"))
    category:   Optional[str] = None
    brand:      Optional[str] = None
    is_tax_inclusive: Optional[bool] = None
    salesperson_id:   Optional[str] = None
    salesperson_code: Optional[str] = None
    salesperson_name: Optional[str] = None
    batch_id:         Optional[str] = None
    serial_id:        Optional[str] = None
    warehouse_location_id: Optional[str] = None
    customer_po_line_id:   Optional[str] = None
    source_line_type:      Optional[str] = None
    source_line_id:        Optional[str] = None


class POSTenderItem(BaseModel):
    """
    Individual payment tender in a multi-tender or split POS checkout.
    """
    tender_type:  str               = Field(..., description="CASH, CARD, UPI, CREDIT, WALLET, STORE_CREDIT, CREDIT_NOTE, LOYALTY, LOYALTY_POINTS")
    amount:       Decimal           = Field(..., gt=Decimal("0.00"), description="Tender amount")
    reference_no: Optional[str]     = Field(None, max_length=100, description="Card last 4, UPI UTR, or voucher reference")
    notes:        Optional[str]     = Field(None, max_length=255, description="Tender remarks or notes")


class CustomerWalletBalanceResponse(BaseModel):
    """
    Authoritative customer store credit / wallet balance for POS cashier terminal.
    """
    customer_id:              str
    customer_name:            Optional[str] = None
    available_wallet_balance: Decimal       = Decimal("0.00")
    total_credit_issued:      Decimal       = Decimal("0.00")
    total_wallet_redeemed:    Decimal       = Decimal("0.00")
    credit_limit:             Optional[Decimal] = None
    current_outstanding:      Optional[Decimal] = None
    model_config = {"from_attributes": True}


class CustomerLoyaltyBalanceResponse(BaseModel):
    """
    Authoritative customer loyalty points balance and monetary value for POS cashier terminal.
    """
    customer_id:              str
    customer_name:            Optional[str] = None
    is_enrolled:              bool          = False
    member_id:                Optional[str] = None
    card_number:              Optional[str] = None
    current_points_balance:   Decimal       = Decimal("0.00")
    redemption_ratio:         Decimal       = Decimal("1.00")
    available_monetary_value: Decimal       = Decimal("0.00")
    total_points_earned:      Decimal       = Decimal("0.00")
    total_points_redeemed:    Decimal       = Decimal("0.00")
    model_config = {"from_attributes": True}


class POSCheckoutRequest(BaseModel):
    """
    Full POS checkout payload.

    invoice_no is the client-generated document number and also acts as
    the idempotency key — submitting the same invoice_no twice returns
    the existing record without creating a duplicate or deducting stock again.
    """
    invoice_no:           str
    shift_id:             str
    items:                List[POSCheckoutItem] = Field(..., min_length=1)
    payment_mode:         str                  = "CASH"   # CASH | CARD | UPI | CREDIT | SPLIT
    grand_total:          Decimal                          # client display total; server re-computes
    customer_id:          Optional[str]        = None
    customer_name:        Optional[str]        = None
    tenders:              Optional[List[POSTenderItem]] = None  # Multi-tender / split payment list
    billing_location_id:  Optional[str]        = None
    billing_store_code:   Optional[str]        = None
    billing_address:      Optional[str]        = None
    delivery_location_id: Optional[str]        = None
    delivery_store_code:  Optional[str]        = None
    delivery_gstin:       Optional[str]        = None
    delivery_location_snapshot: Optional[Dict[str, Any]] = None
    shipping_address:     Optional[str]        = None
    place_of_supply_code: Optional[str]        = None
    bill_discount_val:    Optional[Decimal]    = None
    bill_discount_type:   Optional[str]        = None     # "percent" | "flat"
    loyalty_redeem_points: Optional[int]       = None
    promotion_campaign_id: Optional[str] = None
    promotion_coupon_code: Optional[str] = None
    promotion_coupon_id: Optional[str] = None
    customer_po_id:       Optional[str] = None
    customer_po_reference: Optional[str] = None
    sales_channel:        Optional[str] = None
    source_document_type: Optional[str] = None
    source_document_id:   Optional[str] = None
    warehouse_id:         Optional[str] = Field(None, max_length=50, validation_alias=AliasChoices("warehouse_id", "warehouseId"))
    dispatch_from_location_id: Optional[str] = Field(
        None,
        max_length=50,
        validation_alias=AliasChoices("dispatch_from_location_id", "dispatchFromLocationId"),
    )


class POSCheckoutResponse(BaseModel):
    """
    Returned after every successful checkout call.
    cached=True means the invoice_no was already in the database —
    idempotency path, no stock was deducted a second time.
    """
    success:        bool
    cached:         bool    = False
    invoice_no:     str
    invoice_id:     str
    grand_total:    Decimal
    tax_total:      Decimal
    payment_mode:   str
    shift_id:       Optional[str] = None
    paid_amount:    Optional[Decimal] = None
    balance_amount: Optional[Decimal] = None
    change_amount:  Optional[Decimal] = None
    model_config = {"from_attributes": True}


# ─────────────────────────── Track 1B: Till Accountability ───────────────────────────


class OpenDrawerRequest(BaseModel):
    """Audited no-sale cash drawer kick request."""
    register_id:           str = Field(..., min_length=1, max_length=50)
    shift_id:              Optional[str] = Field(None, max_length=50)
    reason_code:           str = Field(..., min_length=1, max_length=50)
    reason_text:           str = Field(..., min_length=1, max_length=500)
    hardware_command_sent: bool = True
    supervisor_auth_token: Optional[str] = None

    @field_validator("reason_code", "reason_text")
    @classmethod
    def reject_blank_reason(cls, v: str) -> str:
        clean = (v or "").strip()
        if not clean:
            raise ValueError("Reason code and description cannot be blank.")
        return clean


class OpenDrawerResponse(BaseModel):
    event_id:              str
    register_id:           str
    shift_id:              str
    user_id:               str
    reason_code:           str
    reason_text:           str
    hardware_command_sent: bool
    supervisor_auth_id:    Optional[str] = None
    escpos_pulse_base64:   str
    escpos_pulse_hex:      str
    created_at:            datetime


class DenominationMatrixEntry(BaseModel):
    face_value: Decimal = Field(..., gt=Decimal("0.00"))
    count:      int = Field(..., ge=0)


class CashLiftRequest(BaseModel):
    """Safe Cash Lift or Inter-Till Cash Transfer with strict denomination reconciliation."""
    amount:              Decimal = Field(..., gt=Decimal("0.00"))
    destination_type:    Literal["CENTER_CASH", "INTER_TILL"] = "CENTER_CASH"
    to_register_id:      Optional[str] = Field(None, max_length=50)
    reason:              str = Field(..., min_length=3, max_length=255)
    receipt_ref:         Optional[str] = Field(None, max_length=100)
    idempotency_key:     str = Field(..., min_length=8, max_length=100)
    denominations:       List[DenominationMatrixEntry] = Field(..., min_length=1)


class CashLimitStatusResponse(BaseModel):
    shift_id:            str
    register_id:         str
    register_name:       Optional[str] = None
    current_cash:        Decimal
    max_cash_limit:      Optional[Decimal] = None
    alert_threshold_pct: int
    utilization_pct:     float
    status:              Literal["OK", "WARNING", "EXCEEDED"]


class CashLiftResponse(BaseModel):
    source_transaction:      ShiftCashTransactionResponse
    destination_transaction: Optional[ShiftCashTransactionResponse] = None
    destination_shift_id:    Optional[str] = None
    cash_limit_status:       CashLimitStatusResponse


class TillEventListItem(BaseModel):
    event_id:        str
    receipt_type:    Literal["OPENING_FLOAT", "CASH_LIFT", "TILL_TRANSFER", "CASH_IN", "CASH_DROP", "TILL_EXPENSE", "RECONCILIATION"]
    shift_id:        str
    register_id:     str
    register_name:   Optional[str] = None
    amount:          Decimal
    reason:          str
    performed_by:    str
    gl_voucher_no:   Optional[str] = None
    created_at:      datetime


class TillEventReceiptResponse(BaseModel):
    event_id:                str
    receipt_type:            str
    slip_number:             str
    date_time:               datetime
    register_id:             str
    register_name:           Optional[str] = None
    shift_id:                str
    cashier_id:              str
    amount:                  Decimal
    from_register_id:        Optional[str] = None
    to_register_id:          Optional[str] = None
    reason:                  str
    gl_voucher_no:           Optional[str] = None
    denomination_breakdown:  Optional[Any] = None
    thermal_lines:           List[str]

