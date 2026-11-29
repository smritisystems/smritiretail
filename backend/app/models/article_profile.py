from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Column,
    Index,
    Numeric,
    String,
    Text,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB

from ..db.base import BaseEntity


class ArticleCreationProfile(BaseEntity):
    """Tenant-scoped defaults for creating new catalog articles."""

    __tablename__ = "article_creation_profiles"
    __table_args__ = (
        CheckConstraint(
            "gst_rate IS NULL OR (gst_rate >= 0 AND gst_rate <= 100)",
            name="ck_article_creation_profiles_gst_rate",
        ),
        CheckConstraint(
            "mrp_markup_percent IS NULL OR mrp_markup_percent >= 0",
            name="ck_article_creation_profiles_mrp_markup",
        ),
        Index(
            "uq_article_creation_profiles_company_name",
            "company_id",
            "name_key",
            unique=True,
            postgresql_where=text("is_deleted = false"),
        ),
        Index(
            "uq_article_creation_profiles_default_company",
            "company_id",
            unique=True,
            postgresql_where=text("is_default = true AND is_active = true AND is_deleted = false"),
        ),
    )

    name = Column(String(120), nullable=False)
    name_key = Column(String(120), nullable=False)
    description = Column(Text, nullable=True)
    product_name = Column(String(255), nullable=True)
    category = Column(String(100), nullable=True)
    brand = Column(String(100), nullable=True)
    hsn_code = Column(String(15), nullable=True)
    gst_rate = Column(Numeric(5, 2), nullable=True)
    tax_category = Column(String(30), nullable=True)
    uom = Column(String(30), nullable=True)
    size_scale_key = Column(String(80), nullable=True)
    size_values = Column(JSONB, nullable=False, server_default=text("'[]'::jsonb"))
    heel_type = Column(String(100), nullable=True)
    upper_material = Column(String(100), nullable=True)
    outsole_material = Column(String(100), nullable=True)
    specifications = Column(JSONB, nullable=False, server_default=text("'{}'::jsonb"))
    mrp_markup_percent = Column(Numeric(7, 3), nullable=True)
    mrp_margin_basis = Column(String(30), nullable=False, server_default=text("'markup_on_cost'"))
    mrp_rounding = Column(String(30), nullable=False, server_default=text("'none'"))
    is_default = Column(Boolean, nullable=False, server_default=text("false"))
