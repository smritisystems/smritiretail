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
Classification: Tenant Database Migration — HO Chain Stores Governance & Multi-Brand/Principal Visibility

Revision ID: v1621_chain_stores_and_visibility_governance
Revises: v1620_payment_modes_master
# @migration_target('tenant')
"""

import hashlib
import uuid
from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import ARRAY, JSONB

from alembic import context, op
from alembic.migration_contract import validate_migration_execution

revision: str = "v1621_chain_stores_and_visibility_governance"
down_revision: str | Sequence[str] | None = "v1620_payment_modes_master"
branch_labels: str | Sequence[str] | None = None
depends_on = None


def upgrade() -> None:
    if not context.is_offline_mode():
        database = op.get_bind().execute(sa.text("SELECT current_database()")).scalar_one()
        validate_migration_execution("tenant", database)

    bind = op.get_bind()
    insp = sa.inspect(bind)
    tables = set(insp.get_table_names())

    # 1. Fix branches.code uniqueness: replace global unique(code) with (company_id, code) active unique
    if "branches" in tables:
        for uc in insp.get_unique_constraints("branches"):
            cols = uc.get("column_names") or []
            if cols == ["code"] and uc.get("name"):
                op.drop_constraint(uc["name"], "branches", type_="unique")
        existing_idx = {idx.get("name") for idx in insp.get_indexes("branches")}
        if "uq_branches_company_code_active" not in existing_idx:
            op.create_index(
                "uq_branches_company_code_active",
                "branches",
                ["company_id", "code"],
                unique=True,
                postgresql_where=sa.text("is_deleted = false"),
            )

    # 2. Extend psv_visibility_policies & psv_party_scopes with Brand / Principal / Visibility Group controls
    for tbl in ("psv_visibility_policies", "psv_party_scopes"):
        if tbl in tables:
            cols = {c["name"] for c in insp.get_columns(tbl)}
            if "allowed_brands" not in cols:
                op.add_column(tbl, sa.Column("allowed_brands", ARRAY(sa.String()), server_default="{}", nullable=True))
            if "allowed_principal_ids" not in cols:
                op.add_column(tbl, sa.Column("allowed_principal_ids", ARRAY(sa.String()), server_default="{}", nullable=True))
            if "allowed_visibility_groups" not in cols:
                op.add_column(tbl, sa.Column("allowed_visibility_groups", ARRAY(sa.String()), server_default="{}", nullable=True))
            if "mask_cost_and_margin" not in cols:
                op.add_column(tbl, sa.Column("mask_cost_and_margin", sa.Boolean(), server_default=sa.text("true"), nullable=False))

    # 3. Create chain_node_policies
    if "chain_node_policies" not in tables:
        op.create_table(
            "chain_node_policies",
            sa.Column("id", sa.String(50), primary_key=True),
            sa.Column("uuid", sa.String(36), unique=True, nullable=False),
            sa.Column("company_id", sa.String(50), nullable=True, index=True),
            sa.Column("branch_id", sa.String(50), nullable=True, index=True),
            sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=True),
            sa.Column("modified_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=True),
            sa.Column("created_by", sa.String(100), nullable=True),
            sa.Column("updated_by", sa.String(100), nullable=True),
            sa.Column("is_active", sa.Boolean(), server_default=sa.text("true"), nullable=True),
            sa.Column("is_deleted", sa.Boolean(), server_default=sa.text("false"), nullable=True),
            sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("deleted_by", sa.String(100), nullable=True),
            sa.Column("version", sa.Integer(), server_default=sa.text("1"), nullable=True),
            sa.Column("node_kind", sa.String(30), nullable=False, server_default=sa.text("'INTERNAL_BRANCH'")),
            sa.Column("node_ref_id", sa.String(50), nullable=False),
            sa.Column("chain_store_code", sa.String(50), nullable=False),
            sa.Column("chain_store_name", sa.String(255), nullable=False),
            sa.Column("chain_node_type", sa.String(40), nullable=False, server_default=sa.text("'COCO_RETAIL'")),
            sa.Column("parent_branch_id", sa.String(50), sa.ForeignKey("branches.id", ondelete="SET NULL"), nullable=True),
            sa.Column("default_warehouse_id", sa.String(50), sa.ForeignKey("warehouses.id", ondelete="SET NULL"), nullable=True),
            sa.Column("visibility_group_code", sa.String(60), nullable=True),
            sa.Column("allow_goods_inward", sa.Boolean(), nullable=False, server_default=sa.text("true")),
            sa.Column("allow_goods_outward", sa.Boolean(), nullable=False, server_default=sa.text("true")),
            sa.Column("allow_inter_branch_indent", sa.Boolean(), nullable=False, server_default=sa.text("true")),
            sa.Column("is_ho", sa.Boolean(), nullable=False, server_default=sa.text("false")),
            sa.Column("linked_customer_id", sa.String(50), sa.ForeignKey("customers.id", ondelete="SET NULL"), nullable=True),
            sa.Column("linked_vendor_id", sa.String(50), nullable=True),
            sa.Column("transfer_price_book_id", sa.String(50), nullable=True),
            sa.Column("buying_factor", sa.Numeric(10, 4), nullable=False, server_default=sa.text("1.0000")),
            sa.Column("selling_factor", sa.Numeric(10, 4), nullable=False, server_default=sa.text("1.0000")),
            sa.Column("transfer_markup_pct", sa.Numeric(7, 4), nullable=False, server_default=sa.text("0.0000")),
            sa.Column("credit_limit", sa.Numeric(15, 2), nullable=True),
            sa.Column("franchise_margin_pct", sa.Numeric(7, 4), nullable=True),
            sa.Column("settlement_bank_json", JSONB, nullable=False, server_default=sa.text("'{}'::jsonb")),
            sa.Column("shoper_comp_code", sa.String(30), nullable=True),
            sa.Column("shoper_environment", sa.String(20), nullable=False, server_default=sa.text("'Retail'")),
            sa.Column("flat_file_format", sa.String(30), nullable=False, server_default=sa.text("'JSON_API'")),
            sa.Column("flat_file_delimiter", sa.String(5), nullable=False, server_default=sa.text("';'")),
            sa.Column("sync_mode", sa.String(20), nullable=False, server_default=sa.text("'ONLINE'")),
            sa.Column("sync_endpoint", sa.String(255), nullable=True),
            sa.Column("notes", sa.Text(), nullable=True),
        )
        op.create_index(
            "uq_chain_node_policy_company_kind_ref",
            "chain_node_policies",
            ["company_id", "node_kind", "node_ref_id"],
            unique=True,
            postgresql_where=sa.text("is_deleted = false"),
        )
        op.create_index("ix_chain_node_policies_vis_group", "chain_node_policies", ["company_id", "visibility_group_code"])

    # 4. Create visibility_scope_profiles
    if "visibility_scope_profiles" not in tables:
        op.create_table(
            "visibility_scope_profiles",
            sa.Column("id", sa.String(50), primary_key=True),
            sa.Column("uuid", sa.String(36), unique=True, nullable=False),
            sa.Column("company_id", sa.String(50), nullable=True, index=True),
            sa.Column("branch_id", sa.String(50), nullable=True, index=True),
            sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=True),
            sa.Column("modified_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=True),
            sa.Column("created_by", sa.String(100), nullable=True),
            sa.Column("updated_by", sa.String(100), nullable=True),
            sa.Column("is_active", sa.Boolean(), server_default=sa.text("true"), nullable=True),
            sa.Column("is_deleted", sa.Boolean(), server_default=sa.text("false"), nullable=True),
            sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("deleted_by", sa.String(100), nullable=True),
            sa.Column("version", sa.Integer(), server_default=sa.text("1"), nullable=True),
            sa.Column("profile_code", sa.String(60), nullable=False),
            sa.Column("name", sa.String(255), nullable=False),
            sa.Column("subject_type", sa.String(30), nullable=False, server_default=sa.text("'ROLE'")),
            sa.Column("subject_id", sa.String(100), nullable=False),
            sa.Column("scope_mode", sa.String(20), nullable=False, server_default=sa.text("'SCOPED'")),
            sa.Column("allowed_visibility_groups", ARRAY(sa.String()), nullable=False, server_default="{}"),
            sa.Column("allowed_branch_ids", ARRAY(sa.String()), nullable=False, server_default="{}"),
            sa.Column("allowed_warehouse_ids", ARRAY(sa.String()), nullable=False, server_default="{}"),
            sa.Column("allowed_customer_store_ids", ARRAY(sa.String()), nullable=False, server_default="{}"),
            sa.Column("allowed_brands", ARRAY(sa.String()), nullable=False, server_default="{}"),
            sa.Column("allowed_principal_ids", ARRAY(sa.String()), nullable=False, server_default="{}"),
            sa.Column("allowed_categories", ARRAY(sa.String()), nullable=False, server_default="{}"),
            sa.Column("mask_cost_and_margin", sa.Boolean(), nullable=False, server_default=sa.text("true")),
            sa.Column("allow_cross_chain_stock_view", sa.Boolean(), nullable=False, server_default=sa.text("true")),
            sa.Column("notes", sa.Text(), nullable=True),
        )
        op.create_index(
            "uq_visibility_scope_company_code",
            "visibility_scope_profiles",
            ["company_id", "profile_code"],
            unique=True,
            postgresql_where=sa.text("is_deleted = false"),
        )

    # 5. Seed starter Chain Node Policies for existing branches & warehouses in COMP-001 (and active default branches)
    if "branches" in tables:
        branch_rows = bind.execute(
            sa.text("SELECT id, company_id, code, name, is_default FROM branches WHERE is_deleted = false AND company_id IS NOT NULL")
        ).fetchall()
        for b in branch_rows:
            is_ho = bool(b.is_default) or (b.code or "").upper() in {"HO", "HEAD", "MAIN", "BR-001"}
            node_type = "HEAD_OFFICE" if is_ho else "COCO_RETAIL"
            bind.execute(
                sa.text(
                    """
                    INSERT INTO chain_node_policies (
                        id, uuid, company_id, branch_id,
                        node_kind, node_ref_id, chain_store_code, chain_store_name,
                        chain_node_type, visibility_group_code,
                        allow_goods_inward, allow_goods_outward, allow_inter_branch_indent, is_ho,
                        is_active, is_deleted, version, created_at, modified_at
                    )
                    SELECT
                        :id, :uuid, :company_id, :branch_id,
                        'INTERNAL_BRANCH', :node_ref_id, :code, :name,
                        :node_type, 'MAIN_CHAIN',
                        true, true, true, :is_ho,
                        true, false, 1, NOW(), NOW()
                    WHERE NOT EXISTS (
                        SELECT 1 FROM chain_node_policies
                        WHERE company_id = :company_id AND node_kind = 'INTERNAL_BRANCH' AND node_ref_id = :node_ref_id AND is_deleted = false
                    )
                    """
                ),
                {
                    "id": f"CNP-{hashlib.sha1(b.id.encode()).hexdigest()[:16]}",
                    "uuid": str(uuid.uuid4()),
                    "company_id": b.company_id,
                    "branch_id": b.id,
                    "node_ref_id": b.id,
                    "code": b.code,
                    "name": b.name,
                    "node_type": node_type,
                    "is_ho": is_ho,
                },
            )

    if "warehouses" in tables:
        wh_rows = bind.execute(
            sa.text("SELECT id, company_id, branch_id, code, name, is_central_godown FROM warehouses WHERE is_deleted = false AND company_id IS NOT NULL")
        ).fetchall()
        for w in wh_rows:
            node_type = "DISTRIBUTION_POINT" if w.is_central_godown else "WAREHOUSE"
            bind.execute(
                sa.text(
                    """
                    INSERT INTO chain_node_policies (
                        id, uuid, company_id, branch_id,
                        node_kind, node_ref_id, chain_store_code, chain_store_name,
                        chain_node_type, parent_branch_id, default_warehouse_id, visibility_group_code,
                        allow_goods_inward, allow_goods_outward, allow_inter_branch_indent, is_ho,
                        is_active, is_deleted, version, created_at, modified_at
                    )
                    SELECT
                        :id, :uuid, :company_id, :branch_id,
                        'WAREHOUSE', :node_ref_id, :code, :name,
                        :node_type, :parent_branch_id, :default_warehouse_id, 'MAIN_CHAIN',
                        true, true, true, false,
                        true, false, 1, NOW(), NOW()
                    WHERE NOT EXISTS (
                        SELECT 1 FROM chain_node_policies
                        WHERE company_id = :company_id AND node_kind = 'WAREHOUSE' AND node_ref_id = :node_ref_id AND is_deleted = false
                    )
                    """
                ),
                {
                    "id": f"CNW-{hashlib.sha1(w.id.encode()).hexdigest()[:16]}",
                    "uuid": str(uuid.uuid4()),
                    "company_id": w.company_id,
                    "branch_id": w.branch_id,
                    "node_ref_id": w.id,
                    "code": w.code,
                    "name": w.name,
                    "node_type": node_type,
                    "parent_branch_id": w.branch_id,
                    "default_warehouse_id": w.id,
                },
            )

    # 6. Seed default visibility profile templates for COMP-001 (or all companies)
    if "companies" in tables:
        comp_rows = bind.execute(sa.text("SELECT id FROM companies WHERE is_deleted = false")).fetchall()
        for comp in comp_rows:
            cid = comp.id
            for p_code, p_name, s_type, s_id, s_mode, mask_cost, cross_chain, notes in [
                (
                    "HO_FULL_VISIBILITY",
                    "HO Admin & Central Merchandising (All Brands & Chain)",
                    "ROLE",
                    "ADMIN",
                    "ALL_ACCESS",
                    False,
                    True,
                    "Full cross-chain, multi-brand, and multi-principal stock + cost visibility for Head Office leadership.",
                ),
                (
                    "FLOOR_PROMOTER_DEFAULT",
                    "Store Promoter / Brand Rep (Cost Masked)",
                    "ROLE",
                    "PROMOTER",
                    "SCOPED",
                    True,
                    True,
                    "Restricts floor promoters to assigned visibility group, brands, and principals while hiding landing cost & margin.",
                ),
            ]:
                bind.execute(
                    sa.text(
                        """
                        INSERT INTO visibility_scope_profiles (
                            id, uuid, company_id, branch_id,
                            profile_code, name, subject_type, subject_id, scope_mode,
                            allowed_visibility_groups, allowed_branch_ids, allowed_warehouse_ids,
                            allowed_customer_store_ids, allowed_brands, allowed_principal_ids, allowed_categories,
                            mask_cost_and_margin, allow_cross_chain_stock_view, notes,
                            is_active, is_deleted, version, created_at, modified_at
                        )
                        SELECT
                            :id, :uuid, :company_id, NULL,
                            :profile_code, :name, :subject_type, :subject_id, :scope_mode,
                            '{}', '{}', '{}',
                            '{}', '{}', '{}', '{}',
                            :mask_cost, :cross_chain, :notes,
                            true, false, 1, NOW(), NOW()
                        WHERE NOT EXISTS (
                            SELECT 1 FROM visibility_scope_profiles
                            WHERE company_id = :company_id AND profile_code = :profile_code AND is_deleted = false
                        )
                        """
                    ),
                    {
                        "id": f"VSP-{hashlib.sha1(f'{cid}:{p_code}'.encode()).hexdigest()[:16]}",
                        "uuid": str(uuid.uuid4()),
                        "company_id": cid,
                        "profile_code": p_code,
                        "name": p_name,
                        "subject_type": s_type,
                        "subject_id": s_id,
                        "scope_mode": s_mode,
                        "mask_cost": mask_cost,
                        "cross_chain": cross_chain,
                        "notes": notes,
                    },
                )


def downgrade() -> None:
    if not context.is_offline_mode():
        database = op.get_bind().execute(sa.text("SELECT current_database()")).scalar_one()
        validate_migration_execution("tenant", database)

    op.drop_table("visibility_scope_profiles")
    op.drop_table("chain_node_policies")
    for tbl in ("psv_party_scopes", "psv_visibility_policies"):
        op.drop_column(tbl, "mask_cost_and_margin")
        op.drop_column(tbl, "allowed_visibility_groups")
        op.drop_column(tbl, "allowed_principal_ids")
        op.drop_column(tbl, "allowed_brands")
