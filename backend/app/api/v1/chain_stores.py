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
Classification: API v1 Router — HO Chain Stores Governance, Live Stock across Chain & Multi-Brand/Principal Visibility
"""

from __future__ import annotations

import uuid
from datetime import datetime, timezone
from decimal import Decimal
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import and_, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from ...api.deps import (
    TenantContext,
    get_company_db,
    get_current_user,
    get_tenant_context,
    require_role,
)
from ...models.auth import User, UserRole
from ...models.chain_governance import ChainNodePolicy, VisibilityScopeProfile
from ...models.crm import Customer, CustomerDeliveryLocation
from ...models.inventory import Product, ProductBatchStock, Warehouse
from ...models.party import Party
from ...models.psv import PSVParty, PSVStockBalance
from ...models.purchase import Supplier
from ...models.staff_placement import StaffPlacementAssignment
from ...models.tenant import Branch
from ...models.vendor_product_assignment import VendorProductAssignment
from ...services.visibility_scope_svc import VisibilityScopeService

router = APIRouter(prefix="/chain-stores", tags=["HO Chain Stores & Visibility"])

VALID_CHAIN_NODE_TYPES = {
    "HEAD_OFFICE",
    "COCO_RETAIL",
    "FOFO_FRANCHISE",
    "WAREHOUSE",
    "DISTRIBUTION_POINT",
    "SIS_PARTNER",
}


class ChainBranchUpsertRequest(BaseModel):
    code: str = Field(..., min_length=1, max_length=50)
    name: str = Field(..., min_length=1, max_length=255)
    is_default: bool = False
    is_active: bool = True
    address: Optional[str] = None
    city: Optional[str] = None
    state: Optional[str] = None
    state_code: Optional[str] = None
    pincode: Optional[str] = None
    gstin: Optional[str] = None
    phone: Optional[str] = None
    email: Optional[str] = None
    # Chain governance fields
    chain_node_type: str = "COCO_RETAIL"
    parent_branch_id: Optional[str] = None
    default_warehouse_id: Optional[str] = None
    visibility_group_code: Optional[str] = "MAIN_CHAIN"
    allow_goods_inward: bool = True
    allow_goods_outward: bool = True
    allow_inter_branch_indent: bool = True
    linked_customer_id: Optional[str] = None
    linked_vendor_id: Optional[str] = None
    transfer_price_book_id: Optional[str] = None
    buying_factor: Decimal = Field(default=Decimal("1.0000"), gt=Decimal("0"))
    selling_factor: Decimal = Field(default=Decimal("1.0000"), gt=Decimal("0"))
    transfer_markup_pct: Decimal = Field(default=Decimal("0.0000"))
    credit_limit: Optional[Decimal] = None
    franchise_margin_pct: Optional[Decimal] = None
    settlement_bank_json: Dict[str, Any] = Field(default_factory=dict)
    shoper_comp_code: Optional[str] = None
    shoper_environment: str = "Retail"
    flat_file_format: str = "JSON_API"
    flat_file_delimiter: str = ";"
    sync_mode: str = "ONLINE"
    sync_endpoint: Optional[str] = None
    notes: Optional[str] = None


class ChainPolicyUpsertRequest(BaseModel):
    chain_store_code: Optional[str] = None
    chain_store_name: Optional[str] = None
    chain_node_type: str = "COCO_RETAIL"
    parent_branch_id: Optional[str] = None
    default_warehouse_id: Optional[str] = None
    visibility_group_code: Optional[str] = "MAIN_CHAIN"
    allow_goods_inward: bool = True
    allow_goods_outward: bool = True
    allow_inter_branch_indent: bool = True
    is_ho: bool = False
    linked_customer_id: Optional[str] = None
    linked_vendor_id: Optional[str] = None
    transfer_price_book_id: Optional[str] = None
    buying_factor: Decimal = Field(default=Decimal("1.0000"), gt=Decimal("0"))
    selling_factor: Decimal = Field(default=Decimal("1.0000"), gt=Decimal("0"))
    transfer_markup_pct: Decimal = Field(default=Decimal("0.0000"))
    credit_limit: Optional[Decimal] = None
    franchise_margin_pct: Optional[Decimal] = None
    settlement_bank_json: Dict[str, Any] = Field(default_factory=dict)
    shoper_comp_code: Optional[str] = None
    shoper_environment: str = "Retail"
    flat_file_format: str = "JSON_API"
    flat_file_delimiter: str = ";"
    sync_mode: str = "ONLINE"
    sync_endpoint: Optional[str] = None
    notes: Optional[str] = None


class VisibilityProfileUpsertRequest(BaseModel):
    profile_code: str = Field(..., min_length=2, max_length=60)
    name: str = Field(..., min_length=2, max_length=255)
    subject_type: str = Field(default="ROLE")
    subject_id: str = Field(..., min_length=1, max_length=100)
    scope_mode: str = Field(default="SCOPED")
    allowed_visibility_groups: List[str] = Field(default_factory=list)
    allowed_branch_ids: List[str] = Field(default_factory=list)
    allowed_warehouse_ids: List[str] = Field(default_factory=list)
    allowed_customer_store_ids: List[str] = Field(default_factory=list)
    allowed_brands: List[str] = Field(default_factory=list)
    allowed_principal_ids: List[str] = Field(default_factory=list)
    allowed_categories: List[str] = Field(default_factory=list)
    mask_cost_and_margin: bool = True
    allow_cross_chain_stock_view: bool = True
    is_active: bool = True
    notes: Optional[str] = None


def _serialize_policy(pol: Optional[ChainNodePolicy], default_type: str, code: str, name: str) -> Dict[str, Any]:
    if not pol:
        return {
            "id": None,
            "chain_node_type": default_type,
            "parent_branch_id": None,
            "default_warehouse_id": None,
            "visibility_group_code": "MAIN_CHAIN",
            "allow_goods_inward": True,
            "allow_goods_outward": True,
            "allow_inter_branch_indent": True,
            "is_ho": default_type == "HEAD_OFFICE",
            "linked_customer_id": None,
            "linked_vendor_id": None,
            "transfer_price_book_id": None,
            "buying_factor": 1.0,
            "selling_factor": 1.0,
            "transfer_markup_pct": 0.0,
            "credit_limit": None,
            "franchise_margin_pct": None,
            "settlement_bank_json": {},
            "shoper_comp_code": None,
            "shoper_environment": "Retail",
            "flat_file_format": "JSON_API",
            "flat_file_delimiter": ";",
            "sync_mode": "ONLINE",
            "sync_endpoint": None,
            "notes": None,
        }
    return {
        "id": pol.id,
        "chain_node_type": pol.chain_node_type,
        "parent_branch_id": pol.parent_branch_id,
        "default_warehouse_id": pol.default_warehouse_id,
        "visibility_group_code": pol.visibility_group_code,
        "allow_goods_inward": bool(pol.allow_goods_inward),
        "allow_goods_outward": bool(pol.allow_goods_outward),
        "allow_inter_branch_indent": bool(pol.allow_inter_branch_indent),
        "is_ho": bool(pol.is_ho),
        "linked_customer_id": pol.linked_customer_id,
        "linked_vendor_id": pol.linked_vendor_id,
        "transfer_price_book_id": pol.transfer_price_book_id,
        "buying_factor": float(pol.buying_factor or 1),
        "selling_factor": float(pol.selling_factor or 1),
        "transfer_markup_pct": float(pol.transfer_markup_pct or 0),
        "credit_limit": float(pol.credit_limit) if pol.credit_limit is not None else None,
        "franchise_margin_pct": float(pol.franchise_margin_pct) if pol.franchise_margin_pct is not None else None,
        "settlement_bank_json": pol.settlement_bank_json or {},
        "shoper_comp_code": pol.shoper_comp_code,
        "shoper_environment": pol.shoper_environment,
        "flat_file_format": pol.flat_file_format,
        "flat_file_delimiter": pol.flat_file_delimiter,
        "sync_mode": pol.sync_mode,
        "sync_endpoint": pol.sync_endpoint,
        "notes": pol.notes,
    }


@router.get("/network")
async def get_chain_network(
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(get_current_user),
) -> Dict[str, Any]:
    """Unified HO Chain Store Network combining Branches, Warehouses, Partner Stores, Policies & Visibility Scope."""
    cid = tenant_ctx.company_id
    vis_scope = await VisibilityScopeService.resolve_for_user(db, cid, current_user)

    branches = (
        await db.execute(
            select(Branch).where(Branch.company_id == cid, Branch.is_deleted.is_(False)).order_by(Branch.name.asc())
        )
    ).scalars().all()
    warehouses = (
        await db.execute(
            select(Warehouse).where(Warehouse.company_id == cid, Warehouse.is_deleted.is_(False)).order_by(Warehouse.name.asc())
        )
    ).scalars().all()
    partner_locs = (
        await db.execute(
            select(CustomerDeliveryLocation, Customer.name)
            .join(Customer, Customer.id == CustomerDeliveryLocation.customer_id)
            .where(
                CustomerDeliveryLocation.is_deleted.is_(False),
                Customer.company_id == cid,
                Customer.is_deleted.is_(False),
            )
            .order_by(CustomerDeliveryLocation.location_name.asc())
        )
    ).all()
    policies = (
        await db.execute(
            select(ChainNodePolicy).where(ChainNodePolicy.company_id == cid, ChainNodePolicy.is_deleted.is_(False))
        )
    ).scalars().all()

    policy_map: Dict[tuple[str, str], ChainNodePolicy] = {
        (p.node_kind, p.node_ref_id): p for p in policies
    }

    # Active placements summary by branch / delivery_location
    placements = (
        await db.execute(
            select(StaffPlacementAssignment).where(
                StaffPlacementAssignment.company_id == cid,
                StaffPlacementAssignment.is_deleted.is_(False),
                StaffPlacementAssignment.status == "ACTIVE",
            )
        )
    ).scalars().all()

    staff_count_branch: Dict[str, int] = {}
    staff_count_cdl: Dict[str, int] = {}
    for sp in placements:
        if sp.internal_branch_id:
            staff_count_branch[sp.internal_branch_id] = staff_count_branch.get(sp.internal_branch_id, 0) + 1
        if sp.host_delivery_location_id:
            staff_count_cdl[sp.host_delivery_location_id] = staff_count_cdl.get(sp.host_delivery_location_id, 0) + 1

    nodes: List[Dict[str, Any]] = []
    vis_groups = {"MAIN_CHAIN"}

    for b in branches:
        pol = policy_map.get(("INTERNAL_BRANCH", b.id))
        default_type = "HEAD_OFFICE" if b.is_default else "COCO_RETAIL"
        p_dict = _serialize_policy(pol, default_type, b.code, b.name)
        if not VisibilityScopeService.location_allowed(
            vis_scope,
            branch_id=b.id,
            visibility_group_code=p_dict.get("visibility_group_code"),
        ):
            continue
        if p_dict.get("visibility_group_code"):
            vis_groups.add(p_dict["visibility_group_code"])
        nodes.append(
            {
                "id": f"INTERNAL_BRANCH:{b.id}",
                "node_kind": "INTERNAL_BRANCH",
                "canonical_id": b.id,
                "store_code": b.code,
                "store_name": b.name,
                "host_id": b.company_id,
                "host_name": "Company Owned Branch",
                "address": b.address or "",
                "city": b.city or "",
                "state": b.state or "",
                "state_code": b.state_code or "",
                "pincode": b.pincode or "",
                "gstin": b.gstin or "",
                "phone": b.phone or "",
                "email": b.email or "",
                "is_default": bool(b.is_default),
                "status": "ACTIVE" if b.is_active is not False else "INACTIVE",
                "assigned_staff_count": staff_count_branch.get(b.id, 0),
                "policy": p_dict,
            }
        )

    for w in warehouses:
        pol = policy_map.get(("WAREHOUSE", w.id))
        default_type = "DISTRIBUTION_POINT" if w.is_central_godown else "WAREHOUSE"
        p_dict = _serialize_policy(pol, default_type, w.code, w.name)
        if not VisibilityScopeService.location_allowed(
            vis_scope,
            branch_id=w.branch_id,
            warehouse_id=w.id,
            visibility_group_code=p_dict.get("visibility_group_code"),
        ):
            continue
        if p_dict.get("visibility_group_code"):
            vis_groups.add(p_dict["visibility_group_code"])
        nodes.append(
            {
                "id": f"WAREHOUSE:{w.id}",
                "node_kind": "WAREHOUSE",
                "canonical_id": w.id,
                "store_code": w.code,
                "store_name": w.name,
                "host_id": w.branch_id or cid,
                "host_name": f"Branch {w.branch_id}" if w.branch_id else "Central Warehouse",
                "address": w.address or "",
                "city": w.city or "",
                "state": w.state or "",
                "state_code": "",
                "pincode": w.pincode or "",
                "gstin": "",
                "phone": w.phone or "",
                "email": "",
                "is_default": bool(w.is_default_for_branch),
                "status": "ACTIVE" if w.is_active is not False else "INACTIVE",
                "assigned_staff_count": 0,
                "policy": p_dict,
            }
        )

    for cdl, cust_name in partner_locs:
        pol = policy_map.get(("PARTNER_STORE", cdl.id))
        p_dict = _serialize_policy(pol, "SIS_PARTNER", cdl.store_code, cdl.location_name)
        if not VisibilityScopeService.location_allowed(
            vis_scope,
            customer_store_id=cdl.id,
            visibility_group_code=p_dict.get("visibility_group_code"),
        ):
            continue
        if p_dict.get("visibility_group_code"):
            vis_groups.add(p_dict["visibility_group_code"])
        nodes.append(
            {
                "id": f"CUSTOMER_STORE:{cdl.id}",
                "node_kind": "PARTNER_STORE",
                "canonical_id": cdl.id,
                "store_code": cdl.store_code,
                "store_name": cdl.location_name,
                "host_id": cdl.customer_id,
                "host_name": cust_name or "Partner Retailer",
                "address": cdl.address_line1 or "",
                "city": cdl.city or "",
                "state": cdl.state or "",
                "state_code": cdl.state_code or "",
                "pincode": cdl.pincode or "",
                "gstin": cdl.gstin or "",
                "phone": cdl.phone or "",
                "email": cdl.email or "",
                "is_default": bool(cdl.is_default),
                "status": (cdl.status or "ACTIVE").upper(),
                "assigned_staff_count": staff_count_cdl.get(cdl.id, 0),
                "policy": p_dict,
            }
        )

    return {
        "nodes": nodes,
        "visibility_groups": sorted(vis_groups),
        "my_visibility_scope": vis_scope.to_dict(),
    }


def _apply_policy_fields(pol: ChainNodePolicy, req: Any, code: str, name: str) -> None:
    ntype = (req.chain_node_type or "COCO_RETAIL").strip().upper()
    if ntype not in VALID_CHAIN_NODE_TYPES:
        raise HTTPException(
            status_code=400,
            detail=f"Chain store type '{ntype}' is not recognized.",
        )
    pol.chain_store_code = code
    pol.chain_store_name = name
    pol.chain_node_type = ntype
    pol.parent_branch_id = req.parent_branch_id or None
    pol.default_warehouse_id = req.default_warehouse_id or None
    pol.visibility_group_code = (req.visibility_group_code or "MAIN_CHAIN").strip().upper()
    pol.is_ho = ntype == "HEAD_OFFICE" or bool(getattr(req, "is_ho", False))
    pol.allow_goods_inward = bool(req.allow_goods_inward)
    pol.allow_goods_outward = bool(req.allow_goods_outward)
    pol.allow_inter_branch_indent = bool(req.allow_inter_branch_indent)
    pol.linked_customer_id = req.linked_customer_id or None
    pol.linked_vendor_id = req.linked_vendor_id or None
    pol.transfer_price_book_id = req.transfer_price_book_id or None
    pol.buying_factor = req.buying_factor
    pol.selling_factor = req.selling_factor
    pol.transfer_markup_pct = req.transfer_markup_pct
    pol.credit_limit = req.credit_limit
    pol.franchise_margin_pct = req.franchise_margin_pct
    pol.settlement_bank_json = req.settlement_bank_json or {}
    pol.shoper_comp_code = (req.shoper_comp_code or "").strip().upper() or None
    pol.shoper_environment = req.shoper_environment or "Retail"
    pol.flat_file_format = req.flat_file_format or "JSON_API"
    pol.flat_file_delimiter = req.flat_file_delimiter or ";"
    pol.sync_mode = (req.sync_mode or "ONLINE").upper()
    pol.sync_endpoint = req.sync_endpoint or None
    pol.notes = req.notes or None


@router.post(
    "/branches",
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN, UserRole.ADMIN))],
)
async def create_chain_branch(
    req: ChainBranchUpsertRequest,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(get_current_user),
) -> Dict[str, Any]:
    cid = tenant_ctx.company_id
    code = req.code.strip().upper()

    dup = (
        await db.execute(
            select(Branch.id).where(
                Branch.company_id == cid,
                func.upper(Branch.code) == code,
                Branch.is_deleted.is_(False),
            )
        )
    ).scalars().first()
    if dup:
        raise HTTPException(
            status_code=400,
            detail=f"A chain store or branch with code '{code}' already exists in this company.",
        )

    branch_id = f"br-{uuid.uuid4().hex[:10]}"
    if req.is_default:
        existing_branches = (
            await db.execute(select(Branch).where(Branch.company_id == cid, Branch.is_deleted.is_(False)))
        ).scalars().all()
        for eb in existing_branches:
            eb.is_default = False

    br = Branch(
        id=branch_id,
        company_id=cid,
        code=code,
        name=req.name.strip(),
        is_default=req.is_default,
        is_active=req.is_active,
        is_deleted=False,
        address=req.address,
        city=req.city,
        state=req.state,
        state_code=req.state_code,
        pincode=req.pincode,
        gstin=req.gstin,
        phone=req.phone,
        email=req.email,
    )
    db.add(br)

    pol = ChainNodePolicy(
        id=f"CNP-{uuid.uuid4().hex[:12]}",
        company_id=cid,
        branch_id=branch_id,
        node_kind="INTERNAL_BRANCH",
        node_ref_id=branch_id,
        created_by=current_user.username,
        updated_by=current_user.username,
    )
    _apply_policy_fields(pol, req, code, req.name.strip())
    db.add(pol)

    await db.commit()
    return {"id": branch_id, "code": code, "name": req.name.strip(), "chain_node_type": pol.chain_node_type}


@router.put(
    "/branches/{branch_id}",
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN, UserRole.ADMIN))],
)
async def update_chain_branch(
    branch_id: str,
    req: ChainBranchUpsertRequest,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(get_current_user),
) -> Dict[str, Any]:
    cid = tenant_ctx.company_id
    br = (
        await db.execute(
            select(Branch).where(Branch.id == branch_id, Branch.company_id == cid, Branch.is_deleted.is_(False))
        )
    ).scalar_one_or_none()
    if not br:
        raise HTTPException(status_code=404, detail="Chain branch was not found in this company.")

    code = req.code.strip().upper()
    dup = (
        await db.execute(
            select(Branch.id).where(
                Branch.company_id == cid,
                func.upper(Branch.code) == code,
                Branch.id != branch_id,
                Branch.is_deleted.is_(False),
            )
        )
    ).scalars().first()
    if dup:
        raise HTTPException(status_code=400, detail=f"Another branch already uses code '{code}'.")

    br.code = code
    br.name = req.name.strip()
    br.is_active = req.is_active
    br.address = req.address
    br.city = req.city
    br.state = req.state
    br.state_code = req.state_code
    br.pincode = req.pincode
    br.gstin = req.gstin
    br.phone = req.phone
    br.email = req.email
    if req.is_default:
        others = (
            await db.execute(select(Branch).where(Branch.company_id == cid, Branch.id != branch_id))
        ).scalars().all()
        for o in others:
            o.is_default = False
        br.is_default = True

    pol = (
        await db.execute(
            select(ChainNodePolicy).where(
                ChainNodePolicy.company_id == cid,
                ChainNodePolicy.node_kind == "INTERNAL_BRANCH",
                ChainNodePolicy.node_ref_id == branch_id,
                ChainNodePolicy.is_deleted.is_(False),
            )
        )
    ).scalar_one_or_none()
    if not pol:
        pol = ChainNodePolicy(
            id=f"CNP-{uuid.uuid4().hex[:12]}",
            company_id=cid,
            branch_id=branch_id,
            node_kind="INTERNAL_BRANCH",
            node_ref_id=branch_id,
            created_by=current_user.username,
        )
        db.add(pol)
    pol.updated_by = current_user.username
    _apply_policy_fields(pol, req, code, req.name.strip())

    await db.commit()
    return {"id": br.id, "code": br.code, "name": br.name, "chain_node_type": pol.chain_node_type}


@router.put(
    "/policies/{node_kind}/{node_ref_id}",
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN, UserRole.ADMIN))],
)
async def upsert_chain_node_policy(
    node_kind: str,
    node_ref_id: str,
    req: ChainPolicyUpsertRequest,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(get_current_user),
) -> Dict[str, Any]:
    cid = tenant_ctx.company_id
    kind = node_kind.strip().upper()
    if kind not in {"INTERNAL_BRANCH", "WAREHOUSE", "PARTNER_STORE"}:
        raise HTTPException(status_code=400, detail="Unsupported chain node kind.")

    pol = (
        await db.execute(
            select(ChainNodePolicy).where(
                ChainNodePolicy.company_id == cid,
                ChainNodePolicy.node_kind == kind,
                ChainNodePolicy.node_ref_id == node_ref_id,
                ChainNodePolicy.is_deleted.is_(False),
            )
        )
    ).scalar_one_or_none()
    if not pol:
        pol = ChainNodePolicy(
            id=f"CNP-{uuid.uuid4().hex[:12]}",
            company_id=cid,
            branch_id=node_ref_id if kind == "INTERNAL_BRANCH" else None,
            node_kind=kind,
            node_ref_id=node_ref_id,
            created_by=current_user.username,
        )
        db.add(pol)

    pol.updated_by = current_user.username
    _apply_policy_fields(
        pol,
        req,
        (req.chain_store_code or pol.chain_store_code or node_ref_id).strip().upper(),
        (req.chain_store_name or pol.chain_store_name or node_ref_id).strip(),
    )
    await db.commit()
    return {"id": pol.id, "node_kind": kind, "node_ref_id": node_ref_id, "chain_node_type": pol.chain_node_type}


@router.get("/stock-across-chain")
async def get_stock_across_chain(
    q: Optional[str] = Query(default=None, max_length=100),
    brand: Optional[str] = Query(default=None, max_length=100),
    principal_id: Optional[str] = Query(default=None, max_length=50),
    visibility_group: Optional[str] = Query(default=None, max_length=60),
    node_kind: Optional[str] = Query(default=None, max_length=30),
    in_stock_only: bool = Query(default=False),
    limit: int = Query(default=250, ge=1, le=1000),
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(get_current_user),
) -> Dict[str, Any]:
    """
    Live Multi-Brand & Multi-Principal Stock across Chain Matrix.
    Aggregates real-time Warehouse/Branch batch stock + PSV Partner Store stock under VisibilityScopeService rules.
    """
    cid = tenant_ctx.company_id
    vis_scope = await VisibilityScopeService.resolve_for_user(db, cid, current_user)
    if not vis_scope.allow_cross_chain_stock_view:
        raise HTTPException(
            status_code=403,
            detail="Your visibility profile does not permit viewing Stock across Chain.",
        )

    policies = (
        await db.execute(
            select(ChainNodePolicy).where(ChainNodePolicy.company_id == cid, ChainNodePolicy.is_deleted.is_(False))
        )
    ).scalars().all()
    pol_by_key = {(p.node_kind, p.node_ref_id): p for p in policies}

    warehouses = (
        await db.execute(
            select(Warehouse).where(
                Warehouse.company_id == cid,
                Warehouse.is_deleted.is_(False),
                Warehouse.is_active.is_(True),
            )
        )
    ).scalars().all()
    branches = {
        b.id: b
        for b in (
            await db.execute(select(Branch).where(Branch.company_id == cid, Branch.is_deleted.is_(False)))
        )
        .scalars()
        .all()
    }
    psv_parties = (
        await db.execute(select(PSVParty).where(PSVParty.company_id == cid))
    ).scalars().all()

    # Determine authorized locations
    allowed_wh_ids: Dict[str, Dict[str, Any]] = {}
    for w in warehouses:
        wh_pol = pol_by_key.get(("WAREHOUSE", w.id))
        br_pol = pol_by_key.get(("INTERNAL_BRANCH", w.branch_id)) if w.branch_id else None
        vg = (wh_pol.visibility_group_code if wh_pol else None) or (br_pol.visibility_group_code if br_pol else "MAIN_CHAIN")
        if visibility_group and (vg or "").upper() != visibility_group.strip().upper():
            continue
        if node_kind and node_kind.upper() != "WAREHOUSE" and node_kind.upper() != "INTERNAL_BRANCH":
            continue
        if not VisibilityScopeService.location_allowed(
            vis_scope,
            branch_id=w.branch_id,
            warehouse_id=w.id,
            visibility_group_code=vg,
        ):
            continue
        br = branches.get(w.branch_id) if w.branch_id else None
        allowed_wh_ids[w.id] = {
            "node_id": f"WAREHOUSE:{w.id}",
            "code": w.code,
            "name": w.name,
            "branch_code": br.code if br else None,
            "city": w.city or (br.city if br else "") or "",
            "visibility_group": vg or "MAIN_CHAIN",
            "node_kind": "WAREHOUSE",
        }

    allowed_psv_ids: Dict[str, Dict[str, Any]] = {}
    for p in psv_parties:
        p_pol = pol_by_key.get(("PARTNER_STORE", p.delivery_location_id)) if p.delivery_location_id else None
        vg = p_pol.visibility_group_code if p_pol else "MAIN_CHAIN"
        if visibility_group and (vg or "").upper() != visibility_group.strip().upper():
            continue
        if node_kind and node_kind.upper() != "PARTNER_STORE":
            continue
        if not VisibilityScopeService.location_allowed(
            vis_scope,
            customer_store_id=p.delivery_location_id,
            visibility_group_code=vg,
        ):
            continue
        allowed_psv_ids[p.id] = {
            "node_id": f"CUSTOMER_STORE:{p.delivery_location_id or p.id}",
            "code": p.store_code or p.id,
            "name": p.store_name_snapshot or p.name,
            "city": p.location or "",
            "visibility_group": vg or "MAIN_CHAIN",
            "node_kind": "PARTNER_STORE",
        }

    # Pre-resolve explicit principal query filter if user chose one in dropdown
    explicit_p_brands: set[str] = set()
    explicit_p_skus: set[str] = set()
    explicit_p_styles: set[str] = set()
    explicit_p_codes: set[str] = set()
    if principal_id:
        vpas = (
            await db.execute(
                select(VendorProductAssignment).where(
                    VendorProductAssignment.company_id == cid,
                    VendorProductAssignment.is_deleted.is_(False),
                    VendorProductAssignment.is_active.is_(True),
                    or_(
                        VendorProductAssignment.vendor_party_id == principal_id,
                        VendorProductAssignment.legacy_supplier_id == principal_id,
                    ),
                )
            )
        ).scalars().all()
        for v in vpas:
            if (v.assignment_level or "").upper() == "BRAND":
                if v.assignment_target_code:
                    explicit_p_brands.add(v.assignment_target_code.casefold())
                if v.assignment_target_name:
                    explicit_p_brands.add(v.assignment_target_name.casefold())
            elif (v.assignment_level or "").upper() == "STYLE" and v.assignment_target_code:
                explicit_p_styles.add(v.assignment_target_code.casefold())
            elif v.assignment_target_code:
                explicit_p_skus.add(v.assignment_target_code.casefold())
        pt = (
            await db.execute(select(Party).where(Party.company_id == cid, Party.id == principal_id))
        ).scalar_one_or_none()
        if pt:
            if pt.party_code:
                explicit_p_codes.add(pt.party_code.casefold())
            if pt.legal_name:
                explicit_p_codes.add(pt.legal_name.casefold())

    # Fetch candidate products
    prod_stmt = select(Product).where(Product.company_id == cid, Product.is_deleted.is_(False))
    if q and q.strip():
        pat = f"%{q.strip()}%"
        prod_stmt = prod_stmt.where(
            or_(
                Product.sku.ilike(pat),
                Product.code.ilike(pat),
                Product.name.ilike(pat),
                Product.style_code.ilike(pat),
                Product.barcode.ilike(pat),
                Product.brand.ilike(pat),
            )
        )
    if brand and brand.strip():
        prod_stmt = prod_stmt.where(func.lower(Product.brand) == brand.strip().casefold())
    products = (await db.execute(prod_stmt.order_by(Product.brand.asc(), Product.name.asc()).limit(limit * 2))).scalars().all()

    filtered_products: List[Product] = []
    for pr in products:
        if not VisibilityScopeService.product_allowed(
            vis_scope,
            brand=pr.brand,
            category=pr.category,
            sku=pr.sku or pr.code,
            style_code=pr.style_code,
            vendor_code=pr.vendor_code,
        ):
            continue
        if principal_id:
            b_l = (pr.brand or "").casefold()
            s_l = (pr.style_code or "").casefold()
            sku_l = (pr.sku or pr.code or "").casefold()
            v_l = (pr.vendor_code or "").casefold()
            if not (
                (b_l and b_l in explicit_p_brands)
                or (s_l and s_l in explicit_p_styles)
                or (sku_l and sku_l in explicit_p_skus)
                or (v_l and v_l in explicit_p_codes)
            ):
                continue
        filtered_products.append(pr)
        if len(filtered_products) >= limit:
            break

    if not filtered_products:
        return {
            "scope": vis_scope.to_dict(),
            "nodes": list(allowed_wh_ids.values()) + list(allowed_psv_ids.values()),
            "summary": {"skus_shown": 0, "total_chain_qty": 0, "locations_visible": len(allowed_wh_ids) + len(allowed_psv_ids)},
            "rows": [],
        }

    prod_ids = [p.id for p in filtered_products]
    skus = [p.sku or p.code for p in filtered_products]

    # Warehouse batch stock aggregation
    wh_qty_map: Dict[tuple[str, str], float] = {}
    if allowed_wh_ids:
        wh_rows = (
            await db.execute(
                select(
                    ProductBatchStock.product_id,
                    ProductBatchStock.warehouse_id,
                    func.coalesce(
                        func.sum(
                            ProductBatchStock.quantity
                            - func.coalesce(ProductBatchStock.reserved_quantity, 0)
                            - func.coalesce(ProductBatchStock.damaged_quantity, 0)
                        ),
                        0,
                    ).label("avail"),
                )
                .where(
                    ProductBatchStock.company_id == cid,
                    ProductBatchStock.is_deleted.is_(False),
                    ProductBatchStock.product_id.in_(prod_ids),
                    ProductBatchStock.warehouse_id.in_(list(allowed_wh_ids.keys())),
                )
                .group_by(ProductBatchStock.product_id, ProductBatchStock.warehouse_id)
            )
        ).all()
        for r in wh_rows:
            wh_qty_map[(r.product_id, r.warehouse_id)] = max(0.0, float(r.avail or 0))

    # PSV partner stock aggregation
    psv_qty_map: Dict[tuple[str, str], float] = {}
    if allowed_psv_ids:
        psv_rows = (
            await db.execute(
                select(
                    PSVStockBalance.sku,
                    PSVStockBalance.psv_party_id,
                    func.coalesce(PSVStockBalance.current_balance, 0).label("bal"),
                ).where(
                    PSVStockBalance.company_id == cid,
                    PSVStockBalance.sku.in_(skus),
                    PSVStockBalance.psv_party_id.in_(list(allowed_psv_ids.keys())),
                )
            )
        ).all()
        for r in psv_rows:
            psv_qty_map[(r.sku, r.psv_party_id)] = max(0.0, float(r.bal or 0))

    out_rows: List[Dict[str, Any]] = []
    grand_total_qty = 0.0

    for pr in filtered_products:
        sku_key = pr.sku or pr.code
        wh_breakdown: List[Dict[str, Any]] = []
        psv_breakdown: List[Dict[str, Any]] = []
        total_qty = 0.0

        for wid, wmeta in allowed_wh_ids.items():
            q_val = wh_qty_map.get((pr.id, wid), 0.0)
            if q_val > 0:
                wh_breakdown.append({"code": wmeta["code"], "name": wmeta["name"], "qty": q_val, "visibility_group": wmeta["visibility_group"]})
                total_qty += q_val

        for pid, pmeta in allowed_psv_ids.items():
            q_val = psv_qty_map.get((sku_key, pid), 0.0)
            if q_val > 0:
                psv_breakdown.append({"code": pmeta["code"], "name": pmeta["name"], "qty": q_val, "visibility_group": pmeta["visibility_group"]})
                total_qty += q_val

        # Fallback if a tenant only maintains aggregate Product.stock without batch splits
        if total_qty == 0 and float(pr.stock or 0) > 0 and allowed_wh_ids and not wh_qty_map:
            total_qty = float(pr.stock or 0)

        if in_stock_only and total_qty <= 0:
            continue

        grand_total_qty += total_qty
        cost_masked = vis_scope.mask_cost_and_margin
        out_rows.append(
            {
                "product_id": pr.id,
                "sku": sku_key,
                "barcode": pr.barcode,
                "name": pr.name,
                "brand": pr.brand or "Unbranded",
                "category": pr.category,
                "style_code": pr.style_code,
                "color": pr.color,
                "size": pr.size,
                "vendor_code": pr.vendor_code,
                "mrp": float(pr.mrp or 0),
                "selling_price": float(pr.price or 0),
                "cost_price": None if cost_masked else float(pr.cost_price or pr.buying_price or 0),
                "cost_masked": cost_masked,
                "total_chain_qty": total_qty,
                "warehouses": wh_breakdown,
                "partner_stores": psv_breakdown,
            }
        )

    return {
        "scope": vis_scope.to_dict(),
        "nodes": list(allowed_wh_ids.values()) + list(allowed_psv_ids.values()),
        "summary": {
            "skus_shown": len(out_rows),
            "total_chain_qty": grand_total_qty,
            "locations_visible": len(allowed_wh_ids) + len(allowed_psv_ids),
        },
        "rows": out_rows,
    }


@router.get("/visibility-profiles")
async def list_visibility_profiles(
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(get_current_user),
) -> List[Dict[str, Any]]:
    cid = tenant_ctx.company_id
    rows = (
        await db.execute(
            select(VisibilityScopeProfile)
            .where(VisibilityScopeProfile.company_id == cid, VisibilityScopeProfile.is_deleted.is_(False))
            .order_by(VisibilityScopeProfile.subject_type.asc(), VisibilityScopeProfile.name.asc())
        )
    ).scalars().all()
    return [
        {
            "id": r.id,
            "profile_code": r.profile_code,
            "name": r.name,
            "subject_type": r.subject_type,
            "subject_id": r.subject_id,
            "scope_mode": r.scope_mode,
            "allowed_visibility_groups": r.allowed_visibility_groups or [],
            "allowed_branch_ids": r.allowed_branch_ids or [],
            "allowed_warehouse_ids": r.allowed_warehouse_ids or [],
            "allowed_customer_store_ids": r.allowed_customer_store_ids or [],
            "allowed_brands": r.allowed_brands or [],
            "allowed_principal_ids": r.allowed_principal_ids or [],
            "allowed_categories": r.allowed_categories or [],
            "mask_cost_and_margin": bool(r.mask_cost_and_margin),
            "allow_cross_chain_stock_view": bool(r.allow_cross_chain_stock_view),
            "is_active": bool(r.is_active),
            "notes": r.notes,
        }
        for r in rows
    ]


@router.post(
    "/visibility-profiles",
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN, UserRole.ADMIN))],
)
async def create_visibility_profile(
    req: VisibilityProfileUpsertRequest,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(get_current_user),
) -> Dict[str, Any]:
    cid = tenant_ctx.company_id
    code = req.profile_code.strip().upper()
    dup = (
        await db.execute(
            select(VisibilityScopeProfile.id).where(
                VisibilityScopeProfile.company_id == cid,
                func.upper(VisibilityScopeProfile.profile_code) == code,
                VisibilityScopeProfile.is_deleted.is_(False),
            )
        )
    ).scalars().first()
    if dup:
        raise HTTPException(status_code=400, detail=f"Visibility profile code '{code}' already exists.")

    prof = VisibilityScopeProfile(
        id=f"VSP-{uuid.uuid4().hex[:12]}",
        company_id=cid,
        profile_code=code,
        name=req.name.strip(),
        subject_type=req.subject_type.strip().upper(),
        subject_id=req.subject_id.strip(),
        scope_mode=req.scope_mode.strip().upper(),
        allowed_visibility_groups=req.allowed_visibility_groups,
        allowed_branch_ids=req.allowed_branch_ids,
        allowed_warehouse_ids=req.allowed_warehouse_ids,
        allowed_customer_store_ids=req.allowed_customer_store_ids,
        allowed_brands=req.allowed_brands,
        allowed_principal_ids=req.allowed_principal_ids,
        allowed_categories=req.allowed_categories,
        mask_cost_and_margin=req.mask_cost_and_margin,
        allow_cross_chain_stock_view=req.allow_cross_chain_stock_view,
        is_active=req.is_active,
        is_deleted=False,
        notes=req.notes,
        created_by=current_user.username,
        updated_by=current_user.username,
    )
    db.add(prof)
    await db.commit()
    return {"id": prof.id, "profile_code": prof.profile_code, "name": prof.name}


@router.put(
    "/visibility-profiles/{profile_id}",
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN, UserRole.ADMIN))],
)
async def update_visibility_profile(
    profile_id: str,
    req: VisibilityProfileUpsertRequest,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(get_current_user),
) -> Dict[str, Any]:
    cid = tenant_ctx.company_id
    prof = (
        await db.execute(
            select(VisibilityScopeProfile).where(
                VisibilityScopeProfile.id == profile_id,
                VisibilityScopeProfile.company_id == cid,
                VisibilityScopeProfile.is_deleted.is_(False),
            )
        )
    ).scalar_one_or_none()
    if not prof:
        raise HTTPException(status_code=404, detail="Visibility profile not found.")

    prof.profile_code = req.profile_code.strip().upper()
    prof.name = req.name.strip()
    prof.subject_type = req.subject_type.strip().upper()
    prof.subject_id = req.subject_id.strip()
    prof.scope_mode = req.scope_mode.strip().upper()
    prof.allowed_visibility_groups = req.allowed_visibility_groups
    prof.allowed_branch_ids = req.allowed_branch_ids
    prof.allowed_warehouse_ids = req.allowed_warehouse_ids
    prof.allowed_customer_store_ids = req.allowed_customer_store_ids
    prof.allowed_brands = req.allowed_brands
    prof.allowed_principal_ids = req.allowed_principal_ids
    prof.allowed_categories = req.allowed_categories
    prof.mask_cost_and_margin = req.mask_cost_and_margin
    prof.allow_cross_chain_stock_view = req.allow_cross_chain_stock_view
    prof.is_active = req.is_active
    prof.notes = req.notes
    prof.updated_by = current_user.username
    await db.commit()
    return {"id": prof.id, "profile_code": prof.profile_code, "name": prof.name}


@router.delete(
    "/visibility-profiles/{profile_id}",
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN, UserRole.ADMIN))],
)
async def delete_visibility_profile(
    profile_id: str,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(get_current_user),
) -> Dict[str, Any]:
    cid = tenant_ctx.company_id
    prof = (
        await db.execute(
            select(VisibilityScopeProfile).where(
                VisibilityScopeProfile.id == profile_id,
                VisibilityScopeProfile.company_id == cid,
                VisibilityScopeProfile.is_deleted.is_(False),
            )
        )
    ).scalar_one_or_none()
    if not prof:
        raise HTTPException(status_code=404, detail="Visibility profile not found.")
    prof.is_deleted = True
    prof.is_active = False
    prof.deleted_at = datetime.now(timezone.utc)
    prof.deleted_by = current_user.username
    await db.commit()
    return {"deleted": True, "id": profile_id}


@router.get("/visibility-metadata")
async def get_visibility_metadata(
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(get_current_user),
) -> Dict[str, Any]:
    """Provides Brands, Principals, Visibility Groups, Branches, Warehouses, Partner Stores & Customers for dropdown selectors."""
    cid = tenant_ctx.company_id

    brand_rows = (
        await db.execute(
            select(func.distinct(Product.brand))
            .where(Product.company_id == cid, Product.is_deleted.is_(False), Product.brand.isnot(None))
            .order_by(Product.brand.asc())
        )
    ).scalars().all()
    vpa_brands = (
        await db.execute(
            select(func.distinct(VendorProductAssignment.assignment_target_code)).where(
                VendorProductAssignment.company_id == cid,
                VendorProductAssignment.is_deleted.is_(False),
                VendorProductAssignment.assignment_level == "BRAND",
            )
        )
    ).scalars().all()
    brands = sorted({str(b).strip() for b in list(brand_rows) + list(vpa_brands) if b and str(b).strip()})

    principals_parties = (
        await db.execute(
            select(Party.id, Party.party_code, Party.legal_name)
            .where(Party.company_id == cid, Party.is_deleted.is_(False))
            .order_by(Party.legal_name.asc())
            .limit(200)
        )
    ).all()
    suppliers = (
        await db.execute(
            select(Supplier.id, Supplier.name)
            .where(Supplier.company_id == cid, Supplier.is_deleted.is_(False))
            .order_by(Supplier.name.asc())
            .limit(200)
        )
    ).all()

    principal_items: List[Dict[str, str]] = []
    seen_ids = set()
    for p in principals_parties:
        seen_ids.add(p.id)
        principal_items.append({"id": p.id, "code": p.party_code, "name": p.legal_name, "source": "PARTY"})
    for s in suppliers:
        if s.id not in seen_ids:
            principal_items.append({"id": s.id, "code": s.id, "name": s.name, "source": "SUPPLIER"})

    users = (
        await db.execute(
            select(User.id, User.username, User.full_name, User.role)
            .where(User.company_id == cid, User.is_deleted.is_(False))
            .order_by(User.username.asc())
            .limit(200)
        )
    ).all()

    customers = (
        await db.execute(
            select(Customer.id, Customer.code, Customer.name)
            .where(Customer.company_id == cid, Customer.is_deleted.is_(False))
            .order_by(Customer.name.asc())
            .limit(200)
        )
    ).all()

    branches = (
        await db.execute(
            select(Branch.id, Branch.code, Branch.name).where(Branch.company_id == cid, Branch.is_deleted.is_(False))
        )
    ).all()
    warehouses = (
        await db.execute(
            select(Warehouse.id, Warehouse.code, Warehouse.name).where(Warehouse.company_id == cid, Warehouse.is_deleted.is_(False))
        )
    ).all()

    return {
        "brands": brands,
        "principals": principal_items,
        "users": [{"id": u.id, "username": u.username, "full_name": u.full_name, "role": str(getattr(u.role, "value", u.role))} for u in users],
        "customers": [{"id": c.id, "code": c.code, "name": c.name} for c in customers],
        "branches": [{"id": b.id, "code": b.code, "name": b.name} for b in branches],
        "warehouses": [{"id": w.id, "code": w.code, "name": w.name} for w in warehouses],
    }
