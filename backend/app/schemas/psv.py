"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 6.16.0
Created      : 2026-08-25
Modified     : 2026-10-16
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Internal
"""

import uuid
from typing import List, Optional, Dict, Any, Union, Literal
from decimal import Decimal
from datetime import date, datetime
from pydantic import BaseModel, Field, ConfigDict, field_validator, model_validator


class PSVSkuTrackingResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: Union[str, int]
    party_id: str
    sku: str
    invoiced_qty: int = 0
    confirmed_sold_qty: int = 0
    returned_qty: int = 0
    product_name: Optional[str] = None
    current_balance: Optional[Decimal] = None
    billed_qty: Optional[Decimal] = None
    received_qty: Optional[Decimal] = None
    sold_qty: Optional[Decimal] = None
    returned_stock_qty: Optional[Decimal] = None
    transferred_qty: Optional[Decimal] = None
    style_code: Optional[str] = None
    color: Optional[str] = None
    size: Optional[str] = None
    category: Optional[str] = None


class PSVPartyResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    company_id: Optional[str] = None
    host_customer_id: Optional[str] = None
    delivery_location_id: Optional[str] = None
    store_code: Optional[str] = None
    store_name_snapshot: Optional[str] = None
    city: Optional[str] = None
    state: Optional[str] = None
    stock_model: str = "OUTRIGHT_SALE"
    name: str
    location: str
    stock_count: int = 0
    sell_through: Decimal = Decimal("0.00")
    weeks_of_cover: Decimal = Decimal("0.00")
    capital_locked: Decimal = Decimal("0.00")
    # CamelCase compatibility fields for frontend UI
    stockCount: int = 0
    sellThrough: float = 0.0
    weeksOfCover: float = 0.0
    capitalLocked: float = 0.0
    status: str = "Healthy"
    sku_tracking: List[PSVSkuTrackingResponse] = Field(default_factory=list)
    # history: computed time-series for velocity chart (populated by GET /parties)
    # shape: [{"date": "YYYY-MM-DD", "stock": int, "sales": int}]
    history: List[Dict[str, Any]] = Field(default_factory=list)


class PSVEventProjectionReq(BaseModel):
    source_event_id: str = Field(..., description="Unique idempotency ULID from source domain")
    correlation_id: Optional[str] = None
    causation_id: Optional[str] = None
    event_schema_version: str = "1.0"
    company_code: str
    source_database: str = "smriti001"
    source_document_type: str
    source_document_id: str
    source_document_line_id: Optional[str] = None
    psv_party_id: str
    host_customer_id: Optional[str] = None
    delivery_location_id: Optional[str] = None
    store_code_snapshot: Optional[str] = None
    invoice_id: Optional[str] = None
    invoice_line_id: Optional[str] = None
    staff_placement_id: Optional[str] = None
    approval_status: str = "APPROVED"
    reported_by: Optional[str] = None
    approval_reason: Optional[str] = None
    destination_type: str = "RETAIL_STORE"
    destination_id: Optional[str] = None
    psv_store_id: Optional[str] = None
    sku: str
    movement_type: str
    quantity: Decimal
    source_event_created_at: datetime
    event_date: Optional[datetime] = None


class PSVVisibilityPolicyCreateReq(BaseModel):
    policy_code: str
    name: str
    allowed_sku_patterns: List[str] = Field(default_factory=list)
    allowed_brands: List[str] = Field(default_factory=list)
    allowed_principal_ids: List[str] = Field(default_factory=list)
    allowed_visibility_groups: List[str] = Field(default_factory=list)
    mask_cost_and_margin: bool = True
    max_lookback_days: int = 90


class PSVPartyScopeCreateReq(BaseModel):
    party_id: str
    policy_code: str
    allowed_branch_ids: List[str] = Field(default_factory=list)
    allowed_categories: List[str] = Field(default_factory=list)
    allowed_brands: List[str] = Field(default_factory=list)
    allowed_principal_ids: List[str] = Field(default_factory=list)
    allowed_visibility_groups: List[str] = Field(default_factory=list)
    mask_cost_and_margin: bool = True


class PSVScopedBalanceItem(BaseModel):
    sku: str
    billed_qty: Decimal
    received_qty: Decimal
    sold_qty: Decimal
    returned_qty: Decimal
    current_balance: Decimal
    store_code: Optional[str] = None
    reconciliation_status: str = "AUTO_MATCHED"
    stock_status: str = "IN_STOCK"
    status: str = "SYNCHRONIZED"


class PSVScopedVisibilityResponse(BaseModel):
    party_id: str
    company_code: str
    is_scoped: bool = True
    policy_applied: Optional[str] = None
    balances: List[PSVScopedBalanceItem] = Field(default_factory=list)
    total_projected_units: Decimal = Decimal("0.0000")
    total_skus_tracked: int = 0
    non_authoritative_warning: str = "PSV is a non-authoritative projected visibility ledger and does not represent physical audit truth."


class PSVStoreResolutionReq(BaseModel):
    delivery_location_id: str = Field(..., max_length=50, description="Canonical Customer Delivery Location ID")
    customer_id: Optional[str] = Field(None, max_length=50, description="Optional host customer ID for cross-validation")


class PSVStoreResolutionResp(BaseModel):
    psv_party_id: str
    store_code: str
    delivery_location_id: str
    host_customer_id: str
    company_id: str
    name: str
    location: str
    stock_model: str = "OUTRIGHT_SALE"
    is_newly_created: bool
    status: str = "Healthy"


class PSVQuantityReconciliationItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    invoice_id: str
    invoice_no: str
    invoice_date: Optional[str] = None
    party_id: str
    party_name: str
    store_code: Optional[str] = None
    delivery_location_id: Optional[str] = None
    invoice_line_id: str
    sku: str
    barcodes: List[str] = Field(default_factory=list)
    product_name: str
    style_code: Optional[str] = None
    vendor_code: Optional[str] = None
    color: Optional[str] = None
    size: Optional[str] = None
    mrp: Optional[Decimal] = None
    unit_price: Optional[Decimal] = None
    gst_rate: Optional[Decimal] = None
    tax_amount: Optional[Decimal] = None
    taxable_value: Optional[Decimal] = None
    total_amount: Optional[Decimal] = None
    document_qty: Decimal = Decimal("0.0000")
    received_qty: Decimal = Decimal("0.0000")
    counted_qty: Decimal = Decimal("0.0000")
    pending_approval_qty: Decimal = Decimal("0.0000")
    approved_qty: Decimal = Decimal("0.0000")
    short_qty: Decimal = Decimal("0.0000")
    excess_qty: Decimal = Decimal("0.0000")
    rejected_qty: Decimal = Decimal("0.0000")
    reconciliation_status: str = "READY_FOR_RECEIVING"
    workflow_status: str = "Ready for Receiving"
    events_count: int = 0
    pending_event_ids: List[str] = Field(default_factory=list)
    pending_receipt_ids: List[str] = Field(default_factory=list)


class PSVQuantityReconciliationSummary(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    total_items: int = 0
    total_document_qty: Decimal = Decimal("0.0000")
    total_received_qty: Decimal = Decimal("0.0000")
    total_counted_qty: Decimal = Decimal("0.0000")
    total_pending_approval_qty: Decimal = Decimal("0.0000")
    total_approved_qty: Decimal = Decimal("0.0000")
    total_short_qty: Decimal = Decimal("0.0000")
    total_excess_qty: Decimal = Decimal("0.0000")
    total_rejected_qty: Decimal = Decimal("0.0000")
    reconciled_count: int = 0
    discrepancy_count: int = 0
    pending_approval_count: int = 0


class PSVInvoiceReconciliationPage(BaseModel):
    total_invoices: int
    invoice_offset: int
    invoice_limit: int
    invoice_count: int
    has_more: bool


class PSVQuantityReconciliationResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    summary: PSVQuantityReconciliationSummary
    items: List[PSVQuantityReconciliationItem] = Field(default_factory=list)
    pagination: Optional[PSVInvoiceReconciliationPage] = None
    require_barcode_scan: bool = False


class PSVReceiptLineRecord(BaseModel):
    invoice_line_id: str
    sku: str
    product_name: str
    style_code: Optional[str] = None
    color: Optional[str] = None
    size: Optional[str] = None
    expected_qty: Decimal
    good_qty: Decimal
    damaged_qty: Decimal
    counted_qty: Decimal
    short_qty: Decimal
    excess_qty: Decimal
    damaged_reason: Optional[str] = None
    scanned_barcode_counts: Dict[str, int] = Field(default_factory=dict)
    prefilled_barcode_counts: Dict[str, int] = Field(default_factory=dict)


class PSVReceiptRecord(BaseModel):
    receipt_id: str
    receipt_number: str
    invoice_id: str
    invoice_no: str
    party_id: str
    party_name: str
    receipt_reference: Optional[str] = None
    status: Literal["AWAITING_APPROVAL", "APPROVED", "RETURNED"]
    remarks: Optional[str] = None
    submitted_by: str
    submitted_at: datetime
    reviewed_by: Optional[str] = None
    reviewed_at: Optional[datetime] = None
    review_remarks: Optional[str] = None
    revision_of_receipt_id: Optional[str] = None
    expected_qty: Decimal = Decimal("0.0000")
    good_qty: Decimal = Decimal("0.0000")
    damaged_qty: Decimal = Decimal("0.0000")
    counted_qty: Decimal = Decimal("0.0000")
    short_qty: Decimal = Decimal("0.0000")
    excess_qty: Decimal = Decimal("0.0000")
    lines: List[PSVReceiptLineRecord] = Field(default_factory=list)


class PSVPartnerSalesReportInputLine(BaseModel):
    barcode: str = Field(..., min_length=1, max_length=100)
    quantity: Decimal = Field(..., gt=Decimal("0"), max_digits=12, decimal_places=4)
    reported_sales_amount: Decimal = Field(..., ge=Decimal("0"), max_digits=15, decimal_places=2)


class PSVPartnerSalesReportCreateReq(BaseModel):
    party_id: str = Field(..., min_length=1, max_length=50)
    period_start: date
    period_end: date
    rows: List[PSVPartnerSalesReportInputLine] = Field(..., min_length=1, max_length=5000)
    revision_of_report_id: Optional[str] = Field(None, max_length=50)


class PSVPartnerSalesReportPreviewLine(BaseModel):
    barcode: str
    quantity: Decimal
    reported_sales_amount: Decimal
    source_row_count: int
    resolution_status: Literal["MATCHED", "UNMATCHED", "AMBIGUOUS"]
    sku: Optional[str] = None
    product_name: Optional[str] = None
    available_qty: Decimal = Decimal("0.0000")
    stock_warning: bool = False


class PSVPartnerSalesReportPreviewResponse(BaseModel):
    party_id: str
    period_start: date
    period_end: date
    lines: List[PSVPartnerSalesReportPreviewLine] = Field(default_factory=list)
    total_quantity: Decimal = Decimal("0.0000")
    total_reported_sales_amount: Decimal = Decimal("0.00")
    is_duplicate: bool = False
    duplicate_report_id: Optional[str] = None
    period_conflict_report_id: Optional[str] = None
    can_submit: bool = False


class PSVPartnerSalesReportLineRecord(BaseModel):
    line_id: str
    barcode: str
    sku: str
    product_name_snapshot: str
    quantity: Decimal
    reported_sales_amount: Decimal
    source_row_count: int


class PSVPartnerSalesReportRecord(BaseModel):
    report_id: str
    party_id: str
    party_name: str
    period_start: date
    period_end: date
    status: Literal["AWAITING_APPROVAL", "APPROVED", "RETURNED"]
    revision_no: int
    revision_of_report_id: Optional[str] = None
    submitted_by: str
    submitted_at: datetime
    reviewed_by: Optional[str] = None
    reviewed_at: Optional[datetime] = None
    review_remarks: Optional[str] = None
    total_quantity: Decimal = Decimal("0.0000")
    total_reported_sales_amount: Decimal = Decimal("0.00")
    lines: List[PSVPartnerSalesReportLineRecord] = Field(default_factory=list)


class PSVPartnerSalesReportListResponse(BaseModel):
    items: List[PSVPartnerSalesReportRecord] = Field(default_factory=list)
    total: int = 0
    limit: int = 50
    offset: int = 0


class PSVDailySaleLineReq(BaseModel):
    barcode: Optional[str] = Field(None, max_length=100)
    sku: Optional[str] = Field(None, max_length=100)
    sold_qty: Decimal = Field(..., gt=Decimal("0"), max_digits=12, decimal_places=4)
    sales_amount: Decimal = Field(..., ge=Decimal("0"), max_digits=15, decimal_places=2)

    @model_validator(mode="after")
    def require_item_identifier(self):
        if not (self.barcode or self.sku):
            raise ValueError("A barcode or SKU is required for every sale line.")
        return self


class PSVDailySaleReq(BaseModel):
    party_id: str = Field(..., min_length=1, max_length=50)
    sale_date: date
    pos_bill_number: Optional[str] = Field(None, max_length=50)
    client_idempotency_key: str = Field(..., min_length=16, max_length=100)
    lines: List[PSVDailySaleLineReq] = Field(..., min_length=1, max_length=500)


class PSVDailySaleWarning(BaseModel):
    sku: str
    sold_qty: Decimal
    on_hand_qty: Decimal
    oversold_qty: Decimal


class PSVDailySaleResp(BaseModel):
    sale_id: str
    party_id: str
    pos_bill_number: Optional[str] = None
    sold_units: Decimal
    sales_amount: Decimal
    event_ids: List[str] = Field(default_factory=list)
    over_sell_warnings: List[PSVDailySaleWarning] = Field(default_factory=list)
    idempotent_replay: bool = False


class PSVFloorVariant(BaseModel):
    product_id: str
    sku: str
    barcode: Optional[str] = None
    product_name: str
    style_code: Optional[str] = None
    color: Optional[str] = None
    size: Optional[str] = None
    mrp: Decimal = Decimal("0.00")
    on_hand_qty: Decimal = Decimal("0.0000")
    total_pan_india_qty: Decimal = Decimal("0.0000")


class PSVFloorLocation(BaseModel):
    party_id: Optional[str] = None
    location_id: Optional[str] = None
    location_type: Literal["PARTNER_STORE", "WAREHOUSE"] = "PARTNER_STORE"
    name: str
    code: Optional[str] = None
    city: Optional[str] = None
    state: Optional[str] = None
    available_qty: Decimal = Decimal("0.0000")
    in_transit_qty: Decimal = Decimal("0.0000")
    mrp: Decimal = Decimal("0.00")


class PSVStockLookupResponse(BaseModel):
    own_party_id: Optional[str] = None
    own_store: Optional[PSVFloorLocation] = None
    query: Optional[str] = None
    product_name: Optional[str] = None
    style_code: Optional[str] = None
    selected_variant: Optional[PSVFloorVariant] = None
    variants: List[PSVFloorVariant] = Field(default_factory=list)
    variant_matrix: List[PSVFloorVariant] = Field(default_factory=list)
    locations: List[PSVFloorLocation] = Field(default_factory=list)
    total_pan_india_qty: Decimal = Decimal("0.0000")
    location_count: int = 0
    same_city_count: int = 0


class PSVDailySaleCloseReq(BaseModel):
    party_id: str = Field(..., min_length=1, max_length=50)
    close_date: date
    client_idempotency_key: str = Field(..., min_length=16, max_length=100)
    open_draft_count: int = Field(0, ge=0, le=100)
    close_as_nil_sales_day: bool = False
    remarks: Optional[str] = Field(None, max_length=1000)


class PSVDailySaleCloseResp(BaseModel):
    close_id: str
    party_id: str
    close_date: date
    finalized_bills: int
    sold_units: Decimal
    net_billed_sales: Decimal
    commission_earned: Decimal
    opening_stock: Decimal
    closing_stock: Decimal
    close_as_nil_sales_day: bool
    remarks: Optional[str] = None
    idempotent_replay: bool = False


class PSVCommissionPayoutReq(BaseModel):
    party_id: str = Field(..., min_length=1, max_length=50)
    staff_user_id: str = Field(..., min_length=1, max_length=50)
    amount: Optional[Decimal] = Field(None, gt=Decimal("0"), max_digits=15, decimal_places=2)
    payment_mode: Literal["CASH", "UPI", "BANK_TRANSFER", "CHEQUE"] = "CASH"
    client_idempotency_key: str = Field(..., min_length=16, max_length=100)
    notes: Optional[str] = Field(None, max_length=500)


class PSVCommissionPayoutRecord(BaseModel):
    payout_id: str
    amount: Decimal
    payment_mode: str
    paid_at: datetime
    notes: Optional[str] = None


class PSVCommissionStaffSummary(BaseModel):
    staff_user_id: str
    staff_name: str
    today_earned: Decimal = Decimal("0.00")
    mtd_cycle_earned: Decimal = Decimal("0.00")
    already_paid_out: Decimal = Decimal("0.00")
    balance_payable: Decimal = Decimal("0.00")
    payout_history: List[PSVCommissionPayoutRecord] = Field(default_factory=list)


class PSVCommissionSummaryResponse(BaseModel):
    party_id: Optional[str] = None
    staff: List[PSVCommissionStaffSummary] = Field(default_factory=list)


class PSVFloorLedgerEvent(BaseModel):
    event_id: str
    movement_type: str
    source_document_type: str
    source_document_id: str
    event_date: datetime
    sku: str
    quantity: Decimal
    approval_reason: Optional[str] = None


class PSVReceiptListResponse(BaseModel):
    items: List[PSVReceiptRecord] = Field(default_factory=list)
    total: int = 0
    limit: int = 50
    offset: int = 0


class PSVReceiptActionReq(BaseModel):
    remarks: Optional[str] = Field(None, max_length=1000)


class PSVReceiveInvoiceLineReq(BaseModel):
    invoice_line_id: Optional[str] = None
    sku: Optional[str] = Field(
        None,
        description="Must exactly match the invoice item SKU when no registered barcode is available.",
    )
    style_code: Optional[str] = None
    color: Optional[str] = None
    size: Optional[str] = None
    received_qty: Decimal = Field(default=Decimal("0.0000"), ge=Decimal("0.0000"))
    rejected_qty: Decimal = Field(default=Decimal("0.0000"), ge=Decimal("0.0000"))
    rejection_reason: Optional[str] = None
    scanned_barcode_counts: Dict[str, int] = Field(
        default_factory=dict,
        description="Physical barcode scans; scan and prefilled counts together must match received plus rejected quantity.",
    )
    prefilled_barcode_counts: Dict[str, int] = Field(
        default_factory=dict,
        description="Receiver-confirmed registered barcode prefill, distinct from physical scan evidence.",
    )

    @field_validator("scanned_barcode_counts")
    @classmethod
    def validate_scanned_barcode_counts(cls, value: Dict[str, int]) -> Dict[str, int]:
        if any(not barcode.strip() or count < 1 for barcode, count in value.items()):
            raise ValueError("Scanned barcodes must be non-empty and have a positive scan count.")
        return value

    @field_validator("prefilled_barcode_counts")
    @classmethod
    def validate_prefilled_barcode_counts(cls, value: Dict[str, int]) -> Dict[str, int]:
        if any(not barcode.strip() or count < 1 for barcode, count in value.items()):
            raise ValueError("Prefilled barcodes must be non-empty and have a positive count.")
        return value


class PSVReceiveInvoiceReq(BaseModel):
    invoice_id: str
    client_idempotency_key: str = Field(
        default_factory=lambda: f"psv-{uuid.uuid4().hex}",
        min_length=16,
        max_length=100,
    )
    party_id: Optional[str] = None
    revision_of_receipt_id: Optional[str] = None
    receipt_reference: Optional[str] = None
    receipt_date: Optional[datetime] = None
    remarks: Optional[str] = Field(None, max_length=1000, description="Receiving notes retained in the receipt event audit reason.")
    auto_approve: bool = False
    items: List[PSVReceiveInvoiceLineReq]


class PSVReceiveInvoiceResp(BaseModel):
    status: str
    invoice_id: str
    party_id: str
    receipt_id: Optional[str] = None
    receipt_number: Optional[str] = None
    events_created: int
    approved_count: int
    pending_count: int
    event_ids: List[str] = Field(default_factory=list)
