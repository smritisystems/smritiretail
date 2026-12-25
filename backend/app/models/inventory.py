"""
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 3.22.0
 * Created      : 2026-07-11
 * Modified     : 2026-10-27
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 """

from datetime import date, datetime, timezone
from sqlalchemy import Column, String, Numeric, Boolean, Integer, BigInteger, Index, ForeignKey, Text, text, UniqueConstraint
from sqlalchemy.orm import relationship
from sqlalchemy.dialects.postgresql import ARRAY, JSONB
from ..db.base import BaseEntity

class Product(BaseEntity):
    __tablename__ = "products"

    # Canonical ItemMaster links retained alongside the legacy product identity.
    item_id = Column(String(50), ForeignKey("items.id", ondelete="SET NULL"), nullable=True, index=True)
    item_variant_id = Column(String(50), ForeignKey("item_variants.id", ondelete="SET NULL"), nullable=True, index=True)
    variant_id = Column(BigInteger, autoincrement=True, index=True)
    code = Column(String(50), nullable=False, unique=True)
    name = Column(String(255), nullable=False)
    price = Column(Numeric(15, 2), nullable=False, default=0.00)
    # Cached aggregate stock on hand. Authoritative source of truth is product_batch_stocks
    # (for batch-tracked items) and stock_movements (for standard items). Synchronized via StockSynchronizer.
    stock = Column(Integer, nullable=False, default=0)
    category = Column(String(100), nullable=False, index=True)
    is_favorite = Column(Boolean, default=False)
    barcode = Column(String(100), nullable=True, index=True)
    secondary_barcodes = Column(ARRAY(String), server_default="{}")
    brand = Column(String(100))
    vendor_code = Column(String(100))
    color = Column(String(50))
    size = Column(String(50))
    mrp = Column(Numeric(15, 2), default=0.00, server_default="0.00")
    gst_percentage = Column(Numeric(5, 2), default=18.00, server_default="18.00")
    cess_rate = Column(Numeric(6, 2), nullable=False, default=0.00, server_default="0.00")
    tax_inclusive = Column(Boolean, nullable=False, default=True, server_default=text("true"))
    purchase_tax_rate = Column(Numeric(6, 2), nullable=True)
    itc_eligibility = Column(String(30), nullable=False, default="ELIGIBLE", server_default="ELIGIBLE")
    tax_exempt = Column(Boolean, nullable=False, default=False, server_default=text("false"))
    style_code = Column(String(100))
    buying_price = Column(Numeric(15, 2))
    cost_price = Column(Numeric(15, 2))
    sku = Column(String(100), unique=True)
    hsn_code = Column(String(15), nullable=True)
    pricing_mode = Column(String(30), default="Fixed")
    tracking_mode = Column(String(30), default="Standard")
    variant_template_id = Column(String(50))
    weight_grams = Column(Numeric(10, 2), default=0.00)
    attributes = Column(JSONB, server_default=text("'{}'"), default=dict)
    primary_image_url = Column(String(512))
    gallery_images = Column(ARRAY(String), server_default="{}")
    
    # Extended Enterprise Item Master Attributes
    reserved_stock = Column(Numeric(12, 4), nullable=False, default=0.0000)
    category_code = Column(String(50))
    cbm_m3 = Column(Numeric(10, 4))
    document_number = Column(String(80))
    size_scale_id = Column(String(50))
    sourcing_mode_override = Column(String(30))
    # tenant_id RETIRED — v1497 (2026-09-29): was 0/1899 populated, no write paths.
    # company_id (BaseEntity) is the canonical tenant discriminator for this table.
    workflow_status = Column(String(30), default="Approved")

    __table_args__ = (
        Index("idx_products_attributes", "attributes", postgresql_using="gin"),
        Index("idx_products_variant_id", "variant_id"),
        Index(
            "uq_variant_identity_active",
            "company_id",
            text("lower(style_code)"),
            text("lower(color)"),
            text("lower(size)"),
            unique=True,
            postgresql_where=text("is_deleted = false AND style_code IS NOT NULL AND color IS NOT NULL AND size IS NOT NULL"),
        ),
        Index(
            "uq_company_barcode_active",
            "company_id",
            "barcode",
            unique=True,
            postgresql_where=text("is_deleted = false AND barcode IS NOT NULL"),
        ),
    )


import enum
from datetime import datetime, date
from sqlalchemy import (
    Column, String, Numeric, Boolean, Integer, BigInteger,
    Index, ForeignKey, Text, Date, DateTime, text
)
from sqlalchemy.dialects.postgresql import ARRAY, JSONB
from sqlalchemy.orm import relationship
from ..db.base import BaseEntity


class TransferStatus(str, enum.Enum):
    DRAFT = "DRAFT"
    REQUESTED = "REQUESTED"
    APPROVED = "APPROVED"
    REJECTED = "REJECTED"
    DISPATCHED = "DISPATCHED"
    IN_TRANSIT = "IN_TRANSIT"
    RECEIVED = "RECEIVED"
    PARTIAL = "PARTIAL"
    CANCELLED = "CANCELLED"


class StockMovement(BaseEntity):
    __tablename__ = "stock_movements"

    product_id = Column(String(50), ForeignKey("products.id", ondelete="RESTRICT"), nullable=False, index=True)
    item_id = Column(String(50), ForeignKey("items.id", ondelete="SET NULL"), nullable=True, index=True)
    variant_id = Column(String(50), nullable=True, index=True)
    product_name = Column(String(255), nullable=False)
    sku = Column(String(50), nullable=False)
    quantity = Column(Numeric(10, 2), nullable=False)
    movement_type = Column(String(20), nullable=False) # IN, OUT, ADJUSTMENT, TRANSFER, INWARD_GRN, OUTWARD_SALE, TRANSFER_OUT, TRANSFER_IN
    reference_doc_type = Column(String(50), nullable=True)
    reference_doc_id = Column(String(50), nullable=True)
    warehouse = Column(String(100), nullable=True) # Legacy text reference
    warehouse_id = Column(String(50), ForeignKey("warehouses.id", ondelete="SET NULL"), nullable=True, index=True)
    bin = Column(String(50), nullable=True)
    batch = Column(String(50), nullable=True)
    serial = Column(String(50), nullable=True)
    unit_cost = Column(Numeric(15, 2), nullable=False, server_default="0.00")  # G2: NOT NULL v1549; 0.00 = UNRESOLVED_ZERO_COST
    batch_id = Column(String(50), ForeignKey("item_batches.id", ondelete="SET NULL"), nullable=True, index=True)
    serial_id = Column(String(50), ForeignKey("item_serials.id", ondelete="SET NULL"), nullable=True, index=True)
    location_id = Column(String(50), ForeignKey("item_warehouse_locations.id", ondelete="SET NULL"), nullable=True, index=True)
    remarks = Column(Text, nullable=True)
    user = Column(String(100), nullable=True)
    device = Column(String(100), nullable=True)
    branch = Column(String(100), nullable=True)
    source_module = Column(String(50), nullable=True)
    approval = Column(String(50), nullable=True)
    idempotency_key = Column(String(64), nullable=True, index=True)
    payload_hash = Column(String(64), nullable=True)
    cost_source = Column(String(50), nullable=True)
    business_date = Column(Date, nullable=True, index=True)

    # Tracking Relationships (Phase 5)
    batch_rel = relationship("ItemBatch", foreign_keys=[batch_id], lazy="selectin")
    serial_rel = relationship("ItemSerial", foreign_keys=[serial_id], lazy="selectin")
    location_rel = relationship("ItemWarehouseLocation", foreign_keys=[location_id], lazy="selectin")

    __table_args__ = (
        Index(
            "uq_sm_company_idempotency_key",
            "company_id",
            "idempotency_key",
            unique=True,
            postgresql_where=text("idempotency_key IS NOT NULL"),
        ),
    )


# RETIRED — Phase C (2026-09-16, v6.26.0)
# Table 'stores' formally dropped via Alembic migration v1454_retire_stores_table.py.
# All 5 safety gates passed (Gate 1: 0 rows, Gate 2: 0 write paths, Gate 3: FK severed,
# Gate 4: DDL archived at docs/archive/stores_phase_b_archive_v4.17.0.sql, Gate 5: tests green).
# Canonical replacements are Warehouse and Branch entities.
# class Store(BaseEntity):
#     __tablename__ = "stores"



class Warehouse(BaseEntity):
    __tablename__ = "warehouses"

    code = Column(String(50), nullable=False)
    name = Column(String(200), nullable=False)
    is_transit = Column(Boolean, default=False)
    is_central_godown = Column(Boolean, default=False)
    address = Column(Text, nullable=True)
    city = Column(String(100), nullable=True)
    state = Column(String(100), nullable=True)
    pincode = Column(String(10), nullable=True)
    contact_person = Column(String(100), nullable=True)
    phone = Column(String(20), nullable=True)
    # R-007 (2026-10-27): Governed default-warehouse-per-branch signal.
    # At most ONE active warehouse per (company_id, branch_id) may have this True.
    # The InventoryWarehouseResolver reads this flag during branch-level resolution.
    is_default_for_branch = Column(Boolean, default=False, server_default=text("false"), nullable=False)

    __table_args__ = (
        Index(
            "uq_company_warehouse_code_active",
            "company_id",
            "code",
            unique=True,
            postgresql_where=text("is_deleted = false"),
        ),
        # R-007: Partial unique index — only one warehouse per branch per company can be default.
        Index(
            "uq_warehouse_branch_default",
            "company_id",
            "branch_id",
            unique=True,
            postgresql_where=text("is_default_for_branch = true AND is_deleted = false"),
        ),
    )


class WarehouseLocation(BaseEntity):
    """Reusable warehouse location master for governed bin assignments."""
    __tablename__ = "warehouse_locations"

    warehouse_id = Column(String(50), ForeignKey("warehouses.id", ondelete="CASCADE"), nullable=False, index=True)
    code = Column(String(50), nullable=False)
    name = Column(String(100), nullable=False)
    zone = Column(String(50), nullable=True, default="STORAGE")
    aisle = Column(String(50), nullable=True)
    rack = Column(String(50), nullable=True)
    shelf = Column(String(50), nullable=True)
    bin_code = Column(String(50), nullable=True)
    barcode = Column(String(100), nullable=True, index=True)
    max_capacity_units = Column(Integer, nullable=True, default=100)
    is_locked = Column(Boolean, nullable=False, default=False)

    __table_args__ = (
        UniqueConstraint("warehouse_id", "code", name="uq_warehouse_location_code"),
    )


class ProductBatchStock(BaseEntity):
    __tablename__ = "product_batch_stocks"

    product_id = Column(String(50), ForeignKey("products.id", ondelete="RESTRICT"), nullable=False, index=True)
    variant_id = Column(String(50), nullable=True, index=True)
    warehouse_id = Column(String(50), ForeignKey("warehouses.id", ondelete="RESTRICT"), nullable=False, index=True)
    batch_no = Column(String(100), nullable=False, index=True)
    mfg_date = Column(Date, nullable=True)
    expiry_date = Column(Date, nullable=True, index=True)
    mrp = Column(Numeric(15, 2), nullable=True)
    purchase_rate = Column(Numeric(15, 2), nullable=True)
    sale_rate = Column(Numeric(15, 2), nullable=True)
    
    # Granular inventory state
    quantity = Column(Numeric(12, 4), nullable=False, default=0.0000)          # Total physical on-hand
    reserved_quantity = Column(Numeric(12, 4), nullable=False, default=0.0000) # Committed to pending dispatch
    damaged_quantity = Column(Numeric(12, 4), nullable=False, default=0.0000)  # Quarantined / Damaged
    
    last_counted_date = Column(DateTime(timezone=True), nullable=True)

    __table_args__ = (
        Index(
            "uq_company_wh_prod_batch_active",
            "company_id",
            "warehouse_id",
            "product_id",
            "batch_no",
            unique=True,
            postgresql_where=text("is_deleted = false"),
        ),
    )


class StockTransfer(BaseEntity):
    __tablename__ = "stock_transfers"

    transfer_no = Column(String(100), nullable=False)
    source_warehouse_id = Column(String(50), ForeignKey("warehouses.id", ondelete="RESTRICT"), nullable=False)
    dest_warehouse_id = Column(String(50), ForeignKey("warehouses.id", ondelete="RESTRICT"), nullable=False)
    status = Column(String(30), nullable=False, default=TransferStatus.DRAFT.value)
    
    dispatch_date = Column(DateTime(timezone=True), nullable=True)
    received_date = Column(DateTime(timezone=True), nullable=True)
    
    transporter_name = Column(String(100), nullable=True)
    lr_number = Column(String(100), nullable=True)
    vehicle_number = Column(String(50), nullable=True)
    e_way_bill_no = Column(String(50), nullable=True)
    idempotency_key = Column(String(100), nullable=True, index=True)
    notes = Column(Text, nullable=True)

    # Relationships
    items = relationship("StockTransferItem", back_populates="transfer", cascade="all, delete-orphan", lazy="selectin")

    __table_args__ = (
        Index(
            "uq_company_transfer_no_active",
            "company_id",
            "transfer_no",
            unique=True,
            postgresql_where=text("is_deleted = false"),
        ),
        Index(
            "uq_company_transfer_idempotency_active",
            "company_id",
            "idempotency_key",
            unique=True,
            postgresql_where=text("is_deleted = false AND idempotency_key IS NOT NULL"),
        ),
    )


class StockTransferItem(BaseEntity):
    __tablename__ = "stock_transfer_items"

    transfer_id = Column(String(50), ForeignKey("stock_transfers.id", ondelete="CASCADE"), nullable=False, index=True)
    product_id = Column(String(50), ForeignKey("products.id", ondelete="RESTRICT"), nullable=False)
    batch_no = Column(String(100), nullable=False)
    
    quantity_dispatched = Column(Numeric(12, 4), nullable=False)
    quantity_received = Column(Numeric(12, 4), nullable=False, default=0.0000)
    quantity_shortage = Column(Numeric(12, 4), nullable=False, default=0.0000)
    quantity_damaged = Column(Numeric(12, 4), nullable=False, default=0.0000)
    unit_cost = Column(Numeric(15, 2), nullable=False)
    notes = Column(Text, nullable=True)

    transfer = relationship("StockTransfer", back_populates="items")


class StockAudit(BaseEntity):
    __tablename__ = "stock_audits"

    audit_no = Column(String(100), nullable=False)
    warehouse_id = Column(String(50), ForeignKey("warehouses.id", ondelete="RESTRICT"), nullable=False)
    audit_date = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False)
    status = Column(String(30), nullable=False, default="DRAFT")  # DRAFT, IN_PROGRESS, COMPLETED, CANCELLED
    audit_type = Column(String(30), nullable=False, default="CYCLE_COUNT")  # FULL, CYCLE_COUNT, SPOT_CHECK
    notes = Column(Text, nullable=True)
    reconciled_at = Column(DateTime(timezone=True), nullable=True)
    reconciled_by = Column(String(100), nullable=True)

    warehouse = relationship("Warehouse")
    items = relationship("StockAuditItem", back_populates="audit", cascade="all, delete-orphan", lazy="selectin")

    __table_args__ = (
        Index(
            "uq_company_audit_no_active",
            "company_id",
            "audit_no",
            unique=True,
            postgresql_where=text("is_deleted = false"),
        ),
    )


class StockAuditItem(BaseEntity):
    __tablename__ = "stock_audit_items"

    audit_id = Column(String(50), ForeignKey("stock_audits.id", ondelete="CASCADE"), nullable=False, index=True)
    product_id = Column(String(50), ForeignKey("products.id", ondelete="RESTRICT"), nullable=False)
    batch_no = Column(String(100), nullable=False)
    system_qty = Column(Numeric(12, 4), nullable=False, default=0.0000)
    counted_qty = Column(Numeric(12, 4), nullable=False, default=0.0000)
    variance_qty = Column(Numeric(12, 4), nullable=False, default=0.0000)
    unit_cost = Column(Numeric(15, 2), nullable=False, default=0.00)
    variance_value = Column(Numeric(15, 2), nullable=False, default=0.00)
    discrepancy_reason = Column(String(50), nullable=True)  # DAMAGED, EXPIRED, THEFT_LOSS, SURPLUS_FOUND, COUNTING_ERROR
    is_reconciled = Column(Boolean, nullable=False, default=False)
    notes = Column(Text, nullable=True)

    audit = relationship("StockAudit", back_populates="items")
    product = relationship("Product")

