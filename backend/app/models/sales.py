"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 3.25.0
Created      : 2026-07-11
Modified     : 2026-10-17
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Internal
"""

import uuid as uuid_pkg
from datetime import datetime, timezone
from sqlalchemy import CheckConstraint, Column, String, Numeric, Boolean, Integer, ForeignKey, Date, Text, Index, UniqueConstraint, text
from sqlalchemy import DateTime
from sqlalchemy.orm import relationship, synonym
from sqlalchemy.dialects.postgresql import JSONB
from ..db.base import Base, BaseEntity

class SalesInvoice(BaseEntity):
    __tablename__ = "sales_invoices"
    __table_args__ = (
        UniqueConstraint("company_id", "invoice_no", name="uq_sales_invoices_company_invoice_no"),
    )

    invoice_no   = Column(String(100), nullable=False, index=True)
    identity_code = Column(String(100), nullable=True, unique=True, index=True)
    date         = Column(Date, nullable=False, server_default=text("CURRENT_DATE"), default=lambda: datetime.now(timezone.utc).date())
    customer_id  = Column(String(50), ForeignKey("customers.id", ondelete="RESTRICT"), index=True)
    party_id     = Column(String(50), ForeignKey("parties.id", ondelete="SET NULL"), nullable=True, index=True)
    shift_id     = Column(String(50), ForeignKey("shifts.id",    ondelete="SET NULL"), nullable=True, index=True)
    tax_total    = Column(Numeric(15, 2), default=0.00)
    grand_total  = Column(Numeric(15, 2), nullable=False, default=0.00)
    is_interstate = Column(Boolean, default=False)
    eway_bill_no = Column(String(50))
    payment_mode = Column(String(20), default="CASH")  # CASH | CARD | UPI | CREDIT
    status       = Column(String(20), default="Draft")

    # Transaction Reproducibility & Governance Version Snapshots (P1.5)
    governance_snapshot_id = Column(String(50), nullable=True)
    rule_snapshots = Column(JSONB, server_default=text("'{}'::jsonb"), nullable=False)

    # Historical & Canonical Metadata
    source_type             = Column(String(50), default="LIVE")
    source_system           = Column(String(50))
    source_file             = Column(String(500))
    import_batch_id         = Column(String(100))
    imported_at             = Column(Date)
    import_validation_status = Column(String(50))
    import_validation_notes  = Column(Text)
    sis_code                = Column(String(50))
    pos_state               = Column(String(100))
    reverse_charge          = Column(Boolean, default=False)
    is_reverse_charge       = synonym("reverse_charge")
    po_reference            = Column(String(100))
    customer_po_id          = Column(String(50), ForeignKey("customer_purchase_orders.id", ondelete="SET NULL"), nullable=True, index=True)
    customer_po_number_snapshot = Column(String(100), nullable=True)
    customer_po_date_snapshot = Column(Date, nullable=True)
    source_document_type     = Column(String(30), nullable=True, default="DIRECT")
    source_document_id       = Column(String(50), nullable=True)
    source_document_line_id  = Column(String(50), nullable=True)
    # Phase 2: Operational Sales Channel (MODERN_TRADE, GENERAL_TRADE, B2B_WHOLESALE, POS_RETAIL, ECOMMERCE)
    sales_channel            = Column(String(50), nullable=False, server_default=text("'B2B_WHOLESALE'"), default="B2B_WHOLESALE", index=True)
    customer_name           = Column(String(255))
    customer_gstin          = Column(String(50))
    billing_address         = Column(Text)
    shipping_address        = Column(Text)
    site_name               = Column(String(255))
    # Corporate B2B Customer / Delivery Location / Multi-State GST / Billing Location (Phase 1 & Phase 2F)
    delivery_location_id       = Column(String(50), ForeignKey("customer_delivery_locations.id", ondelete="SET NULL"), nullable=True, index=True)
    delivery_store_code        = Column(String(50), nullable=True, index=True)
    delivery_gstin             = Column(String(15), nullable=True)
    billed_party_gstin_id      = Column(String(50), ForeignKey("customer_gst_registrations.id", ondelete="SET NULL"), nullable=True, index=True)
    billing_location_id        = Column(String(50), ForeignKey("customer_billing_locations.id", ondelete="SET NULL"), nullable=True, index=True)
    billing_store_code         = Column(String(50), nullable=True, index=True)
    delivery_location_snapshot  = Column(JSONB, nullable=True)
    place_of_supply_code       = Column(String(50), nullable=True)
    taxable_value           = Column(Numeric(15, 2))
    rounding_amount         = Column(Numeric(10, 4), default=0.0000)
    amount_in_words         = Column(Text)
    bank_name               = Column(String(100))
    account_no              = Column(String(100))
    ifsc_code               = Column(String(50))
    original_pdf_sha256     = Column(String(64))
    original_pdf_path       = Column(String(500))
    original_pdf_size       = Column(Integer)
    original_pdf_pages      = Column(Integer)

    # E-Invoice & IRP Compliance (Rule 5 & Backend-Driven Compliance State)
    e_invoice_status        = Column(String(50), default="NOT_APPLICABLE")  # NOT_APPLICABLE | PENDING | GENERATED | FAILED
    irn                     = Column(String(100))
    ack_no                  = Column(String(100))
    ack_date                = Column(String(100))
    signed_qr_payload       = Column(Text)
    warehouse_id            = Column(String(50), ForeignKey("warehouses.id", ondelete="RESTRICT"), nullable=True)
    dispatch_from_location_id = Column(String(50), ForeignKey("warehouses.id", ondelete="SET NULL"), nullable=True, index=True)
    dispatch_from_snapshot  = Column(JSONB, nullable=True)

    # v1373 -- Sprint 14/15: Salesperson, Terminal, Payment extension
    salesperson_id   = Column(String(50),    nullable=True, index=True)
    salesperson_code = Column(String(32),    nullable=True)
    salesperson_name = Column(String(255),   nullable=True)
    terminal_id      = Column(String(50),    nullable=True, index=True)
    counter_id       = Column(String(50),    nullable=True)
    paid_amount      = Column(Numeric(15, 2), nullable=False, server_default=text("0"), default=0.00)
    balance_amount   = Column(Numeric(15, 2), nullable=False, server_default=text("0"), default=0.00)
    discount_amount  = Column(Numeric(15, 2), nullable=False, server_default=text("0"), default=0.00)
    net_amount       = Column(Numeric(15, 2), nullable=False, server_default=text("0"), default=0.00)

    # Relationships
    items = relationship("SalesInvoiceItem", back_populates="invoice", cascade="all, delete-orphan")
    delivery_location = relationship("CustomerDeliveryLocation", foreign_keys=[delivery_location_id])
    billed_party_gstin = relationship("CustomerGSTRegistration", foreign_keys=[billed_party_gstin_id])
    billing_location = relationship("CustomerBillingLocation", foreign_keys=[billing_location_id])
    customer_purchase_order = relationship("CustomerPurchaseOrder", foreign_keys=[customer_po_id])
    dispatch_from_location = relationship("Warehouse", foreign_keys=[dispatch_from_location_id])



class SalesInvoiceItem(Base):
    __tablename__ = "sales_invoice_items"

    id = Column(Integer, primary_key=True, autoincrement=True)
    uuid = Column(String(36), default=lambda: str(uuid_pkg.uuid4()), unique=True, nullable=False)
    company_id = Column(String(50), ForeignKey("companies.id", ondelete="RESTRICT"), nullable=True, index=True)
    branch_id = Column(String(50), ForeignKey("branches.id", ondelete="RESTRICT"), nullable=True, index=True)
    is_active = Column(Boolean, default=True)
    is_deleted = Column(Boolean, default=False, index=True)
    deleted_at = Column(DateTime(timezone=True), nullable=True)
    deleted_by = Column(String(100), nullable=True)
    version = Column(Integer, default=1)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    modified_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), onupdate=lambda: datetime.now(timezone.utc))
    created_by = Column(String(100), nullable=True)
    updated_by = Column(String(100), nullable=True)
    invoice_id = Column(String(50), ForeignKey("sales_invoices.id", ondelete="CASCADE"), nullable=False, index=True)
    product_id = Column(String(50), ForeignKey("products.id", ondelete="RESTRICT"))
    item_id = Column(String(50), ForeignKey("items.id", ondelete="SET NULL"), nullable=True, index=True)
    variant_id = Column(String(50), nullable=True, index=True)
    code = Column(String(50), nullable=False)
    name = Column(String(255), nullable=False)
    batch_no = Column(String(100), nullable=True)
    quantity = Column(Numeric(12, 4), nullable=False, default=1.0000)
    price = Column(Numeric(15, 2), nullable=False)
    hsn_code = Column(String(15))
    gst_rate = Column(Numeric(5, 2), default=18.00)
    tax_amount = Column(Numeric(15, 2), default=0.00)
    total_amount = Column(Numeric(15, 2), nullable=False)
    mrp          = Column(Numeric(15, 2))
    disc_pct     = Column(Numeric(7, 4))
    taxable_value = Column(Numeric(15, 2))
    igst_amount  = Column(Numeric(15, 2), default=0.00)
    cgst_amount  = Column(Numeric(15, 2), default=0.00)
    sgst_amount  = Column(Numeric(15, 2), default=0.00)
    line_no      = Column(Integer)
    customer_po_line_id = Column(String(50), ForeignKey("customer_purchase_order_lines.id", ondelete="SET NULL"), nullable=True, index=True)
    source_line_type = Column(String(30), nullable=True)
    source_line_id = Column(String(50), nullable=True)
    is_tax_inclusive = Column(Boolean, nullable=False, default=True, server_default=text("true"))

    # Line-Level Sales Staff Attribution (Phase 2)
    salesperson_id = Column(String(50), nullable=True, index=True)
    salesperson_code = Column(String(32), nullable=True)
    salesperson_name = Column(String(255), nullable=True)

    # Tracking Foreign Keys (Phase 5)
    batch_id = Column(String(50), ForeignKey("item_batches.id", ondelete="SET NULL"), nullable=True, index=True)
    serial_id = Column(String(50), ForeignKey("item_serials.id", ondelete="SET NULL"), nullable=True, index=True)
    warehouse_location_id = Column(String(50), ForeignKey("item_warehouse_locations.id", ondelete="SET NULL"), nullable=True, index=True)

    # Relationships
    invoice = relationship("SalesInvoice", back_populates="items")
    batch = relationship("ItemBatch", foreign_keys=[batch_id], lazy="selectin")
    serial = relationship("ItemSerial", foreign_keys=[serial_id], lazy="selectin")
    warehouse_location = relationship("ItemWarehouseLocation", foreign_keys=[warehouse_location_id], lazy="selectin")


class SalesQuotation(BaseEntity):
    __tablename__ = "sales_quotations"
    __table_args__ = (
        UniqueConstraint("company_id", "quotation_no", name="uq_sales_quotations_company_quotation_no"),
    )

    quotation_no  = Column(String(100), nullable=False, index=True)
    date          = Column(Date, nullable=False, server_default=text("CURRENT_DATE"), default=lambda: datetime.now(timezone.utc).date())
    customer_name = Column(String(255), nullable=False)
    tax_total     = Column(Numeric(15, 2), default=0.00)
    grand_total   = Column(Numeric(15, 2), nullable=False, default=0.00)
    status        = Column(String(20), default="Draft")  # Draft | Submitted | Approved | Rejected | Cancelled | Converted
    sales_order_id = Column(String(50), nullable=True)

    # Relationships
    items = relationship("SalesQuotationItem", back_populates="quotation", cascade="all, delete-orphan")


class SalesQuotationItem(Base):
    __tablename__ = "sales_quotation_items"

    id = Column(Integer, primary_key=True, autoincrement=True)
    uuid = Column(String(36), default=lambda: str(uuid_pkg.uuid4()), unique=True, nullable=False)
    company_id = Column(String(50), ForeignKey("companies.id", ondelete="RESTRICT"), nullable=True, index=True)
    branch_id = Column(String(50), ForeignKey("branches.id", ondelete="RESTRICT"), nullable=True, index=True)
    is_active = Column(Boolean, default=True)
    is_deleted = Column(Boolean, default=False, index=True)
    deleted_at = Column(DateTime(timezone=True), nullable=True)
    deleted_by = Column(String(100), nullable=True)
    version = Column(Integer, default=1)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    modified_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), onupdate=lambda: datetime.now(timezone.utc))
    created_by = Column(String(100), nullable=True)
    updated_by = Column(String(100), nullable=True)
    quotation_id = Column(String(50), ForeignKey("sales_quotations.id", ondelete="CASCADE"), nullable=False, index=True)
    product_id   = Column(String(50), ForeignKey("products.id", ondelete="RESTRICT"))
    item_id      = Column(String(50), ForeignKey("items.id", ondelete="SET NULL"), nullable=True, index=True)
    variant_id   = Column(String(50), nullable=True, index=True)
    code         = Column(String(50), nullable=False)
    name         = Column(String(255), nullable=False)
    quantity     = Column(Numeric(12, 4), nullable=False, default=1.0000)
    price        = Column(Numeric(15, 2), nullable=False)
    hsn_code     = Column(String(15))
    gst_rate     = Column(Numeric(5, 2), default=18.00)
    tax_amount   = Column(Numeric(15, 2), default=0.00)
    total_amount = Column(Numeric(15, 2), nullable=False)
    reason_code  = Column(String(50), nullable=True)
    condition    = Column(String(20), nullable=False, server_default="GOOD", default="GOOD")
    salesperson_id = Column(String(50), nullable=True)

    # Relationships
    quotation = relationship("SalesQuotation", back_populates="items")


class SalesOrder(BaseEntity):
    __tablename__ = "sales_orders"
    __table_args__ = (
        UniqueConstraint("company_id", "order_no", name="uq_sales_orders_company_order_no"),
    )

    order_no           = Column(String(100), nullable=False, index=True)
    date               = Column(Date, nullable=False, server_default=text("CURRENT_DATE"), default=lambda: datetime.now(timezone.utc).date())
    customer_name      = Column(String(255), nullable=False)
    tax_total          = Column(Numeric(15, 2), default=0.00)
    grand_total        = Column(Numeric(15, 2), nullable=False, default=0.00)
    status             = Column(String(20), default="Draft")  # Draft | Submitted | Approved | Rejected | Confirmed | Shipped | Cancelled
    source_quotation_id = Column(String(50), nullable=True)

    # Extended Historical PO & Execution Metadata
    po_number          = Column(String(100), index=True)
    po_date            = Column(Date)
    delivery_date      = Column(Date)
    site_code          = Column(String(50))
    site_name          = Column(String(255))
    delivery_address   = Column(Text)
    vendor_code        = Column(String(50))
    customer_id        = Column(String(50), ForeignKey("customers.id", ondelete="RESTRICT"), nullable=True, index=True)
    customer_gstin     = Column(String(50))
    basic_total        = Column(Numeric(15, 2), default=0.00)
    is_interstate      = Column(Boolean, default=True)
    total_qty          = Column(Numeric(15, 4), default=0.0000)
    billed_qty         = Column(Numeric(15, 4), default=0.0000)
    billed_value       = Column(Numeric(15, 2), default=0.00)
    pending_qty        = Column(Numeric(15, 4), default=0.0000)
    pending_value      = Column(Numeric(15, 2), default=0.00)
    fulfillment_status = Column(String(50), default="UNFULFILLED")  # UNFULFILLED | PARTIALLY_BILLED | FULLY_BILLED
    po_metadata        = Column(JSONB, server_default=text("'{}'::jsonb"), nullable=False)
    trial_date         = Column(Date, nullable=True)
    advance_paid_total = Column(Numeric(15, 2), nullable=False, default=0.00)
    advance_adjusted_total = Column(Numeric(15, 2), nullable=False, default=0.00)
    salesperson_id     = Column(String(50), nullable=True)
    remarks            = Column(Text, nullable=True)
    delivery_terms     = Column(String(100), nullable=True)
    payment_terms      = Column(String(100), nullable=True)

    # Relationships
    items = relationship("SalesOrderItem", back_populates="order", cascade="all, delete-orphan")
    allocations = relationship("SalesOrderInvoiceAllocation", back_populates="order", cascade="all, delete-orphan")
    reservations = relationship("SalesOrderReservation", back_populates="order", cascade="all, delete-orphan")
    advances = relationship("SalesOrderAdvanceReceipt", back_populates="order", order_by="SalesOrderAdvanceReceipt.received_at.desc()")

    @property
    def advance_available_total(self):
        from decimal import Decimal
        paid = Decimal(str(self.advance_paid_total or 0))
        adj = Decimal(str(self.advance_adjusted_total or 0))
        return max(Decimal("0.00"), paid - adj)

    @property
    def reserved_qty_total(self):
        from decimal import Decimal
        if not self.reservations:
            return Decimal("0.0000")
        total = Decimal("0.0000")
        for r in self.reservations:
            if not getattr(r, "is_deleted", False) and str(getattr(r, "status", "")) in {"ACTIVE", "PARTIAL"}:
                rem = Decimal(str(r.reserved_quantity or 0)) - Decimal(str(r.released_quantity or 0)) - Decimal(str(r.consumed_quantity or 0))
                if rem > 0:
                    total += rem
        return total


class SalesOrderItem(Base):
    __tablename__ = "sales_order_items"

    id = Column(Integer, primary_key=True, autoincrement=True)
    uuid = Column(String(36), default=lambda: str(uuid_pkg.uuid4()), unique=True, nullable=False)
    company_id = Column(String(50), ForeignKey("companies.id", ondelete="RESTRICT"), nullable=True, index=True)
    branch_id = Column(String(50), ForeignKey("branches.id", ondelete="RESTRICT"), nullable=True, index=True)
    is_active = Column(Boolean, default=True)
    is_deleted = Column(Boolean, default=False, index=True)
    deleted_at = Column(DateTime(timezone=True), nullable=True)
    deleted_by = Column(String(100), nullable=True)
    version = Column(Integer, default=1)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    modified_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), onupdate=lambda: datetime.now(timezone.utc))
    created_by = Column(String(100), nullable=True)
    updated_by = Column(String(100), nullable=True)
    order_id     = Column(String(50), ForeignKey("sales_orders.id", ondelete="CASCADE"), nullable=False, index=True)
    product_id   = Column(String(50), ForeignKey("products.id", ondelete="RESTRICT"))
    item_id      = Column(String(50), ForeignKey("items.id", ondelete="SET NULL"), nullable=True, index=True)
    variant_id   = Column(String(50), nullable=True, index=True)
    code         = Column(String(50), nullable=False)
    name         = Column(String(255), nullable=False)
    quantity     = Column(Numeric(12, 4), nullable=False, default=1.0000)
    price        = Column(Numeric(15, 2), nullable=False)
    discount_percent = Column(Numeric(5, 2), nullable=False, server_default=text("0"), default=0.00)
    discount_amount = Column(Numeric(15, 2), nullable=False, server_default=text("0"), default=0.00)
    hsn_code     = Column(String(15))
    gst_rate     = Column(Numeric(5, 2), default=18.00)
    tax_amount   = Column(Numeric(15, 2), default=0.00)
    total_amount = Column(Numeric(15, 2), nullable=False)
    reason_code  = Column(String(50), nullable=True)
    condition    = Column(String(20), nullable=False, server_default="GOOD", default="GOOD")
    salesperson_id = Column(String(50), nullable=True)

    # Extended PO Line Identifiers
    sr_no        = Column(Integer)
    article_no   = Column(String(50))
    ean          = Column(String(50))
    vendor_style = Column(String(100))
    color        = Column(String(50))
    size         = Column(String(50))
    uom          = Column(String(20), default="EA")
    mrp          = Column(Numeric(15, 2))
    base_cost    = Column(Numeric(15, 2))
    taxable_value = Column(Numeric(15, 2))
    igst_amount  = Column(Numeric(15, 2), default=0.00)
    cgst_amount  = Column(Numeric(15, 2), default=0.00)
    sgst_amount  = Column(Numeric(15, 2), default=0.00)
    line_total   = Column(Numeric(15, 2))
    delivery_date = Column(Date)
    site_code    = Column(String(50))
    billed_quantity = Column(Numeric(12, 4), nullable=False, default=0.0000)
    pending_quantity = Column(Numeric(12, 4), nullable=False, default=0.0000)
    overbilled_quantity = Column(Numeric(12, 4), nullable=False, default=0.0000)
    line_status = Column(String(30), nullable=False, default="OPEN")  # OPEN | PARTIALLY_BILLED | BILLED | CLOSED | CANCELLED
    closure_reason = Column(Text, nullable=True)
    closed_at = Column(DateTime(timezone=True), nullable=True)
    closed_by = Column(String(100), nullable=True)
    measurements_json = Column(JSONB, nullable=True)
    item_remarks = Column(String(500), nullable=True)
    linked_purchase_order_id = Column(String(50), ForeignKey("purchase_orders.id", ondelete="SET NULL"), nullable=True)

    # Relationships
    order = relationship("SalesOrder", back_populates="items")


class SalesOrderInvoiceAllocation(BaseEntity):
    """
    Tracks invoice allocation details against Sales Orders / Historical POs.
    """
    __tablename__ = "sales_order_invoice_allocations"

    order_id     = Column(String(50), ForeignKey("sales_orders.id", ondelete="CASCADE"), nullable=False, index=True)
    order_no     = Column(String(100), nullable=False, index=True)
    po_number    = Column(String(100), nullable=False, index=True)
    invoice_id   = Column(String(50), ForeignKey("sales_invoices.id", ondelete="RESTRICT"), nullable=False, index=True)
    invoice_no   = Column(String(100), nullable=False, index=True)
    invoice_date = Column(Date, nullable=False)

    # Allocation Metrics
    po_quantity      = Column(Numeric(15, 4), nullable=False, default=0.0000)
    po_value         = Column(Numeric(15, 2), nullable=False, default=0.00)
    billed_quantity  = Column(Numeric(15, 4), nullable=False, default=0.0000)
    billed_value     = Column(Numeric(15, 2), nullable=False, default=0.00)
    pending_quantity = Column(Numeric(15, 4), nullable=False, default=0.0000)
    pending_value    = Column(Numeric(15, 2), nullable=False, default=0.00)
    status           = Column(String(50), default="ALLOCATED")  # ALLOCATED | PARTIAL | FULLY_BILLED
    allocation_metadata = Column(JSONB, server_default=text("'{}'::jsonb"), nullable=False)

    # Relationships
    order = relationship("SalesOrder", back_populates="allocations")
    invoice = relationship("SalesInvoice")


class SalesOrderReservation(BaseEntity):
    """Auditable barcode-keyed inventory reservation for one Sales Order line."""
    __tablename__ = "sales_order_reservations"
    __table_args__ = (
        Index(
            "uq_so_reservation_active_line",
            "order_item_id",
            unique=True,
            postgresql_where=text("status IN ('ACTIVE', 'PARTIAL') AND is_deleted = false"),
        ),
        Index("ix_so_reservation_barcode_active", "company_id", "barcode", "status"),
    )

    order_id = Column(String(50), ForeignKey("sales_orders.id", ondelete="CASCADE"), nullable=False, index=True)
    order_item_id = Column(Integer, ForeignKey("sales_order_items.id", ondelete="CASCADE"), nullable=False, index=True)
    product_id = Column(String(50), ForeignKey("products.id", ondelete="RESTRICT"), nullable=False, index=True)
    barcode = Column(String(100), nullable=False, index=True)
    requested_quantity = Column(Numeric(12, 4), nullable=False)
    reserved_quantity = Column(Numeric(12, 4), nullable=False, default=0.0000)
    released_quantity = Column(Numeric(12, 4), nullable=False, default=0.0000)
    consumed_quantity = Column(Numeric(12, 4), nullable=False, default=0.0000)
    status = Column(String(20), nullable=False, default="ACTIVE")  # ACTIVE | PARTIAL | RELEASED | CONSUMED
    idempotency_key = Column(String(100), nullable=False, index=True)
    warehouse_id = Column(String(50), nullable=True, index=True)
    release_reason = Column(Text, nullable=True)
    metadata_json = Column(JSONB, nullable=False, server_default=text("'{}'::jsonb"))

    order = relationship("SalesOrder", back_populates="reservations")


class SalesOrderAdvanceReceipt(BaseEntity):
    """Auditable advance deposit receipt tied to a Sales Order and adjusted against final invoices."""
    __tablename__ = "sales_order_advance_receipts"
    __table_args__ = (
        UniqueConstraint("company_id", "receipt_no", name="uq_so_adv_company_receipt_no"),
        CheckConstraint("amount > 0", name="ck_so_adv_positive_amount"),
        CheckConstraint("adjusted_amount >= 0 AND adjusted_amount <= amount", name="ck_so_adv_adjusted_bounds"),
        CheckConstraint("refunded_amount >= 0 AND refunded_amount <= amount", name="ck_so_adv_refunded_bounds"),
        CheckConstraint("adjusted_amount + refunded_amount <= amount", name="ck_so_adv_total_settlement_bounds"),
        CheckConstraint(
            "status IN ('ACTIVE', 'PARTIAL', 'ADJUSTED', 'REFUNDED', 'CANCELLED')",
            name="ck_so_adv_status",
        ),
        Index("idx_so_adv_company_order", "company_id", "order_id"),
        Index("idx_so_adv_company_status", "company_id", "status"),
    )

    order_id = Column(String(50), ForeignKey("sales_orders.id", ondelete="RESTRICT"), nullable=False, index=True)
    customer_id = Column(String(50), ForeignKey("customers.id", ondelete="RESTRICT"), nullable=True)
    shift_id = Column(String(50), ForeignKey("shifts.id", ondelete="RESTRICT"), nullable=True)
    payment_mode_id = Column(String(50), ForeignKey("payment_modes.id", ondelete="RESTRICT"), nullable=True)
    receipt_no = Column(String(60), nullable=False)
    reason_code = Column(String(50), nullable=False, default="ADV-RCPT")
    tender_type = Column(String(30), nullable=False)  # CASH | CARD | UPI | CHEQUE
    amount = Column(Numeric(15, 2), nullable=False)
    adjusted_amount = Column(Numeric(15, 2), nullable=False, default=0.00)
    refunded_amount = Column(Numeric(15, 2), nullable=False, default=0.00)
    reference_no = Column(String(120), nullable=True)
    remarks = Column(Text, nullable=True)
    status = Column(String(30), nullable=False, default="ACTIVE")  # ACTIVE | PARTIAL | ADJUSTED | REFUNDED | CANCELLED
    received_by = Column(String(50), nullable=True)
    received_at = Column(DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc))
    adjusted_invoice_id = Column(String(50), ForeignKey("sales_invoices.id", ondelete="SET NULL"), nullable=True)

    order = relationship("SalesOrder", back_populates="advances")



class SalesReturn(BaseEntity):
    __tablename__ = "sales_returns"
    __table_args__ = (
        UniqueConstraint("company_id", "return_no", name="uq_sales_returns_company_return_no"),
    )

    return_no              = Column(String(100), nullable=False, index=True)
    original_invoice_id    = Column(String(50), ForeignKey("sales_invoices.id", ondelete="RESTRICT"), nullable=True, index=True)
    return_reference_type  = Column(String(30), nullable=False, server_default="WITH_REFERENCE", default="WITH_REFERENCE")
    exchange_invoice_id    = Column(String(50), ForeignKey("sales_invoices.id", ondelete="SET NULL"), nullable=True, index=True)
    credit_note_number     = Column(String(100), nullable=True)
    date                   = Column(Date, nullable=False, server_default=text("CURRENT_DATE"), default=lambda: datetime.now(timezone.utc).date())
    reason_code            = Column(String(50), nullable=True)
    reason                 = Column(Text, nullable=True)
    tax_total          = Column(Numeric(15, 2), default=0.00)
    grand_total        = Column(Numeric(15, 2), nullable=False, default=0.00)
    is_interstate      = Column(Boolean, default=False)
    status             = Column(String(20), default="Draft")  # Draft | Submitted | Approved | Cancelled
    customer_id        = Column(String(50),    nullable=True, index=True)  # v1374: denorm from orig invoice
    idempotency_key    = Column(String(100), nullable=True, index=True)
    policy_id          = Column(String(100), nullable=True)
    policy_version     = Column(Integer, nullable=True)
    policy_scope       = Column(String(100), nullable=True)
    policy_snapshot    = Column(JSONB, nullable=False, server_default=text("'{}'::jsonb"))

    # Relationships
    items = relationship("SalesReturnItem", back_populates="sales_return", cascade="all, delete-orphan")


class SalesReturnItem(Base):
    __tablename__ = "sales_return_items"

    id = Column(Integer, primary_key=True, autoincrement=True)
    uuid = Column(String(36), default=lambda: str(uuid_pkg.uuid4()), unique=True, nullable=False)
    company_id = Column(String(50), ForeignKey("companies.id", ondelete="RESTRICT"), nullable=True, index=True)
    branch_id = Column(String(50), ForeignKey("branches.id", ondelete="RESTRICT"), nullable=True, index=True)
    is_active = Column(Boolean, default=True)
    is_deleted = Column(Boolean, default=False, index=True)
    deleted_at = Column(DateTime(timezone=True), nullable=True)
    deleted_by = Column(String(100), nullable=True)
    version = Column(Integer, default=1)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    modified_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), onupdate=lambda: datetime.now(timezone.utc))
    created_by = Column(String(100), nullable=True)
    updated_by = Column(String(100), nullable=True)
    return_id    = Column(String(50), ForeignKey("sales_returns.id", ondelete="CASCADE"), nullable=False, index=True)
    sales_invoice_item_id = Column(Integer, ForeignKey("sales_invoice_items.id", ondelete="SET NULL"), nullable=True, index=True)
    product_id   = Column(String(50), ForeignKey("products.id", ondelete="RESTRICT"))
    item_id      = Column(String(50), ForeignKey("items.id", ondelete="SET NULL"), nullable=True, index=True)
    variant_id   = Column(String(50), nullable=True, index=True)
    code         = Column(String(50), nullable=False)
    name         = Column(String(255), nullable=False)
    quantity     = Column(Numeric(12, 4), nullable=False, default=1.0000)
    price        = Column(Numeric(15, 2), nullable=False)
    gst_rate     = Column(Numeric(5, 2), default=18.00)
    tax_amount   = Column(Numeric(15, 2), default=0.00)
    total_amount = Column(Numeric(15, 2), nullable=False)
    reason_code  = Column(String(50), nullable=True)
    condition    = Column(String(20), nullable=False, server_default="GOOD", default="GOOD")
    salesperson_id = Column(String(50), nullable=True)

    # Tracking Foreign Keys (Phase 5)
    batch_id     = Column(String(50), ForeignKey("item_batches.id", ondelete="SET NULL"), nullable=True, index=True)
    serial_id    = Column(String(50), ForeignKey("item_serials.id", ondelete="SET NULL"), nullable=True, index=True)

    # Relationships
    sales_return = relationship("SalesReturn", back_populates="items")
    batch        = relationship("ItemBatch", foreign_keys=[batch_id], lazy="selectin")
    serial       = relationship("ItemSerial", foreign_keys=[serial_id], lazy="selectin")


class InvoiceCustomerChangeLog(BaseEntity):
    """
    Audit ledger tracking mid-bill customer switch events (Alt+M).
    Captures old customer, new customer, cart subtotal, line count, and promotion re-evaluation diffs.
    """
    __tablename__ = "invoice_customer_change_logs"

    session_id             = Column(String(100), nullable=False, index=True)
    draft_invoice_id       = Column(String(100), nullable=True)
    old_customer_id        = Column(String(50), nullable=True)
    old_customer_name      = Column(String(255), nullable=True)
    old_customer_group     = Column(String(100), nullable=True)
    new_customer_id        = Column(String(50), nullable=False)
    new_customer_name      = Column(String(255), nullable=False)
    new_customer_group     = Column(String(100), nullable=True)
    line_items_count       = Column(Integer, nullable=False, default=0)
    cart_subtotal          = Column(Numeric(15, 2), nullable=False, default=0.00)
    promotions_reevaluated = Column(Boolean, nullable=False, default=True)
    promo_diff_summary     = Column(JSONB, nullable=True)
    changed_by             = Column(String(50), nullable=False)
    changed_at             = Column(DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc))


class CreditNote(BaseEntity):
    """
    Canonical redeemable Credit Note ledger issued on sales returns (referenced or blind).
    Supports atomic partial/full redemption during POS exchange billing and balance carryover
    when ReUseCreditNote is enabled.
    """
    __tablename__ = "credit_notes"
    __table_args__ = (
        UniqueConstraint("company_id", "credit_note_no", name="uq_credit_notes_company_no"),
    )

    credit_note_no      = Column(String(100), nullable=False, index=True)
    sales_return_id     = Column(String(50), ForeignKey("sales_returns.id", ondelete="RESTRICT"), nullable=False, index=True)
    customer_id         = Column(String(50), ForeignKey("customers.id", ondelete="SET NULL"), nullable=True, index=True)
    exchange_invoice_id = Column(String(50), ForeignKey("sales_invoices.id", ondelete="SET NULL"), nullable=True, index=True)
    issued_amount       = Column(Numeric(15, 2), nullable=False)
    redeemed_amount     = Column(Numeric(15, 2), nullable=False, server_default="0.00", default=0.00)
    remaining_balance   = Column(Numeric(15, 2), nullable=False)
    status              = Column(String(25), nullable=False, server_default="OPEN", default="OPEN")
    reuse_allowed       = Column(Boolean, nullable=False, default=True)
    expires_at          = Column(DateTime(timezone=True), nullable=True)

    sales_return = relationship("SalesReturn", foreign_keys=[sales_return_id], lazy="selectin")
