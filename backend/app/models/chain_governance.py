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
Classification: Tenant Database Models — HO Chain Store Governance & Multi-Brand / Multi-Principal Visibility
"""

from decimal import Decimal
from sqlalchemy import Boolean, Column, ForeignKey, Index, Numeric, String, Text, text
from sqlalchemy.dialects.postgresql import ARRAY, JSONB

from ..db.base import BaseEntity


class ChainNodePolicy(BaseEntity):
    """
    Governs HO Chain Store attributes across internal Branches, Warehouses, and Partner Stores.
    Extends Branch / Warehouse / CustomerDeliveryLocation without duplicating ledger identity.
    """

    __tablename__ = "chain_node_policies"
    __table_args__ = (
        Index(
            "uq_chain_node_policy_company_kind_ref",
            "company_id",
            "node_kind",
            "node_ref_id",
            unique=True,
            postgresql_where=text("is_deleted = false"),
        ),
    )

    node_kind = Column(String(30), nullable=False, default="INTERNAL_BRANCH", index=True)  # INTERNAL_BRANCH | WAREHOUSE | PARTNER_STORE
    node_ref_id = Column(String(50), nullable=False, index=True)
    chain_store_code = Column(String(50), nullable=False, index=True)
    chain_store_name = Column(String(255), nullable=False)
    chain_node_type = Column(String(40), nullable=False, default="COCO_RETAIL", index=True)  # HEAD_OFFICE | COCO_RETAIL | FOFO_FRANCHISE | WAREHOUSE | DISTRIBUTION_POINT | SIS_PARTNER

    parent_branch_id = Column(String(50), ForeignKey("branches.id", ondelete="SET NULL"), nullable=True, index=True)
    default_warehouse_id = Column(String(50), ForeignKey("warehouses.id", ondelete="SET NULL"), nullable=True, index=True)
    visibility_group_code = Column(String(60), nullable=True, index=True)

    allow_goods_inward = Column(Boolean, nullable=False, default=True, server_default=text("true"))
    allow_goods_outward = Column(Boolean, nullable=False, default=True, server_default=text("true"))
    allow_inter_branch_indent = Column(Boolean, nullable=False, default=True, server_default=text("true"))
    is_ho = Column(Boolean, nullable=False, default=False, server_default=text("false"))

    linked_customer_id = Column(String(50), ForeignKey("customers.id", ondelete="SET NULL"), nullable=True, index=True)
    linked_vendor_id = Column(String(50), nullable=True, index=True)
    transfer_price_book_id = Column(String(50), nullable=True)
    buying_factor = Column(Numeric(10, 4), nullable=False, default=Decimal("1.0000"), server_default=text("1.0000"))
    selling_factor = Column(Numeric(10, 4), nullable=False, default=Decimal("1.0000"), server_default=text("1.0000"))
    transfer_markup_pct = Column(Numeric(7, 4), nullable=False, default=Decimal("0.0000"), server_default=text("0.0000"))

    credit_limit = Column(Numeric(15, 2), nullable=True)
    franchise_margin_pct = Column(Numeric(7, 4), nullable=True)
    settlement_bank_json = Column(JSONB, nullable=False, default=dict, server_default=text("'{}'::jsonb"))

    shoper_comp_code = Column(String(30), nullable=True)
    shoper_environment = Column(String(20), nullable=False, default="Retail", server_default=text("'Retail'"))
    flat_file_format = Column(String(30), nullable=False, default="JSON_API", server_default=text("'JSON_API'"))
    flat_file_delimiter = Column(String(5), nullable=False, default=";", server_default=text("';'"))
    sync_mode = Column(String(20), nullable=False, default="ONLINE", server_default=text("'ONLINE'"))
    sync_endpoint = Column(String(255), nullable=True)
    notes = Column(Text, nullable=True)


class VisibilityScopeProfile(BaseEntity):
    """
    Unified Multi-Brand & Multi-Principal Visibility Scope Policy.
    Controls which chain locations, visibility zones, brands, and principals a user, role,
    franchisee, or brand promoter is permitted to inspect across Chain Stock, PSV, and Reports.
    """

    __tablename__ = "visibility_scope_profiles"
    __table_args__ = (
        Index(
            "uq_visibility_scope_company_code",
            "company_id",
            "profile_code",
            unique=True,
            postgresql_where=text("is_deleted = false"),
        ),
    )

    profile_code = Column(String(60), nullable=False, index=True)
    name = Column(String(255), nullable=False)
    subject_type = Column(String(30), nullable=False, default="ROLE", index=True)  # USER | ROLE | PRINCIPAL | FRANCHISEE | PROMOTER
    subject_id = Column(String(100), nullable=False, index=True)
    scope_mode = Column(String(20), nullable=False, default="SCOPED", server_default=text("'SCOPED'"))  # ALL_ACCESS | SCOPED

    allowed_visibility_groups = Column(ARRAY(String), nullable=False, default=list, server_default="{}")
    allowed_branch_ids = Column(ARRAY(String), nullable=False, default=list, server_default="{}")
    allowed_warehouse_ids = Column(ARRAY(String), nullable=False, default=list, server_default="{}")
    allowed_customer_store_ids = Column(ARRAY(String), nullable=False, default=list, server_default="{}")
    allowed_brands = Column(ARRAY(String), nullable=False, default=list, server_default="{}")
    allowed_principal_ids = Column(ARRAY(String), nullable=False, default=list, server_default="{}")
    allowed_categories = Column(ARRAY(String), nullable=False, default=list, server_default="{}")

    mask_cost_and_margin = Column(Boolean, nullable=False, default=True, server_default=text("true"))
    allow_cross_chain_stock_view = Column(Boolean, nullable=False, default=True, server_default=text("true"))
    notes = Column(Text, nullable=True)
