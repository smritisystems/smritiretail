"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 3.19.0
Created      : 2026-07-11
Modified     : 2026-10-16
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Internal
"""

from typing import List, Optional, Dict, Any, Union
from datetime import datetime, date as datetime_date
from decimal import Decimal
from pydantic import BaseModel, ConfigDict, Field, AliasChoices, field_validator, model_validator

from .canonical_posting import CanonicalAdjustmentItem

# ─────────────────────────── Sales Invoice ───────────────────────────

class SalesInvoiceItemBase(BaseModel):
    product_id: Optional[str] = Field(None, max_length=50, validation_alias=AliasChoices("product_id", "productId"))
    item_id: Optional[str] = Field(None, max_length=50, validation_alias=AliasChoices("item_id", "itemId"))
    variant_id: Optional[str] = Field(None, max_length=50, validation_alias=AliasChoices("variant_id", "variantId"))
    batch_id: Optional[str] = Field(None, max_length=50, validation_alias=AliasChoices("batch_id", "batchId"))
    serial_id: Optional[str] = Field(None, max_length=50, validation_alias=AliasChoices("serial_id", "serialId"))
    warehouse_location_id: Optional[str] = Field(None, max_length=50, validation_alias=AliasChoices("warehouse_location_id", "warehouseLocationId"))
    code: str = Field(..., max_length=50)
    name: str = Field(..., max_length=255)
    batch_no: Optional[str] = Field(None, max_length=100, validation_alias=AliasChoices("batch_no", "batchNo"))
    quantity: Decimal = Field(Decimal("1.0000"), gt=Decimal("0.0000"))
    price: Decimal = Field(..., ge=Decimal("0.00"))
    hsn_code: Optional[str] = Field(None, max_length=15, validation_alias=AliasChoices("hsn_code", "hsnCode"))
    gst_rate: Optional[Decimal] = Field(Decimal("18.00"), ge=Decimal("0.00"), validation_alias=AliasChoices("gst_rate", "gstRate"))
    tax_amount: Optional[Decimal] = Field(Decimal("0.00"), validation_alias=AliasChoices("tax_amount", "taxAmount"))
    total_amount: Optional[Decimal] = Field(Decimal("0.00"), validation_alias=AliasChoices("total_amount", "totalAmount"))
    mrp: Optional[Decimal] = Field(None, ge=Decimal("0.00"))
    disc_pct: Optional[Decimal] = Field(None, ge=Decimal("0.00"), le=Decimal("100.00"), validation_alias=AliasChoices("disc_pct", "discPct", "discountPct"))
    disc_amt: Optional[Decimal] = Field(None, ge=Decimal("0.00"), validation_alias=AliasChoices("disc_amt", "discAmt", "discountAmount"))
    taxable_value: Optional[Decimal] = Field(None, validation_alias=AliasChoices("taxable_value", "taxableValue"))
    cgst_amount: Optional[Decimal] = Field(Decimal("0.00"), validation_alias=AliasChoices("cgst_amount", "cgstAmount"))
    sgst_amount: Optional[Decimal] = Field(Decimal("0.00"), validation_alias=AliasChoices("sgst_amount", "sgstAmount"))
    igst_amount: Optional[Decimal] = Field(Decimal("0.00"), validation_alias=AliasChoices("igst_amount", "igstAmount"))
    is_tax_inclusive: Optional[bool] = Field(None, validation_alias=AliasChoices("is_tax_inclusive", "isTaxInclusive"))
    line_no: Optional[int] = Field(None, validation_alias=AliasChoices("line_no", "lineNo"))
    customer_po_line_id: Optional[str] = Field(None, max_length=50, validation_alias=AliasChoices("customer_po_line_id", "customerPoLineId"))
    source_line_type: Optional[str] = Field(None, max_length=30, validation_alias=AliasChoices("source_line_type", "sourceLineType"))
    source_line_id: Optional[str] = Field(None, max_length=50, validation_alias=AliasChoices("source_line_id", "sourceLineId"))
    category: Optional[str] = Field(None, max_length=100)
    brand: Optional[str] = Field(None, max_length=100)

class SalesInvoiceItemCreate(SalesInvoiceItemBase):
    disc_amt: Optional[Decimal] = Field(Decimal("0.00"), ge=Decimal("0.00"), validation_alias=AliasChoices("disc_amt", "discAmt", "discountAmount"))

class SalesInvoiceItemResponse(SalesInvoiceItemBase):
    id: int
    invoice_id: str
    disc_amt: Optional[Decimal] = None

    @model_validator(mode="after")
    def resolve_discount_amount(self):
        if self.disc_amt is None and self.disc_pct is not None and self.disc_pct > 0:
            self.disc_amt = (
                self.quantity * self.price * self.disc_pct / Decimal("100.00")
            ).quantize(Decimal("0.01"))
        return self

    model_config = ConfigDict(from_attributes=True)


class SalesInvoiceBase(BaseModel):
    invoice_no: Optional[str] = Field(None, max_length=100, validation_alias=AliasChoices("invoice_no", "invoiceNo"))
    date: datetime_date = Field(default_factory=datetime_date.today)
    customer_id: Optional[str] = Field(None, max_length=50, validation_alias=AliasChoices("customer_id", "customerId"))
    warehouse_id: Optional[str] = Field(None, max_length=50, validation_alias=AliasChoices("warehouse_id", "warehouseId"))
    tax_total: Decimal = Field(Decimal("0.00"), validation_alias=AliasChoices("tax_total", "taxTotal"))
    grand_total: Decimal = Field(Decimal("0.00"), validation_alias=AliasChoices("grand_total", "grandTotal"))
    is_interstate: Optional[bool] = Field(False, validation_alias=AliasChoices("is_interstate", "isInterstate"))
    eway_bill_no: Optional[str] = Field(None, max_length=50, validation_alias=AliasChoices("eway_bill_no", "eWayBillNo", "ewayBillNo"))
    payment_mode: Optional[str] = Field("CASH", validation_alias=AliasChoices("payment_mode", "paymentMode"))
    status: str = "Draft"
    customer_name: Optional[str] = Field(None, validation_alias=AliasChoices("customer_name", "customerName"))
    customer_gstin: Optional[str] = Field(None, max_length=50, validation_alias=AliasChoices("customer_gstin", "customerGstin", "gstin"))
    pos_state: Optional[str] = Field(None, max_length=100, validation_alias=AliasChoices("pos_state", "posState"))
    billing_address: Optional[str] = Field(None, validation_alias=AliasChoices("billing_address", "billingAddress"))
    shipping_address: Optional[str] = Field(None, validation_alias=AliasChoices("shipping_address", "shippingAddress"))
    taxable_value: Optional[Decimal] = Field(None, validation_alias=AliasChoices("taxable_value", "taxableValue"))
    rounding_amount: Optional[Decimal] = Field(Decimal("0.00"), validation_alias=AliasChoices("rounding_amount", "roundingAmount"))
    # v1373 -- Sprint 14/15 fields (salesperson, terminal, payment)
    salesperson_id:   Optional[str]     = Field(None, max_length=50,  validation_alias=AliasChoices("salesperson_id",   "salespersonId"))
    salesperson_code: Optional[str]     = Field(None, max_length=32,  validation_alias=AliasChoices("salesperson_code", "salespersonCode"))
    salesperson_name: Optional[str]     = Field(None,                  validation_alias=AliasChoices("salesperson_name", "salespersonName"))
    terminal_id:      Optional[str]     = Field(None, max_length=50,  validation_alias=AliasChoices("terminal_id",      "terminalId"))
    counter_id:       Optional[str]     = Field(None, max_length=50,  validation_alias=AliasChoices("counter_id",       "counterId"))
    paid_amount:      Optional[Decimal] = Field(Decimal("0.00"),       validation_alias=AliasChoices("paid_amount",      "paidAmount"))
    balance_amount:   Optional[Decimal] = Field(Decimal("0.00"),       validation_alias=AliasChoices("balance_amount",   "balanceAmount"))
    discount_amount:  Optional[Decimal] = Field(Decimal("0.00"),       validation_alias=AliasChoices("discount_amount",  "discountAmount"))
    net_amount:       Optional[Decimal] = Field(Decimal("0.00"),       validation_alias=AliasChoices("net_amount",       "netAmount"))
    rule_snapshots:   Optional[dict]    = Field(default_factory=dict, validation_alias=AliasChoices("rule_snapshots", "ruleSnapshots", "metadata"))
    remarks:          Optional[str]     = Field(None,                  validation_alias=AliasChoices("remarks", "notes", "importValidationNotes"))
    # ── Legacy store/site snapshot (retained for historical invoice immutability) ──
    sis_code:         Optional[str]     = Field(None, max_length=50,  validation_alias=AliasChoices("sis_code", "sisCode"))
    site_name:        Optional[str]     = Field(None,                  validation_alias=AliasChoices("site_name", "siteName"))
    # ── Corporate B2B fields (Phase 1 additions — all nullable, backward-safe) ──
    # FK to the CustomerDeliveryLocation that was active at invoice creation time.
    # SET NULL on location soft-delete; snapshot fields below preserve immutability.
    delivery_location_id:     Optional[str]  = Field(None, max_length=50,  validation_alias=AliasChoices("delivery_location_id",     "deliveryLocationId"))
    # Snapshot of the store code at invoice creation time (immutable after save)
    delivery_store_code:      Optional[str]  = Field(None, max_length=50,  validation_alias=AliasChoices("delivery_store_code",      "deliveryStoreCode"))
    # Ship-to GSTIN — separate from customer_gstin (billed-party GSTIN)
    delivery_gstin:           Optional[str]  = Field(None, max_length=15,  validation_alias=AliasChoices("delivery_gstin",           "deliveryGstin"))
    # FK to the CustomerGSTRegistration used as the billed-party GSTIN on this invoice
    billed_party_gstin_id:    Optional[str]  = Field(None, max_length=50,  validation_alias=AliasChoices("billed_party_gstin_id",    "billedPartyGstinId"))
    # FK to the CustomerBillingLocation used on this invoice
    billing_location_id:      Optional[str]  = Field(None, max_length=50,  validation_alias=AliasChoices("billing_location_id",     "billingLocationId"))
    # Snapshot of the billing store code at invoice creation time
    billing_store_code:       Optional[str]  = Field(None, max_length=50,  validation_alias=AliasChoices("billing_store_code",      "billingStoreCode"))
    # Full JSONB snapshot of the delivery location at invoice creation time
    delivery_location_snapshot: Optional[dict] = Field(None,              validation_alias=AliasChoices("delivery_location_snapshot", "deliveryLocationSnapshot"))
    # Transaction-level Place of Supply state code (e.g. '27', '06') — stored explicitly
    # so it remains correct even when customer GSTIN differs from delivery GSTIN.
    # max_length=20: accommodates canonical 2-char GST state code ('27') and legacy
    # 'NN-StateName' display format ('18-Assam') present in existing invoice records.
    # ORM column is String(50). Canonical writes should use 2-char numeric code only.
    place_of_supply_code:     Optional[str]  = Field(None, max_length=20,  validation_alias=AliasChoices("place_of_supply_code",     "placeOfSupplyCode"))
    po_reference:             Optional[str]  = Field(None, max_length=100, validation_alias=AliasChoices("po_reference",            "poReference", "po_number", "poNumber"))
    customer_po_id:           Optional[str]  = Field(None, max_length=50, validation_alias=AliasChoices("customer_po_id", "customerPoId"))
    customer_po_number_snapshot: Optional[str] = Field(None, max_length=100, validation_alias=AliasChoices("customer_po_number_snapshot", "customerPoNumberSnapshot"))
    customer_po_date_snapshot: Optional[datetime_date] = Field(None, validation_alias=AliasChoices("customer_po_date_snapshot", "customerPoDateSnapshot"))
    source_document_type:     Optional[str]  = Field(None, max_length=30, validation_alias=AliasChoices("source_document_type", "sourceDocumentType"))
    source_document_id:       Optional[str] = Field(None, max_length=50, validation_alias=AliasChoices("source_document_id", "sourceDocumentId"))
    source_document_line_id:  Optional[str] = Field(None, max_length=50, validation_alias=AliasChoices("source_document_line_id", "sourceDocumentLineId"))
    sales_channel:            Optional[str]  = Field(None, max_length=50, validation_alias=AliasChoices("sales_channel", "salesChannel", "source_channel", "sourceChannel"))
    credit_override_reason:   Optional[str]  = Field(None, max_length=250, validation_alias=AliasChoices("credit_override_reason", "creditOverrideReason"))
    psv_party_id:             Optional[str]  = Field(None, max_length=50,  validation_alias=AliasChoices("psv_party_id", "psvPartyId"))
    psv_store_id:             Optional[str]  = Field(None, max_length=50,  validation_alias=AliasChoices("psv_store_id", "psvStoreId"))
    # Statutory GST Physical Origin / Dispatch From
    dispatch_from_location_id: Optional[str] = Field(None, max_length=50,  validation_alias=AliasChoices("dispatch_from_location_id", "dispatchFromLocationId"))
    dispatch_from_snapshot:    Optional[dict] = Field(None,                validation_alias=AliasChoices("dispatch_from_snapshot", "dispatchFromSnapshot"))
    promotion_campaign_id: Optional[str] = Field(None, max_length=50, validation_alias=AliasChoices("promotion_campaign_id", "promotionCampaignId"))
    promotion_coupon_code: Optional[str] = Field(None, max_length=50, validation_alias=AliasChoices("promotion_coupon_code", "promotionCouponCode"))
    promotion_coupon_id: Optional[str] = Field(None, max_length=50, validation_alias=AliasChoices("promotion_coupon_id", "promotionCouponId"))
    # Supervisor price/credit override token — accepted directly on invoice create for
    # programmatic/API callers (bulk import, EDI). Read by SalesService at creation time
    # via getattr(invoice_in, "supervisor_override_code", None).
    supervisor_override_code: Optional[str] = Field(
        None,
        max_length=1024,
        validation_alias=AliasChoices("supervisor_override_code", "supervisorOverrideCode"),
        description="Supervisor authorization token for price/credit override (API bulk import)"
    )
    adjustments: Optional[List[CanonicalAdjustmentItem]] = Field(
        default_factory=list,
        validation_alias=AliasChoices("adjustments", "adjustmentsList"),
        description="Optional add-ons (freight, packing) and deductions with configured tax treatment"
    )

class SalesInvoiceCreate(SalesInvoiceBase):
    id: Optional[str] = Field(None, max_length=50, description="REJECTED if provided. Persistent technical IDs must not be supplied by clients; they are governed and generated server-side by IdentityEngine.")
    items: List[SalesInvoiceItemCreate] = Field(..., min_length=1)
    is_draft: bool = Field(False, description="Whether to persist as an unposted Draft without inventory deduction or GL posting.")

    @field_validator("id")
    @classmethod
    def reject_client_supplied_id(cls, v: Optional[str]) -> Optional[str]:
        if v is not None and v.strip():
            raise ValueError("Persistent technical ID cannot be supplied by client; it is governed and generated server-side by IdentityEngine.")
        return None

class SalesInvoiceUpdate(BaseModel):
    invoice_no: Optional[str] = None
    date: Optional[datetime_date] = None
    customer_id: Optional[str] = None
    dispatch_from_location_id: Optional[str] = None
    dispatch_from_snapshot: Optional[dict] = None
    tax_total: Optional[Decimal] = None
    grand_total: Optional[Decimal] = None
    is_interstate: Optional[bool] = None
    eway_bill_no: Optional[str] = Field(None, validation_alias=AliasChoices("eway_bill_no", "eWayBillNo", "ewayBillNo"))
    payment_mode: Optional[str] = None
    status: Optional[str] = None
    customer_name: Optional[str] = None
    customer_gstin: Optional[str] = None
    pos_state: Optional[str] = None
    items: Optional[List[SalesInvoiceItemCreate]] = None

class SalesInvoiceResponse(SalesInvoiceBase):
    id: str
    identity_code: Optional[str] = None
    uuid: Optional[str] = None
    company_id: Optional[str] = None
    branch_id: Optional[str] = None
    created_at: Optional[datetime] = None
    modified_at: Optional[datetime] = None
    is_active: Optional[bool] = True
    is_deleted: Optional[bool] = False
    version: Optional[int] = 1
    items: List[SalesInvoiceItemResponse] = []

    model_config = ConfigDict(from_attributes=True)


# ─────────────────────────── Sales Quotation ───────────────────────────

class SalesQuotationItemBase(BaseModel):
    product_id: str = Field(..., max_length=50)
    item_id: Optional[str] = Field(None, max_length=50, validation_alias=AliasChoices("item_id", "itemId"))
    code: str = Field(..., max_length=50)
    name: str = Field(..., max_length=255)
    quantity: Decimal = Decimal("1.0000")
    price: Decimal = Field(..., ge=0)
    hsn_code: Optional[str] = Field(None, max_length=15)
    gst_rate: Decimal = Decimal("18.00")
    tax_amount: Decimal = Decimal("0.00")
    total_amount: Decimal = Field(Decimal("0.00"), ge=0)

class SalesQuotationItemCreate(SalesQuotationItemBase):
    pass

class SalesQuotationItemResponse(SalesQuotationItemBase):
    id: int
    quotation_id: str

    model_config = ConfigDict(from_attributes=True)


class SalesQuotationBase(BaseModel):
    quotation_no: str = Field(..., max_length=100)
    date: datetime_date = Field(default_factory=datetime_date.today)
    customer_name: str = Field(..., max_length=255)
    tax_total: Decimal = Decimal("0.00")
    grand_total: Decimal = Decimal("0.00")
    status: str = "Draft"
    sales_order_id: Optional[str] = Field(None, max_length=50)

class SalesQuotationCreate(SalesQuotationBase):
    id: str = Field(..., max_length=50)
    items: List[SalesQuotationItemCreate] = []

class SalesQuotationUpdate(BaseModel):
    quotation_no: Optional[str] = None
    date: Optional[datetime_date] = None
    customer_name: Optional[str] = None
    tax_total: Optional[Decimal] = None
    grand_total: Optional[Decimal] = None
    status: Optional[str] = None
    sales_order_id: Optional[str] = None
    items: Optional[List[SalesQuotationItemCreate]] = None

class SalesQuotationResponse(SalesQuotationBase):
    id: str
    uuid: Optional[str] = None
    company_id: Optional[str] = None
    branch_id: Optional[str] = None
    created_at: Optional[datetime] = None
    modified_at: Optional[datetime] = None
    is_active: Optional[bool] = True
    is_deleted: Optional[bool] = False
    version: Optional[int] = 1
    items: List[SalesQuotationItemResponse] = []

    model_config = ConfigDict(from_attributes=True)


# ─────────────────────────── Sales Order ───────────────────────────

class SalesOrderItemBase(BaseModel):
    product_id: str = Field(..., max_length=50, validation_alias=AliasChoices("product_id", "productId"))
    item_id: Optional[str] = Field(None, max_length=50, validation_alias=AliasChoices("item_id", "itemId"))
    variant_id: Optional[str] = Field(None, max_length=50, validation_alias=AliasChoices("variant_id", "variantId"))
    billed_quantity: Decimal = Field(Decimal("0.0000"), validation_alias=AliasChoices("billed_quantity", "billedQuantity"))
    pending_quantity: Decimal = Field(Decimal("0.0000"), validation_alias=AliasChoices("pending_quantity", "pendingQuantity"))
    overbilled_quantity: Decimal = Field(Decimal("0.0000"), validation_alias=AliasChoices("overbilled_quantity", "overbilledQuantity"))
    line_status: str = Field("OPEN", validation_alias=AliasChoices("line_status", "lineStatus"))
    closure_reason: Optional[str] = Field(None, validation_alias=AliasChoices("closure_reason", "closureReason"))
    closed_at: Optional[datetime] = Field(None, validation_alias=AliasChoices("closed_at", "closedAt"))
    closed_by: Optional[str] = Field(None, validation_alias=AliasChoices("closed_by", "closedBy"))
    code: str = Field(..., max_length=50)
    name: str = Field(..., max_length=255)
    quantity: Decimal = Decimal("1.0000")
    price: Decimal = Field(..., ge=0)
    discount_percent: Decimal = Field(
        Decimal("0.00"),
        ge=Decimal("0.00"),
        le=Decimal("100.00"),
        validation_alias=AliasChoices("discount_percent", "discountPercent"),
    )
    discount_amount: Decimal = Field(
        Decimal("0.00"),
        ge=Decimal("0.00"),
        validation_alias=AliasChoices("discount_amount", "discountAmount"),
    )
    hsn_code: Optional[str] = Field(None, max_length=15, validation_alias=AliasChoices("hsn_code", "hsnCode"))
    gst_rate: Decimal = Field(Decimal("18.00"), validation_alias=AliasChoices("gst_rate", "gstRate"))
    tax_amount: Decimal = Field(Decimal("0.00"), validation_alias=AliasChoices("tax_amount", "taxAmount"))
    total_amount: Decimal = Field(..., ge=0, validation_alias=AliasChoices("total_amount", "totalAmount"))

    # Extended PO Line Item Identifiers
    sr_no: Optional[int] = Field(None, validation_alias=AliasChoices("sr_no", "srNo"))
    article_no: Optional[str] = Field(None, max_length=50, validation_alias=AliasChoices("article_no", "articleNo"))
    ean: Optional[str] = Field(None, max_length=50, validation_alias=AliasChoices("ean", "barcode"))
    vendor_style: Optional[str] = Field(None, max_length=100, validation_alias=AliasChoices("vendor_style", "vendorStyle", "style"))
    color: Optional[str] = Field(None, max_length=50)
    size: Optional[str] = Field(None, max_length=50)
    uom: Optional[str] = Field("EA", max_length=20)
    mrp: Optional[Decimal] = Field(None)
    base_cost: Optional[Decimal] = Field(None, validation_alias=AliasChoices("base_cost", "baseCost"))
    taxable_value: Optional[Decimal] = Field(None, validation_alias=AliasChoices("taxable_value", "taxableValue"))
    igst_amount: Optional[Decimal] = Field(Decimal("0.00"), validation_alias=AliasChoices("igst_amount", "igstAmount"))
    cgst_amount: Optional[Decimal] = Field(Decimal("0.00"), validation_alias=AliasChoices("cgst_amount", "cgstAmount"))
    sgst_amount: Optional[Decimal] = Field(Decimal("0.00"), validation_alias=AliasChoices("sgst_amount", "sgstAmount"))
    line_total: Optional[Decimal] = Field(None, validation_alias=AliasChoices("line_total", "lineTotal"))
    delivery_date: Optional[datetime_date] = Field(None, validation_alias=AliasChoices("delivery_date", "deliveryDate"))
    site_code: Optional[str] = Field(None, max_length=50, validation_alias=AliasChoices("site_code", "siteCode"))
    measurements_json: Optional[dict] = Field(None, validation_alias=AliasChoices("measurements_json", "measurementsJson"))
    item_remarks: Optional[str] = Field(None, max_length=500, validation_alias=AliasChoices("item_remarks", "itemRemarks"))
    linked_purchase_order_id: Optional[str] = Field(None, max_length=50, validation_alias=AliasChoices("linked_purchase_order_id", "linkedPurchaseOrderId"))

class SalesOrderItemCreate(SalesOrderItemBase):
    pass

class SalesOrderItemResponse(SalesOrderItemBase):
    id: int
    order_id: str = Field(..., validation_alias=AliasChoices("order_id", "orderId"))

    model_config = ConfigDict(from_attributes=True)


class SalesOrderInvoiceAllocationResponse(BaseModel):
    id: str
    order_id: str = Field(..., validation_alias=AliasChoices("order_id", "orderId"))
    order_no: str = Field(..., validation_alias=AliasChoices("order_no", "orderNo"))
    po_number: str = Field(..., validation_alias=AliasChoices("po_number", "poNumber"))
    invoice_id: str = Field(..., validation_alias=AliasChoices("invoice_id", "invoiceId"))
    invoice_no: str = Field(..., validation_alias=AliasChoices("invoice_no", "invoiceNo"))
    invoice_date: datetime_date = Field(..., validation_alias=AliasChoices("invoice_date", "invoiceDate"))
    po_quantity: Decimal = Field(Decimal("0.0000"), validation_alias=AliasChoices("po_quantity", "poQuantity"))
    po_value: Decimal = Field(Decimal("0.00"), validation_alias=AliasChoices("po_value", "poValue"))
    billed_quantity: Decimal = Field(Decimal("0.0000"), validation_alias=AliasChoices("billed_quantity", "billedQuantity"))
    billed_value: Decimal = Field(Decimal("0.00"), validation_alias=AliasChoices("billed_value", "billedValue"))
    pending_quantity: Decimal = Field(Decimal("0.0000"), validation_alias=AliasChoices("pending_quantity", "pendingQuantity"))
    pending_value: Decimal = Field(Decimal("0.00"), validation_alias=AliasChoices("pending_value", "pendingValue"))
    status: str = "ALLOCATED"
    allocation_metadata: Optional[dict] = Field(default_factory=dict, validation_alias=AliasChoices("allocation_metadata", "allocationMetadata"))

    model_config = ConfigDict(from_attributes=True)


class SalesOrderAdvanceReceiptCreate(BaseModel):
    reason_code: str = Field("ADV-RCPT", max_length=50, validation_alias=AliasChoices("reason_code", "reasonCode"))
    tender_type: str = Field(..., max_length=30, validation_alias=AliasChoices("tender_type", "tenderType", "mode"))
    payment_mode_id: Optional[str] = Field(None, max_length=50, validation_alias=AliasChoices("payment_mode_id", "paymentModeId"))
    shift_id: Optional[str] = Field(None, max_length=50, validation_alias=AliasChoices("shift_id", "shiftId"))
    amount: Decimal = Field(..., gt=Decimal("0"))
    reference_no: Optional[str] = Field(None, max_length=120, validation_alias=AliasChoices("reference_no", "referenceNo"))
    remarks: Optional[str] = Field(None, max_length=500)


class SalesOrderAdvanceRefundRequest(BaseModel):
    reason: str = Field(..., min_length=3, max_length=500)


class SalesOrderAdvanceReceiptResponse(BaseModel):
    id: str
    order_id: str
    customer_id: Optional[str] = None
    shift_id: Optional[str] = None
    payment_mode_id: Optional[str] = None
    receipt_no: str
    reason_code: str
    tender_type: str
    amount: Decimal
    adjusted_amount: Decimal = Decimal("0.00")
    refunded_amount: Decimal = Decimal("0.00")
    reference_no: Optional[str] = None
    remarks: Optional[str] = None
    status: str
    received_by: Optional[str] = None
    received_at: Optional[datetime] = None
    adjusted_invoice_id: Optional[str] = None

    model_config = ConfigDict(from_attributes=True)


class SalesOrderRecallSummary(BaseModel):
    id: str
    order_no: str
    date: datetime_date
    delivery_date: Optional[datetime_date] = None
    trial_date: Optional[datetime_date] = None
    customer_id: Optional[str] = None
    customer_name: str
    customer_phone: Optional[str] = None
    customer_gstin: Optional[str] = None
    po_number: Optional[str] = None
    total_qty: Decimal = Decimal("0.0000")
    billed_qty: Decimal = Decimal("0.0000")
    pending_qty: Decimal = Decimal("0.0000")
    grand_total: Decimal = Decimal("0.00")
    pending_value: Decimal = Decimal("0.00")
    advance_paid_total: Decimal = Decimal("0.00")
    advance_adjusted_total: Decimal = Decimal("0.00")
    advance_available_total: Decimal = Decimal("0.00")
    status: str
    fulfillment_status: str = "UNFULFILLED"
    line_count: int = 0


class SalesOrderBase(BaseModel):
    order_no: str = Field(..., max_length=100, validation_alias=AliasChoices("order_no", "orderNo"))
    date: datetime_date = Field(default_factory=datetime_date.today)
    customer_name: str = Field(..., max_length=255, validation_alias=AliasChoices("customer_name", "customerName"))
    tax_total: Decimal = Field(Decimal("0.00"), validation_alias=AliasChoices("tax_total", "taxTotal"))
    grand_total: Decimal = Field(Decimal("0.00"), validation_alias=AliasChoices("grand_total", "grandTotal"))
    status: str = "Draft"
    source_quotation_id: Optional[str] = Field(None, max_length=50, validation_alias=AliasChoices("source_quotation_id", "sourceQuotationId"))

    # Extended PO & Execution Metadata
    po_number: Optional[str] = Field(None, max_length=100, validation_alias=AliasChoices("po_number", "poNumber"))
    po_date: Optional[datetime_date] = Field(None, validation_alias=AliasChoices("po_date", "poDate"))
    delivery_date: Optional[datetime_date] = Field(None, validation_alias=AliasChoices("delivery_date", "deliveryDate"))
    site_code: Optional[str] = Field(None, max_length=50, validation_alias=AliasChoices("site_code", "siteCode"))
    measurements_json: Optional[dict] = Field(None, validation_alias=AliasChoices("measurements_json", "measurementsJson"))
    item_remarks: Optional[str] = Field(None, max_length=500, validation_alias=AliasChoices("item_remarks", "itemRemarks"))
    linked_purchase_order_id: Optional[str] = Field(None, max_length=50, validation_alias=AliasChoices("linked_purchase_order_id", "linkedPurchaseOrderId"))
    site_name: Optional[str] = Field(None, max_length=255, validation_alias=AliasChoices("site_name", "siteName"))
    delivery_address: Optional[str] = Field(None, validation_alias=AliasChoices("delivery_address", "deliveryAddress"))
    vendor_code: Optional[str] = Field(None, max_length=50, validation_alias=AliasChoices("vendor_code", "vendorCode"))
    customer_id: Optional[str] = Field(None, max_length=50, validation_alias=AliasChoices("customer_id", "customerId"))
    customer_gstin: Optional[str] = Field(None, max_length=50, validation_alias=AliasChoices("customer_gstin", "customerGstin", "gstin"))
    basic_total: Optional[Decimal] = Field(Decimal("0.00"), validation_alias=AliasChoices("basic_total", "basicTotal"))
    is_interstate: Optional[bool] = Field(True, validation_alias=AliasChoices("is_interstate", "isInterstate"))
    total_qty: Optional[Decimal] = Field(Decimal("0.0000"), validation_alias=AliasChoices("total_qty", "totalQty"))
    billed_qty: Optional[Decimal] = Field(Decimal("0.0000"), validation_alias=AliasChoices("billed_qty", "billedQty"))
    billed_value: Optional[Decimal] = Field(Decimal("0.00"), validation_alias=AliasChoices("billed_value", "billedValue"))
    pending_qty: Optional[Decimal] = Field(Decimal("0.0000"), validation_alias=AliasChoices("pending_qty", "pendingQty"))
    pending_value: Optional[Decimal] = Field(Decimal("0.00"), validation_alias=AliasChoices("pending_value", "pendingValue"))
    fulfillment_status: Optional[str] = Field("UNFULFILLED", validation_alias=AliasChoices("fulfillment_status", "fulfillmentStatus"))
    po_metadata: Optional[dict] = Field(default_factory=dict, validation_alias=AliasChoices("po_metadata", "poMetadata"))
    trial_date: Optional[datetime_date] = Field(None, validation_alias=AliasChoices("trial_date", "trialDate"))
    advance_paid_total: Optional[Decimal] = Field(Decimal("0.00"), validation_alias=AliasChoices("advance_paid_total", "advancePaidTotal"))
    advance_adjusted_total: Optional[Decimal] = Field(Decimal("0.00"), validation_alias=AliasChoices("advance_adjusted_total", "advanceAdjustedTotal"))
    salesperson_id: Optional[str] = Field(None, max_length=50, validation_alias=AliasChoices("salesperson_id", "salespersonId"))
    remarks: Optional[str] = Field(None, max_length=1000)
    delivery_terms: Optional[str] = Field(None, max_length=100, validation_alias=AliasChoices("delivery_terms", "deliveryTerms"))
    payment_terms: Optional[str] = Field(None, max_length=100, validation_alias=AliasChoices("payment_terms", "paymentTerms"))

class SalesOrderCreate(SalesOrderBase):
    id: Optional[str] = Field(None, max_length=50, description="REJECTED if provided. Persistent technical IDs are governed and generated server-side by IdentityEngine.")
    items: List[SalesOrderItemCreate] = []

    @field_validator("id")
    @classmethod
    def reject_client_supplied_id(cls, v: Optional[str]) -> Optional[str]:
        if v is not None and v.strip():
            raise ValueError("Persistent technical ID cannot be supplied by client; it is governed and generated server-side by IdentityEngine.")
        return None

class SalesOrderUpdate(BaseModel):
    order_no: Optional[str] = None
    date: Optional[datetime_date] = None
    customer_name: Optional[str] = None
    tax_total: Optional[Decimal] = None
    grand_total: Optional[Decimal] = None
    status: Optional[str] = None
    source_quotation_id: Optional[str] = None
    po_number: Optional[str] = None
    po_date: Optional[datetime_date] = None
    delivery_date: Optional[datetime_date] = None
    site_code: Optional[str] = None
    site_name: Optional[str] = None
    delivery_address: Optional[str] = None
    vendor_code: Optional[str] = None
    customer_id: Optional[str] = None
    customer_gstin: Optional[str] = None
    basic_total: Optional[Decimal] = None
    is_interstate: Optional[bool] = None
    total_qty: Optional[Decimal] = None
    billed_qty: Optional[Decimal] = None
    billed_value: Optional[Decimal] = None
    pending_qty: Optional[Decimal] = None
    pending_value: Optional[Decimal] = None
    fulfillment_status: Optional[str] = None
    po_metadata: Optional[dict] = None
    trial_date: Optional[datetime_date] = Field(None, validation_alias=AliasChoices("trial_date", "trialDate"))
    salesperson_id: Optional[str] = Field(None, max_length=50, validation_alias=AliasChoices("salesperson_id", "salespersonId"))
    remarks: Optional[str] = Field(None, max_length=1000)
    delivery_terms: Optional[str] = Field(None, max_length=100, validation_alias=AliasChoices("delivery_terms", "deliveryTerms"))
    payment_terms: Optional[str] = Field(None, max_length=100, validation_alias=AliasChoices("payment_terms", "paymentTerms"))
    items: Optional[List[SalesOrderItemCreate]] = None

class SalesOrderLineActionRequest(BaseModel):
    reason: str = Field(..., min_length=3, max_length=500)

class SalesOrderResponse(SalesOrderBase):
    id: str
    uuid: Optional[str] = None
    company_id: Optional[str] = None
    branch_id: Optional[str] = None
    created_at: Optional[datetime] = None
    modified_at: Optional[datetime] = None
    is_active: Optional[bool] = True
    is_deleted: Optional[bool] = False
    version: Optional[int] = 1
    items: List[SalesOrderItemResponse] = []
    allocations: List[SalesOrderInvoiceAllocationResponse] = []
    advances: List[SalesOrderAdvanceReceiptResponse] = []
    advance_available_total: Decimal = Decimal("0.00")
    reserved_qty_total: Decimal = Decimal("0.0000")

    model_config = ConfigDict(from_attributes=True)


# ─────────────────────────── Sales Return ───────────────────────────

class SalesReturnItemBase(BaseModel):
    product_id: str = Field(..., max_length=50)
    item_id: Optional[str] = Field(None, max_length=50, validation_alias=AliasChoices("item_id", "itemId"))
    sales_invoice_item_id: Optional[Union[int, str]] = Field(None, validation_alias=AliasChoices("sales_invoice_item_id", "salesInvoiceItemId", "invoice_item_id", "invoiceItemId"))
    code: str = Field(..., max_length=50)
    name: str = Field(..., max_length=255)
    quantity: Decimal = Decimal("1.0000")
    price: Decimal = Field(..., ge=0)
    gst_rate: Decimal = Decimal("18.00")
    tax_amount: Decimal = Decimal("0.00")
    total_amount: Decimal = Field(Decimal("0.00"), ge=0)
    reason_code: Optional[str] = Field(None, max_length=50, validation_alias=AliasChoices("reason_code", "reasonCode"))
    condition: str = Field("GOOD", max_length=20)
    salesperson_id: Optional[str] = Field(None, max_length=50, validation_alias=AliasChoices("salesperson_id", "salespersonId"))

class SalesReturnItemCreate(SalesReturnItemBase):
    pass

class SalesReturnItemResponse(SalesReturnItemBase):
    id: int
    return_id: str

    model_config = ConfigDict(from_attributes=True)


class SalesReturnBase(BaseModel):
    return_no: str = Field(..., max_length=100)
    original_invoice_id: Optional[str] = Field(None, max_length=50, validation_alias=AliasChoices("original_invoice_id", "originalInvoiceId"))
    return_reference_type: str = Field("WITH_REFERENCE", max_length=30, validation_alias=AliasChoices("return_reference_type", "returnReferenceType"))
    exchange_invoice_id: Optional[str] = Field(None, max_length=50, validation_alias=AliasChoices("exchange_invoice_id", "exchangeInvoiceId"))
    credit_note_number: Optional[str] = Field(None, max_length=100)
    date: datetime_date = Field(default_factory=datetime_date.today)
    reason_code: Optional[str] = Field(None, max_length=50, validation_alias=AliasChoices("reason_code", "reasonCode"))
    reason: Optional[str] = None
    customer_id: Optional[str] = Field(None, max_length=50, validation_alias=AliasChoices("customer_id", "customerId"))
    tax_total: Decimal = Decimal("0.00")
    grand_total: Decimal = Decimal("0.00")
    is_interstate: bool = False
    status: str = "Draft"
    refund_mode: Optional[str] = Field("CREDIT_NOTE", validation_alias=AliasChoices("refund_mode", "refundMode"))
    supervisor_auth_token: Optional[str] = Field(None, validation_alias=AliasChoices("supervisor_auth_token", "supervisorAuthToken"))
    supervisor_auth_tokens: Optional[Dict[str, str]] = Field(None, validation_alias=AliasChoices("supervisor_auth_tokens", "supervisorAuthTokens"))
    is_blind_return: Optional[bool] = Field(False, validation_alias=AliasChoices("is_blind_return", "isBlindReturn"))

class SalesReturnCreate(SalesReturnBase):
    id: str = Field(..., max_length=50)
    items: List[SalesReturnItemCreate] = []

class SalesReturnUpdate(BaseModel):
    return_no: Optional[str] = None
    original_invoice_id: Optional[str] = None
    credit_note_number: Optional[str] = None
    date: Optional[datetime_date] = None
    reason: Optional[str] = None
    tax_total: Optional[Decimal] = None
    grand_total: Optional[Decimal] = None
    is_interstate: Optional[bool] = None
    status: Optional[str] = None
    refund_mode: Optional[str] = None
    items: Optional[List[SalesReturnItemCreate]] = None

class SalesReturnResponse(SalesReturnBase):
    id: str
    uuid: Optional[str] = None
    company_id: Optional[str] = None
    branch_id: Optional[str] = None
    customer_id: Optional[str] = None
    customer_name: Optional[str] = None
    created_at: Optional[datetime] = None
    modified_at: Optional[datetime] = None
    is_active: Optional[bool] = True
    is_deleted: Optional[bool] = False
    version: Optional[int] = 1
    idempotency_key: Optional[str] = None
    policy_id: Optional[str] = None
    policy_version: Optional[int] = None
    policy_scope: Optional[str] = None
    policy_snapshot: dict = {}
    items: List[SalesReturnItemResponse] = []

    model_config = ConfigDict(from_attributes=True)


class SalesReturnContextLine(BaseModel):
    invoice_item_id: Optional[str] = None
    product_id: str
    code: str
    name: str
    original_quantity: Decimal
    returned_quantity: Decimal
    remaining_quantity: Decimal
    unit_price: Decimal
    gst_rate: Decimal
    tax_amount: Decimal
    total_amount: Decimal

    model_config = ConfigDict(from_attributes=True)


class SalesReturnContextResponse(BaseModel):
    invoice_id: str
    invoice_no: str
    invoice_date: datetime_date
    status: str
    customer: Optional[Dict[str, Any]] = None
    payment_context: Optional[Dict[str, Any]] = None
    branch_id: Optional[str] = None
    terminal_id: Optional[str] = None
    shift_id: Optional[str] = None
    lines: List[SalesReturnContextLine] = []
    effective_policy: Dict[str, Any] = {}

    model_config = ConfigDict(from_attributes=True)


class SalesReturnPreviewItem(BaseModel):
    product_id: str = Field(..., max_length=50)
    sales_invoice_item_id: Optional[Union[int, str]] = Field(
        None,
        validation_alias=AliasChoices(
            "sales_invoice_item_id",
            "salesInvoiceItemId",
            "invoice_item_id",
            "invoiceItemId",
        ),
    )
    quantity: Decimal = Decimal("0.0000")


class SalesReturnPreviewRequest(BaseModel):
    items: List[SalesReturnPreviewItem] = []
    is_blind_return: bool = False


class SalesReturnPreviewLineResult(BaseModel):
    invoice_item_id: str
    product_id: str
    quantity: Decimal
    tax_amount: Decimal
    total_amount: Decimal


class SalesReturnPreviewResponse(BaseModel):
    invoice_id: str
    lines: List[SalesReturnPreviewLineResult] = []
    tax_total: Decimal
    grand_total: Decimal
    supervisor_threshold: Decimal
    threshold_exceeded: bool
    required_actions: List[str] = []


class BlindReturnPreviewItem(BaseModel):
    product_id: str = Field(..., max_length=50, validation_alias=AliasChoices("product_id", "productId"))
    quantity: Decimal = Decimal("1.0000")
    override_rate: Optional[Decimal] = Field(None, ge=0, validation_alias=AliasChoices("override_rate", "overrideRate"))
    condition: str = Field("GOOD", max_length=20)
    reason_code: Optional[str] = Field(None, max_length=50, validation_alias=AliasChoices("reason_code", "reasonCode"))
    salesperson_id: Optional[str] = Field(None, max_length=50, validation_alias=AliasChoices("salesperson_id", "salespersonId"))


class BlindReturnPreviewRequest(BaseModel):
    customer_id: Optional[str] = Field(None, max_length=50, validation_alias=AliasChoices("customer_id", "customerId"))
    items: List[BlindReturnPreviewItem] = []
    refund_mode: Optional[str] = Field("CREDIT_NOTE", validation_alias=AliasChoices("refund_mode", "refundMode"))


class BlindReturnPreviewLineResult(BaseModel):
    product_id: str
    code: str
    name: str
    quantity: Decimal
    catalog_unit_price: Decimal
    applied_unit_price: Decimal
    gst_rate: Decimal
    tax_amount: Decimal
    total_amount: Decimal
    rate_altered: bool
    lsq_applied: bool


class BlindReturnPreviewResponse(BaseModel):
    lines: List[BlindReturnPreviewLineResult] = []
    tax_total: Decimal
    grand_total: Decimal
    supervisor_threshold: Decimal
    threshold_exceeded: bool
    required_actions: List[str] = []
    allow_rate_alteration_wor: bool
    apply_lsq_for_return_wor: bool
    min_val_for_credit_note: Decimal
    below_min_credit_note_value: bool
    reuse_credit_note: bool


class CustomerInvoiceSummary(BaseModel):
    invoice_id: str
    invoice_no: str
    date: datetime_date
    customer_id: Optional[str] = None
    customer_name: Optional[str] = None
    customer_phone: Optional[str] = None
    grand_total: Decimal
    payment_mode: Optional[str] = None
    status: str
    item_count: int = 0


class CreditNoteResponse(BaseModel):
    id: str
    credit_note_no: str
    sales_return_id: str
    customer_id: Optional[str] = None
    exchange_invoice_id: Optional[str] = None
    issued_amount: Decimal
    redeemed_amount: Decimal
    remaining_balance: Decimal
    status: str
    reuse_allowed: bool
    expires_at: Optional[datetime] = None
    created_at: Optional[datetime] = None

    model_config = ConfigDict(from_attributes=True)


class CreditNoteRedeemRequest(BaseModel):
    invoice_id: str = Field(..., max_length=50, validation_alias=AliasChoices("invoice_id", "invoiceId"))
    amount: Optional[Decimal] = Field(None, gt=0)


class EWayBillCreate(BaseModel):
    id:                 Optional[str] = None
    eway_bill_no:       Optional[str] = None
    invoice_id:         str
    consignment_value:  Optional[Decimal] = Decimal("0.00")
    transporter_id:     Optional[str] = None
    transporter_name:   Optional[str] = None
    transport_mode:     Optional[str] = "Road"
    vehicle_no:         Optional[str] = None
    distance_km:        Optional[Decimal] = Decimal("0.00")
    status:             Optional[str] = "DISPATCHED"

    model_config = ConfigDict(from_attributes=True)


class EWayBillResponse(BaseModel):
    id:                 str
    identity_code:      Optional[str] = None
    eway_bill_no:       str
    invoice_id:         str
    consignment_value:  Decimal
    transporter_id:     Optional[str] = None
    transporter_name:   Optional[str] = None
    transport_mode:     Optional[str] = None
    vehicle_no:         Optional[str] = None
    distance_km:        Optional[Decimal] = None
    status:             str
    created_at:         Optional[datetime] = None

    model_config = ConfigDict(from_attributes=True)
