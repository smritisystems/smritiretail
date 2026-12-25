"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 6.70.0
Created      : 2026-09-08
Modified     : 2026-10-17
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Canonical Sales Posting Contract Schema (Phase 2C Step 1)
"""

from decimal import Decimal
from datetime import date, datetime
from typing import List, Optional, Dict, Any, Literal
from pydantic import BaseModel, Field, ConfigDict


class CanonicalPostingContext(BaseModel):
    """
    Immutable operational context supplied by POS, B2B, or order ingress adapters.
    """
    model_config = ConfigDict(frozen=True, from_attributes=True)

    company_id: str = Field(..., description="Tenant Company ID")
    branch_id: str = Field(..., description="Branch or Store ID")
    warehouse_id: Optional[str] = Field(None, description="Fulfillment Warehouse ID")
    dispatch_from_location_id: Optional[str] = Field(None, description="Physical Dispatch / Godown Location ID")
    shift_id: Optional[str] = Field(None, description="POS Shift ID (mandatory for POS_RETAIL)")
    cashier_id: Optional[str] = Field(None, description="Operating Cashier / Operator User ID")
    terminal_id: Optional[str] = Field(None, description="Physical Counter / Terminal Identifier")
    counter_id: Optional[str] = Field(None, description="Counter register identifier")
    idempotency_key: Optional[str] = Field(None, min_length=1, max_length=128, description="Mandatory idempotency key for transactions; optional for previews")
    client_invoice_no: Optional[str] = Field(None, description="Offline or client-generated invoice number")
    source_channel: str = Field("POS_RETAIL", description="POS_RETAIL, B2B_WHOLESALE, CUSTOMER_PO, SALES_ORDER, ECOMMERCE")
    sales_channel: Optional[str] = Field(None, description="Operational sales channel: MODERN_TRADE, GENERAL_TRADE, B2B_WHOLESALE, POS_RETAIL, ECOMMERCE")
    allow_negative_stock: bool = Field(
        False,
        description="DEPRECATED / NON-AUTHORITATIVE: Ignored for authorization. Negative stock permission is governed authoritatively by server-side SystemParameterService (SMRITI.STOCK.ALLOW_NEGATIVE_STOCK)."
    )
    supervisor_override_code: Optional[str] = Field(None, description="Supervisor authorization code for price/credit override")
    price_book_code: Optional[str] = Field(None, description="Optional Price Book code applied to transaction")
    customer_tier_code: Optional[str] = Field(None, description="Optional Customer tier code applied to transaction")
    # ── Billing Price Level Override ────────────────────────────────────────
    # Requested by cashier to override the company's default price level.
    # Accepted values: MRP | SELLING_PRICE | WHOLESALE_PRICE | PRICE_BOOK
    # Honoured ONLY when billing configuration cashier_price_override != DISABLED.
    # For AUTHORIZED_ONLY: a valid supervisor_override_code must also be present.
    # Omitting this field (None) falls back silently to company/customer policy.
    cashier_price_level_override: Optional[Literal[
        "MRP", "SELLING_PRICE", "WHOLESALE_PRICE", "PRICE_BOOK"
    ]] = Field(
        None,
        description="Cashier-requested price level override. Governed by billing profile cashier_price_override policy."
    )
    posting_date: Optional[datetime] = Field(
        None,
        description="Authoritative transaction timestamp for temporal pricing, price book validity, and offline/backdated billing. Defaults to server UTC now if omitted."
    )



class CanonicalPostingLineItem(BaseModel):
    """
    Line item input before canonical tax and inventory resolution.
    """
    model_config = ConfigDict(frozen=True, from_attributes=True)

    code: str = Field(..., description="Barcode, SKU, or legacy product code")
    quantity: Decimal = Field(..., description="Quantity to bill")
    unit_price: Decimal = Field(..., description="Gross selling price or base rate")
    name: Optional[str] = Field(None, description="Item / Variant display name")
    variant_id: Optional[str] = Field(None, description="Canonical item_variants.id")
    product_id: Optional[str] = Field(None, description="Legacy products.id")
    item_id: Optional[str] = Field(None, description="Canonical items.id")
    batch_no: Optional[str] = Field(None, description="Batch number (if batch tracking or manual assignment)")
    gst_rate: Optional[Decimal] = Field(None, description="Statutory GST slab percentage (e.g. 5.0, 12.0, 18.0)")
    hsn_code: Optional[str] = Field(None, description="Statutory HSN / SAC Code")
    disc_pct: Decimal = Field(Decimal("0.00"), ge=Decimal("0.00"), le=Decimal("100.00"), description="Line discount percentage")
    disc_amt: Decimal = Field(Decimal("0.00"), ge=Decimal("0.00"), description="Line discount fixed amount")
    is_tax_inclusive: Optional[bool] = Field(None, description="True=MRP inclusive; False=Base exclusive; None=derive from channel")
    is_fee_line: bool = Field(False, description="True for delivery charges, round-off, or non-stock fee items")
    is_free_item: bool = Field(False, description="True for free promotional gifts, samples, or zero-price giveaways")
    mrp: Optional[Decimal] = Field(None, description="Statutory Maximum Retail Price")
    customer_po_line_id: Optional[str] = Field(None, description="Traceability link to customer_purchase_order_lines.id")
    source_line_type: Optional[str] = Field(None, description="DIRECT, CUSTOMER_PO, SALES_ORDER")
    source_line_id: Optional[str] = Field(None, description="ID of source document line")
    category: Optional[str] = Field(None, description="Promotion category identity")
    brand: Optional[str] = Field(None, description="Promotion brand identity")
    salesperson_id: Optional[str] = Field(None, description="Line-level attendant / salesperson ID")
    salesperson_code: Optional[str] = Field(None, description="Line-level attendant / salesperson short code")
    salesperson_name: Optional[str] = Field(None, description="Line-level attendant / salesperson name")
    batch_id: Optional[str] = Field(None, description="Canonical item_batches.id")
    serial_id: Optional[str] = Field(None, description="Canonical item_serials.id")
    warehouse_location_id: Optional[str] = Field(None, description="Canonical item_warehouse_locations.id")


class CanonicalTenderItem(BaseModel):
    """
    Payment tender allocation applied to this invoice.
    """
    model_config = ConfigDict(frozen=True, from_attributes=True)

    tender_type: str = Field(..., description="CASH, CARD, UPI, CREDIT, WALLET, GIFT_VOUCHER, LOYALTY_POINTS")
    amount: Decimal = Field(..., gt=Decimal("0.00"), description="Payment tender amount")
    reference_no: Optional[str] = Field(None, description="Card last 4, UPI UTR, or voucher code")
    notes: Optional[str] = Field(None, description="Tender notes or gateway transaction reference")


class CanonicalAdjustmentItem(BaseModel):
    """
    Statutory and commercial adjustment applied to invoice header (Freight, Packing, Insurance, Deductions).
    """
    model_config = ConfigDict(frozen=True, from_attributes=True)

    code: str = Field(..., max_length=50, description="Adjustment code (e.g. FREIGHT, PACKING, ALLOWANCE)")
    name: str = Field(..., max_length=150, description="Display description")
    adjustment_type: Literal["ADDON", "DEDUCTION"] = Field(..., description="ADDON or DEDUCTION")
    rate_type: Literal["FIXED", "PERCENTAGE"] = Field("FIXED", description="FIXED or PERCENTAGE")
    rate_value: Decimal = Field(Decimal("0.00"), ge=Decimal("0.00"), description="Percentage rate or unit rate")
    amount: Decimal = Field(..., ge=Decimal("0.00"), description="Nominal adjustment amount")
    timing: Literal["PRE_TAX", "POST_TAX"] = Field("PRE_TAX", description="PRE_TAX (affects taxable value) or POST_TAX (financial allowance)")
    tax_treatment: Literal["COMPOSITE", "SPECIFIC_SAC", "EXEMPT"] = Field("COMPOSITE", description="COMPOSITE (adopts line GST rates), SPECIFIC_SAC (uses gst_rate/sac_code), or EXEMPT")
    gst_rate: Optional[Decimal] = Field(None, ge=Decimal("0.00"), description="Statutory GST rate if SPECIFIC_SAC")
    sac_code: Optional[str] = Field(None, max_length=20, description="Services Accounting Code (e.g. 9965, 9968)")
    override_reason: Optional[str] = Field(None, max_length=250, description="Audit reason for manual override")


class CanonicalPostingRequest(BaseModel):
    """
    Universal Request Schema for Canonical Sales / Billing Posting.
    All channels (POS, B2B Tax Invoice, Customer PO, Sales Orders) submit to this schema.
    """
    model_config = ConfigDict(from_attributes=True)

    context: CanonicalPostingContext = Field(..., description="Operational & tenant context")
    items: List[CanonicalPostingLineItem] = Field(..., min_length=1, description="Billable line items")
    adjustments: List[CanonicalAdjustmentItem] = Field(default_factory=list, description="Header adjustments (freight, packing, deductions)")
    tenders: List[CanonicalTenderItem] = Field(default_factory=list, description="Payment tenders")
    customer_id: Optional[str] = Field(None, description="Customer entity identifier")
    customer_name: Optional[str] = Field("Walk-in Customer", description="Billing customer name")
    customer_phone: Optional[str] = Field(None, description="Customer phone number")
    customer_gstin: Optional[str] = Field(None, description="Customer GSTIN for B2B invoices")
    billed_party_gstin_id: Optional[str] = Field(None, description="Customer GST Registration ID")
    billing_address: Optional[str] = Field(None, description="Registered billing address")
    billing_location_id: Optional[str] = Field(None, description="Registered billing location identifier")
    billing_store_code: Optional[str] = Field(None, description="Registered billing store code")
    shipping_address: Optional[str] = Field(None, description="Delivery / shipping address")
    delivery_location_id: Optional[str] = Field(None, description="Registered delivery location identifier")
    delivery_store_code: Optional[str] = Field(None, description="Registered delivery store code")
    delivery_gstin: Optional[str] = Field(None, description="Delivery location GSTIN")
    delivery_location_snapshot: Optional[Dict[str, Any]] = Field(None, description="Immutable delivery location snapshot")
    dispatch_from_location_id: Optional[str] = Field(None, description="Physical Dispatch Location ID override")
    place_of_supply: Optional[str] = Field(None, description="2-digit state code or state name")
    reverse_charge: bool = Field(False, description="Whether reverse charge mechanism applies")
    notes: Optional[str] = Field(None, description="Invoice remarks or public notes")
    po_reference_no: Optional[str] = Field(None, description="Customer PO reference number")
    customer_po_id: Optional[str] = Field(None, description="Upstream customer_purchase_orders.id")
    so_reference_no: Optional[str] = Field(None, description="Sales Order reference number")
    payment_mode: Optional[str] = Field(None, description="Payment mode override (e.g. CASH, CARD, UPI, CREDIT, SPLIT)")
    credit_override_reason: Optional[str] = Field(None, max_length=250, description="Business justification for a permissioned credit-limit override")
    promotion_campaign_id: Optional[str] = Field(None, description="Server-evaluated promotion campaign")
    promotion_coupon_code: Optional[str] = Field(None, description="Server-evaluated promotion coupon")
    promotion_coupon_id: Optional[str] = Field(None, description="Server-evaluated promotion coupon ID")
    document_type: Optional[str] = Field(None, description="TAX_INVOICE, RETAIL_RECEIPT, or BILL_OF_SUPPLY")
    sales_channel: Optional[str] = Field(None, description="Operational sales channel: MODERN_TRADE, GENERAL_TRADE, B2B_WHOLESALE, POS_RETAIL, ECOMMERCE")
    source_document_type: Optional[str] = Field(None, description="Source document type (e.g. PACKING_SLIP_CONSOLIDATED, CUSTOMER_PO, SALES_ORDER)")
    source_document_id: Optional[str] = Field(None, description="Source document identifier or comma-separated packing slip numbers")
    billing_configuration_snapshot: Optional[Dict[str, Any]] = Field(
        None,
        description="Server-resolved transaction configuration persisted with the invoice",
    )
    # Explicit invoice date for backdated / bulk-import workflows.
    # When None the canonical writer defaults to date.today() (live POS behaviour).
    invoice_date: Optional[date] = Field(None, description="Explicit invoice date (ISO-8601). Use only for bulk-import / correction workflows.")
    salesperson_id: Optional[str] = Field(None, description="Header attendant / salesperson ID")
    salesperson_code: Optional[str] = Field(None, description="Header attendant / salesperson short code")
    salesperson_name: Optional[str] = Field(None, description="Header attendant / salesperson name")
    is_draft: bool = Field(False, description="Whether to save as an unposted Draft without mutating batch stock or committing financial ledgers.")


class CanonicalPostingLineResult(BaseModel):
    """
    Computed and committed financial line item result.
    """
    model_config = ConfigDict(from_attributes=True)

    line_no: int
    variant_id: Optional[str]
    item_id: Optional[str]
    product_id: Optional[str]
    code: str
    name: str
    quantity: Decimal
    unit_price: Decimal
    discount_amount: Decimal
    taxable_value: Decimal
    gst_rate: Decimal
    cgst_amount: Decimal
    sgst_amount: Decimal
    igst_amount: Decimal
    tax_amount: Decimal
    total_amount: Decimal
    batch_no: Optional[str] = None
    hsn_code: Optional[str] = None
    mrp: Optional[Decimal] = None


class CanonicalPostingResult(BaseModel):
    """
    Immutable Financial Result returned by Canonical Sales Posting Authority.
    """
    model_config = ConfigDict(from_attributes=True)

    success: bool = True
    invoice_id: str
    invoice_no: str
    invoice_date: date
    gross_amount: Decimal
    discount_amount: Decimal
    taxable_amount: Decimal
    cgst_amount: Decimal
    sgst_amount: Decimal
    igst_amount: Decimal
    tax_total: Decimal
    round_off: Decimal
    net_amount: Decimal
    paid_amount: Decimal
    balance_amount: Decimal
    change_amount: Decimal
    is_replayed: bool = False
    items_count: int
    outbox_event_id: Optional[str] = None
    shift_id: Optional[str] = None
    customer_id: Optional[str] = None
    customer_name: Optional[str] = None
    lines: List[CanonicalPostingLineResult] = Field(default_factory=list)

    @property
    def document_id(self) -> str:
        return self.invoice_id

    @property
    def is_interstate(self) -> bool:
        return self.igst_amount > Decimal("0.00")


class BillingCalculatedLine(BaseModel):
    """
    Computed line item result from Headless Billing Core.
    """
    model_config = ConfigDict(from_attributes=True)

    line_no: int
    variant_id: Optional[str] = None
    item_id: Optional[str] = None
    product_id: Optional[str] = None
    code: str
    name: str
    quantity: Decimal
    unit_price: Decimal
    disc_pct: Decimal = Decimal("0.00")
    discount_amount: Decimal = Decimal("0.00")
    discount_source: str = "NONE"
    taxable_value: Decimal
    gst_rate: Decimal
    cgst_amount: Decimal
    sgst_amount: Decimal
    igst_amount: Decimal
    tax_amount: Decimal
    total_amount: Decimal
    is_tax_inclusive: bool
    batch_no: Optional[str] = None
    hsn_code: Optional[str] = None
    mrp: Optional[Decimal] = None
    customer_po_line_id: Optional[str] = None
    source_line_type: Optional[str] = None
    source_line_id: Optional[str] = None
    salesperson_id: Optional[str] = None
    salesperson_code: Optional[str] = None
    salesperson_name: Optional[str] = None
    batch_id: Optional[str] = None
    serial_id: Optional[str] = None
    warehouse_location_id: Optional[str] = None


class BillingCalculationResult(BaseModel):
    """
    Statutory financial calculation result produced by Headless Billing Core.
    Guarantees 100% calculation parity between read-only Preview and final Checkout.
    """
    model_config = ConfigDict(from_attributes=True)

    gross_amount: Decimal = Field(..., description="Sum of line gross totals (price * quantity)")
    discount_amount: Decimal = Field(..., description="Sum of line discounts")
    discounted_base: Decimal = Field(..., description="Gross amount minus discount amount")
    taxable_amount: Decimal = Field(..., description="Sum of line taxable values")
    cgst_amount: Decimal = Field(..., description="Sum of Central GST")
    sgst_amount: Decimal = Field(..., description="Sum of State GST")
    igst_amount: Decimal = Field(..., description="Sum of Integrated GST")
    tax_total: Decimal = Field(..., description="Sum of all GST taxes")
    subtotal: Decimal = Field(..., description="Unrounded invoice total (taxable + tax_total + adjustments)")
    round_off: Decimal = Field(Decimal("0.00"), description="Commercial ROUND_HALF_UP round-off delta")
    net_amount: Decimal = Field(..., description="Final net payable amount after round-off")
    total_addons: Decimal = Field(Decimal("0.00"), description="Total pre-tax and post-tax add-on charges")
    total_deductions: Decimal = Field(Decimal("0.00"), description="Total pre-tax and post-tax deductions")
    items_count: int = Field(..., description="Total line items count")
    total_quantity: Decimal = Field(..., description="Total units across all lines")
    is_interstate: bool = Field(False, description="Whether transaction is inter-state (IGST applies)")
    place_of_supply: Optional[str] = Field(None, description="2-digit Indian GST state code")
    customer_id: Optional[str] = None
    customer_name: Optional[str] = None
    lines: List[BillingCalculatedLine] = Field(default_factory=list)
    adjustments: List[Dict[str, Any]] = Field(default_factory=list, description="Computed adjustments breakdown")
    batch_deductions: List[Dict[str, Any]] = Field(default_factory=list, description="Batch stock reservation list for physical lines")
