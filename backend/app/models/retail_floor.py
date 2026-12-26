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
Classification: SQLAlchemy Models — Sales Advice Slips, Walk-in Register & Service Orders
"""

from datetime import UTC, datetime
from decimal import Decimal

from sqlalchemy import Boolean, Column, Date, DateTime, ForeignKey, Integer, Numeric, String, Text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import relationship

from ..db.base import Base, BaseEntity


class SalesAdviceSlip(BaseEntity):
    __tablename__ = "sales_advice_slips"

    advice_no = Column(String(40), nullable=False)
    advice_date = Column(Date, nullable=False, default=lambda: datetime.now(UTC).date())
    salesperson_id = Column(String(50), nullable=True)
    salesperson_name = Column(String(120), nullable=True)
    customer_id = Column(String(50), ForeignKey("customers.id", ondelete="SET NULL"), nullable=True)
    customer_name = Column(String(200), nullable=True)
    customer_phone = Column(String(30), nullable=True)
    status = Column(String(20), nullable=False, default="OPEN")
    linked_invoice_id = Column(String(50), ForeignKey("sales_invoices.id", ondelete="SET NULL"), nullable=True)
    billed_at = Column(DateTime(timezone=True), nullable=True)
    total_qty = Column(Numeric(15, 3), nullable=False, default=Decimal("0.000"))
    net_amount = Column(Numeric(15, 2), nullable=False, default=Decimal("0.00"))
    notes = Column(Text, nullable=True)

    items = relationship("SalesAdviceSlipItem", back_populates="slip", cascade="all, delete-orphan")


class SalesAdviceSlipItem(Base):
    __tablename__ = "sales_advice_slip_items"

    id = Column(String(50), primary_key=True)
    advice_slip_id = Column(String(50), ForeignKey("sales_advice_slips.id", ondelete="CASCADE"), nullable=False)
    product_id = Column(String(50), ForeignKey("products.id", ondelete="RESTRICT"), nullable=False)
    sku_code = Column(String(100), nullable=False)
    barcode = Column(String(100), nullable=True)
    item_name = Column(String(255), nullable=False)
    size_label = Column(String(40), nullable=True)
    color_label = Column(String(60), nullable=True)
    quantity = Column(Numeric(15, 3), nullable=False)
    unit_price = Column(Numeric(15, 2), nullable=False)
    gst_rate = Column(Numeric(5, 2), nullable=False, default=Decimal("18.00"))
    line_total = Column(Numeric(15, 2), nullable=False)
    salesperson_id = Column(String(50), nullable=True)

    slip = relationship("SalesAdviceSlip", back_populates="items")


class WalkinRegister(BaseEntity):
    __tablename__ = "walkin_registers"

    entry_no = Column(String(40), nullable=False)
    entry_date = Column(Date, nullable=False, default=lambda: datetime.now(UTC).date())
    visitor_name = Column(String(160), nullable=True)
    visitor_phone = Column(String(30), nullable=True)
    party_size = Column(Integer, nullable=False, default=1)
    salesperson_id = Column(String(50), nullable=True)
    salesperson_name = Column(String(120), nullable=True)
    interest_category = Column(String(120), nullable=True)
    requested_article = Column(String(120), nullable=True)
    requested_size = Column(String(40), nullable=True)
    requested_color = Column(String(60), nullable=True)
    converted_to_sale = Column(Boolean, nullable=False, default=False)
    linked_invoice_id = Column(String(50), ForeignKey("sales_invoices.id", ondelete="SET NULL"), nullable=True)
    lost_sale_reason = Column(String(120), nullable=True)
    remarks = Column(Text, nullable=True)


class ServiceOrder(BaseEntity):
    __tablename__ = "service_orders"

    service_no = Column(String(40), nullable=False)
    order_date = Column(Date, nullable=False, default=lambda: datetime.now(UTC).date())
    promised_date = Column(Date, nullable=True)
    customer_id = Column(String(50), ForeignKey("customers.id", ondelete="SET NULL"), nullable=True)
    customer_name = Column(String(200), nullable=False)
    customer_phone = Column(String(30), nullable=True)
    source_invoice_id = Column(String(50), ForeignKey("sales_invoices.id", ondelete="SET NULL"), nullable=True)
    article_code = Column(String(100), nullable=True)
    item_description = Column(String(255), nullable=False)
    work_type = Column(String(40), nullable=False, default="ALTERATION")
    measurements_json = Column(JSONB, nullable=True)
    issue_notes = Column(Text, nullable=True)
    estimated_charge = Column(Numeric(15, 2), nullable=False, default=Decimal("0.00"))
    advance_paid = Column(Numeric(15, 2), nullable=False, default=Decimal("0.00"))
    assigned_staff_id = Column(String(50), nullable=True)
    assigned_staff_name = Column(String(120), nullable=True)
    status = Column(String(20), nullable=False, default="RECEIVED")
    ready_at = Column(DateTime(timezone=True), nullable=True)
    delivered_at = Column(DateTime(timezone=True), nullable=True)
