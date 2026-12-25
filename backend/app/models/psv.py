"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 6.17.0
Created      : 2026-07-16
Modified     : 2026-10-16
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Internal
"""

from datetime import UTC, datetime

from sqlalchemy import (
    Boolean,
    Column,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    JSON,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    text,
)
from sqlalchemy.dialects.postgresql import ARRAY
from sqlalchemy.orm import relationship

from ..db.base import Base, BaseEntity


class PSVParty(Base):
    __tablename__ = "psv_parties"
    __table_args__ = (
        Index(
            "uq_psv_parties_company_deliv_loc",
            "company_id", "delivery_location_id",
            unique=True,
            postgresql_where=text("delivery_location_id IS NOT NULL"),
        ),
        Index(
            "uq_psv_parties_company_cust_store",
            "company_id", "host_customer_id", "store_code",
            unique=True,
            postgresql_where=text("host_customer_id IS NOT NULL AND store_code IS NOT NULL"),
        ),
    )

    id = Column(String(50), primary_key=True)
    company_id = Column(String(50), ForeignKey("companies.id", ondelete="RESTRICT"), nullable=True, index=True)
    branch_id = Column(String(50), ForeignKey("branches.id", ondelete="RESTRICT"), nullable=True, index=True)
    host_customer_id = Column(String(50), ForeignKey("customers.id", ondelete="RESTRICT"), nullable=True, index=True)
    delivery_location_id = Column(
        String(50),
        ForeignKey("customer_delivery_locations.id", ondelete="RESTRICT"),
        nullable=True,
        index=True,
    )
    store_code = Column(String(50), nullable=True, index=True)
    store_name_snapshot = Column(String(255), nullable=True)
    stock_model = Column(String(30), nullable=False, default="OUTRIGHT_SALE")
    name = Column(String(255), nullable=False)
    location = Column(String(255), nullable=False)
    stock_count = Column(Integer, default=0)
    sell_through = Column(Numeric(5, 2), default=0.00)
    weeks_of_cover = Column(Numeric(5, 2), default=0.00)
    capital_locked = Column(Numeric(15, 2), default=0.00)
    status = Column(String(20), default="Healthy")
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(UTC))
    modified_at = Column(
        DateTime(timezone=True),
        default=lambda: datetime.now(UTC),
        onupdate=lambda: datetime.now(UTC),
    )

    sku_tracking = relationship("PSVPartySkuTracking", back_populates="party", lazy="selectin")


class PSVPartySkuTracking(Base):
    __tablename__ = "psv_sku_tracking"

    id = Column(Integer, primary_key=True, autoincrement=True)
    party_id = Column(String(50), ForeignKey("psv_parties.id", ondelete="CASCADE"), nullable=False)
    product_id = Column(String(50), ForeignKey("products.id", ondelete="RESTRICT"), nullable=True)
    sku = Column(String(100), nullable=False)
    invoiced_qty = Column(Integer, default=0)
    confirmed_sold_qty = Column(Integer, default=0)
    returned_qty = Column(Integer, default=0)

    party = relationship("PSVParty", back_populates="sku_tracking", lazy="selectin")
    product = relationship("Product", lazy="joined")


class PSVReceipt(Base):
    __tablename__ = "psv_receipts"
    __table_args__ = (
        UniqueConstraint("company_id", "receipt_number", name="uq_psv_receipts_company_number"),
        UniqueConstraint("company_id", "client_idempotency_key", name="uq_psv_receipts_company_idempotency"),
        Index("idx_psv_receipts_company_status_date", "company_id", "status", "submitted_at"),
    )

    receipt_id = Column(String(50), primary_key=True)
    receipt_number = Column(String(50), nullable=False)
    company_id = Column(String(50), ForeignKey("companies.id", ondelete="RESTRICT"), nullable=False, index=True)
    invoice_id = Column(String(50), ForeignKey("sales_invoices.id", ondelete="RESTRICT"), nullable=False, index=True)
    invoice_no = Column(String(50), nullable=False)
    psv_party_id = Column(String(50), nullable=False, index=True)
    party_name_snapshot = Column(String(255), nullable=False)
    client_idempotency_key = Column(String(100), nullable=False)
    request_hash = Column(String(64), nullable=False)
    status = Column(String(30), nullable=False, default="AWAITING_APPROVAL", index=True)
    receipt_reference = Column(String(100), nullable=True)
    remarks = Column(Text, nullable=True)
    submitted_by = Column(String(50), nullable=False)
    reviewed_by = Column(String(50), nullable=True)
    review_remarks = Column(Text, nullable=True)
    revision_of_receipt_id = Column(
        String(50),
        ForeignKey("psv_receipts.receipt_id", ondelete="RESTRICT"),
        nullable=True,
        index=True,
    )
    submitted_at = Column(DateTime(timezone=True), nullable=False)
    reviewed_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(UTC))

    company = relationship("Company", lazy="select")
    invoice = relationship("SalesInvoice", lazy="select")
    lines = relationship(
        "PSVReceiptLine",
        back_populates="receipt",
        lazy="selectin",
        cascade="all, delete-orphan",
    )
    events = relationship("PSVStockEvent", back_populates="receipt", lazy="selectin")


class PSVReceiptLine(Base):
    __tablename__ = "psv_receipt_lines"
    __table_args__ = (
        UniqueConstraint("receipt_id", "invoice_line_id", name="uq_psv_receipt_lines_receipt_invoice_line"),
        Index("idx_psv_receipt_lines_invoice_line", "invoice_line_id"),
    )

    receipt_line_id = Column(String(50), primary_key=True)
    receipt_id = Column(
        String(50),
        ForeignKey("psv_receipts.receipt_id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    invoice_line_id = Column(String(50), nullable=False)
    sku = Column(String(100), nullable=False)
    product_name = Column(String(255), nullable=False)
    style_code = Column(String(100), nullable=True)
    color = Column(String(100), nullable=True)
    size = Column(String(100), nullable=True)
    expected_qty = Column(Numeric(12, 4), nullable=False, default=0)
    good_qty = Column(Numeric(12, 4), nullable=False, default=0)
    damaged_qty = Column(Numeric(12, 4), nullable=False, default=0)
    damaged_reason = Column(Text, nullable=True)
    scanned_barcode_counts = Column(JSON, nullable=False, default=dict)
    prefilled_barcode_counts = Column(JSON, nullable=False, default=dict)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(UTC))

    receipt = relationship("PSVReceipt", back_populates="lines", lazy="select")


class PSVPartnerSalesReport(Base):
    __tablename__ = "psv_partner_sales_reports"
    __table_args__ = (
        UniqueConstraint(
            "company_id",
            "psv_party_id",
            "report_fingerprint",
            name="uq_psv_sales_reports_company_party_fingerprint",
        ),
        UniqueConstraint(
            "company_id",
            "psv_party_id",
            "period_start",
            "period_end",
            "revision_no",
            name="uq_psv_sales_reports_company_party_period_revision",
        ),
        Index("idx_psv_sales_reports_company_status_date", "company_id", "status", "submitted_at"),
    )

    report_id = Column(String(50), primary_key=True)
    company_id = Column(String(50), ForeignKey("companies.id", ondelete="RESTRICT"), nullable=False, index=True)
    psv_party_id = Column(String(50), ForeignKey("psv_parties.id", ondelete="RESTRICT"), nullable=False, index=True)
    party_name_snapshot = Column(String(255), nullable=False)
    period_start = Column(Date, nullable=False)
    period_end = Column(Date, nullable=False)
    report_fingerprint = Column(String(64), nullable=False)
    revision_no = Column(Integer, nullable=False, default=0)
    revision_of_report_id = Column(
        String(50),
        ForeignKey("psv_partner_sales_reports.report_id", ondelete="RESTRICT"),
        nullable=True,
        index=True,
    )
    status = Column(String(30), nullable=False, default="AWAITING_APPROVAL", index=True)
    submitted_by = Column(String(50), nullable=False)
    submitted_at = Column(DateTime(timezone=True), nullable=False)
    reviewed_by = Column(String(50), nullable=True)
    reviewed_at = Column(DateTime(timezone=True), nullable=True)
    review_remarks = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(UTC))

    lines = relationship(
        "PSVPartnerSalesReportLine",
        back_populates="report",
        lazy="selectin",
        cascade="all, delete-orphan",
    )


class PSVPartnerSalesReportLine(Base):
    __tablename__ = "psv_partner_sales_report_lines"
    __table_args__ = (
        UniqueConstraint("report_id", "barcode", name="uq_psv_sales_report_lines_barcode"),
        Index("idx_psv_sales_report_lines_sku", "sku"),
    )

    line_id = Column(String(50), primary_key=True)
    report_id = Column(
        String(50),
        ForeignKey("psv_partner_sales_reports.report_id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    barcode = Column(String(100), nullable=False)
    sku = Column(String(100), nullable=False)
    product_id = Column(String(50), ForeignKey("products.id", ondelete="SET NULL"), nullable=True, index=True)
    product_name_snapshot = Column(String(255), nullable=False)
    quantity = Column(Numeric(12, 4), nullable=False)
    reported_sales_amount = Column(Numeric(15, 2), nullable=False)
    source_row_count = Column(Integer, nullable=False, default=1)

    report = relationship("PSVPartnerSalesReport", back_populates="lines", lazy="select")


class PSVStockEvent(Base):
    """
    PSVStockEvent — Production Observability Immutable Event Ledger in SmritiPSV.
    """
    __tablename__ = "psv_stock_events"

    event_id = Column(String(50), primary_key=True)
    source_event_id = Column(String(100), nullable=False, unique=True)
    correlation_id = Column(String(100), nullable=False, index=True)
    causation_id = Column(String(100), nullable=True)
    event_schema_version = Column(String(20), nullable=False, default="1.0")
    company_id = Column(
        String(50),
        ForeignKey("companies.id", ondelete="RESTRICT"),
        nullable=True,
        index=True,
    )
    company_code = Column(String(50), nullable=False, index=True)
    product_id = Column(
        String(50),
        ForeignKey("products.id", ondelete="RESTRICT"),
        nullable=True,
        index=True,
    )
    source_database = Column(String(100), nullable=False)
    source_document_type = Column(String(50), nullable=False)
    source_document_id = Column(String(50), nullable=False)
    source_document_line_id = Column(String(50), nullable=True)
    psv_party_id = Column(String(50), nullable=False)
    host_customer_id = Column(String(50), nullable=True, index=True)
    delivery_location_id = Column(String(50), nullable=True, index=True)
    store_code_snapshot = Column(String(50), nullable=True, index=True)
    invoice_id = Column(String(50), nullable=True, index=True)
    invoice_line_id = Column(String(50), nullable=True, index=True)
    receipt_id = Column(
        String(50),
        ForeignKey("psv_receipts.receipt_id", ondelete="RESTRICT"),
        nullable=True,
        index=True,
    )
    staff_placement_id = Column(String(50), nullable=True, index=True)
    approval_status = Column(String(20), nullable=False, default="APPROVED")
    reported_by = Column(String(50), nullable=True)
    approval_reason = Column(Text, nullable=True)
    destination_type = Column(String(30), default="RETAIL_STORE")
    destination_id = Column(String(50), nullable=True)
    psv_store_id = Column(String(50), nullable=True)
    sku = Column(String(100), nullable=False, index=True)
    movement_type = Column(String(30), nullable=False)
    quantity = Column(Numeric(12, 4), nullable=False)
    source_event_created_at = Column(DateTime(timezone=True), nullable=False)
    event_date = Column(DateTime(timezone=True), nullable=False)
    sync_status = Column(String(20), nullable=False, default="PENDING", index=True)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(UTC))

    company = relationship("Company", lazy="select")
    product = relationship("Product", lazy="select")
    receipt = relationship("PSVReceipt", back_populates="events", lazy="select")

    __table_args__ = (
        Index("idx_psv_events_party_sku", "company_code", "psv_party_id", "sku"),
        Index("idx_psv_events_company_party_sku", "company_id", "psv_party_id", "sku"),
    )


class PSVStockBalance(Base):
    """
    PSVStockBalance — Stock Visibility Projection Balance in SmritiPSV.
    """
    __tablename__ = "psv_stock_balances"

    id = Column(String(50), primary_key=True)
    company_id = Column(
        String(50),
        ForeignKey("companies.id", ondelete="RESTRICT"),
        nullable=True,
        index=True,
    )
    company_code = Column(String(50), nullable=False, index=True)
    product_id = Column(
        String(50),
        ForeignKey("products.id", ondelete="RESTRICT"),
        nullable=True,
        index=True,
    )
    psv_party_id = Column(String(50), nullable=False, index=True)
    psv_store_id = Column(String(50), nullable=True)
    delivery_location_id = Column(String(50), nullable=True, index=True)
    store_code_snapshot = Column(String(50), nullable=True, index=True)
    sku = Column(String(100), nullable=False, index=True)
    billed_qty = Column(Numeric(12, 4), nullable=False, default=0.0000)
    received_qty = Column(Numeric(12, 4), nullable=False, default=0.0000)
    sold_qty = Column(Numeric(12, 4), nullable=False, default=0.0000)
    returned_qty = Column(Numeric(12, 4), nullable=False, default=0.0000)
    transferred_qty = Column(Numeric(12, 4), nullable=False, default=0.0000)
    current_balance = Column(Numeric(12, 4), nullable=False, default=0.0000)
    last_reported_at = Column(DateTime(timezone=True), nullable=True)
    reconciliation_status = Column(String(30), nullable=False, default="AUTO_MATCHED")

    company = relationship("Company", lazy="select")
    product = relationship("Product", lazy="select")

    __table_args__ = (
        Index("idx_psv_balances_company_party_sku", "company_id", "psv_party_id", "sku"),
        Index("uq_psv_stock_balances_company_party_sku", "company_id", "psv_party_id", "sku", unique=True),
        UniqueConstraint("company_code", "psv_party_id", "sku", name="uq_psv_stock_balances_party_sku"),
    )


class PSVVisibilityPolicy(BaseEntity):
    """
    PSVVisibilityPolicy — Governs party visibility policies and permitted projection scopes.
    """
    __tablename__ = "psv_visibility_policies"

    policy_code = Column(String(50), nullable=False, unique=True, index=True)
    name = Column(String(255), nullable=False)
    allowed_sku_patterns = Column(ARRAY(String), server_default="{}")
    allowed_brands = Column(ARRAY(String), server_default="{}")
    allowed_principal_ids = Column(ARRAY(String), server_default="{}")
    allowed_visibility_groups = Column(ARRAY(String), server_default="{}")
    mask_cost_and_margin = Column(Boolean, nullable=False, default=True, server_default=text("true"))
    max_lookback_days = Column(Integer, default=90)


class PSVPartyScope(BaseEntity):
    """
    PSVPartyScope — Binds specific parties to authorized branch/warehouse visibility projections.
    """
    __tablename__ = "psv_party_scopes"

    party_id = Column(String(50), nullable=False, index=True)
    policy_code = Column(String(50), nullable=False, index=True)
    allowed_branch_ids = Column(ARRAY(String), server_default="{}")
    allowed_categories = Column(ARRAY(String), server_default="{}")
    allowed_brands = Column(ARRAY(String), server_default="{}")
    allowed_principal_ids = Column(ARRAY(String), server_default="{}")
    allowed_visibility_groups = Column(ARRAY(String), server_default="{}")
    mask_cost_and_margin = Column(Boolean, nullable=False, default=True, server_default=text("true"))
