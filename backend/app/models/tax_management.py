"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 7.4.0
Created      : 2026-12-25
Modified     : 2026-12-25
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Internal — Duties & Taxes Governance Models (HSN Rules & Scheduled Revisions)
"""

from decimal import Decimal
from sqlalchemy import Boolean, Column, Date, DateTime, Index, Integer, Numeric, String, Text, text
from ..db.base import BaseEntity


class HsnClassificationRule(BaseEntity):
    """
    Category / Brand / Sub-Class -> HSN/SAC & GST Statutory Rule.
    Modern GST equivalent of Shoper 9 TallyHSNRules hierarchical tax mapping.
    """
    __tablename__ = "hsn_classification_rules"
    __table_args__ = (
        Index("idx_hsn_rules_comp_cat", "company_id", "category"),
        Index("idx_hsn_rules_hsn", "hsn_code"),
    )

    rule_name = Column(String(120), nullable=False)
    category = Column(String(100), nullable=True, index=True)
    brand = Column(String(100), nullable=True, index=True)
    sub_class = Column(String(100), nullable=True)
    hsn_code = Column(String(20), nullable=False)
    gst_rate = Column(Numeric(6, 2), nullable=False, default=Decimal("5.00"), server_default=text("'5.00'"))
    cess_rate = Column(Numeric(6, 2), nullable=False, default=Decimal("0.00"), server_default=text("'0.00'"))
    purchase_tax_rate = Column(Numeric(6, 2), nullable=True)
    itc_eligibility = Column(String(30), nullable=False, default="ELIGIBLE", server_default=text("'ELIGIBLE'"))
    tax_inclusive = Column(Boolean, nullable=False, default=True, server_default=text("true"))
    priority = Column(Integer, nullable=False, default=10, server_default=text("10"))
    notes = Column(Text, nullable=True)


class TaxRateRevision(BaseEntity):
    """
    Scheduled & Historical GST / Cess Rate Revisions.
    Modern GST equivalent of Shoper 9 SalesTaxRevision / SalesTaxRevisionHistory.
    """
    __tablename__ = "tax_rate_revisions"
    __table_args__ = (
        Index("idx_tax_rev_comp_status", "company_id", "status"),
        Index("idx_tax_rev_eff_date", "effective_date"),
    )

    revision_code = Column(String(50), nullable=False, index=True)
    title = Column(String(180), nullable=False)
    target_scope = Column(String(30), nullable=False, default="CATEGORY")  # ALL_SKUS | CATEGORY | HSN_CODE | SKU
    scope_value = Column(String(120), nullable=True)
    old_gst_rate = Column(Numeric(6, 2), nullable=True)
    new_gst_rate = Column(Numeric(6, 2), nullable=False)
    new_cess_rate = Column(Numeric(6, 2), nullable=False, default=Decimal("0.00"), server_default=text("'0.00'"))
    new_purchase_tax_rate = Column(Numeric(6, 2), nullable=True)
    effective_date = Column(Date, nullable=False)
    applied_at = Column(DateTime(timezone=True), nullable=True)
    applied_by = Column(String(100), nullable=True)
    status = Column(String(20), nullable=False, default="SCHEDULED", server_default=text("'SCHEDULED'"))  # SCHEDULED | APPLIED | CANCELLED
    affected_count = Column(Integer, nullable=False, default=0, server_default=text("0"))
    notes = Column(Text, nullable=True)
