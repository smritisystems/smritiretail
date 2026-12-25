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
Classification: Internal — Duties & Taxes Governance API (Slabs, HSN Rules, Purchase ITC & Revisions)
"""

from datetime import date, datetime, timezone
from decimal import Decimal
import uuid as uuid_pkg
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from ...api.deps import TenantContext, get_company_db, get_current_user, get_tenant_context
from ...models.auth import User, UserRole
from ...models.inventory import Product
from ...models.item_master import Item, ItemTaxProfile, ItemVariant
from ...models.localization import HsnSacCodeRef, TaxReferenceRef
from ...models.tax_management import HsnClassificationRule, TaxRateRevision
from ...services.gst_governance import sync_variant_tax_to_linked_records

router = APIRouter(prefix="/tax-management", tags=["Duties & Taxes Management"])

_TAX_WRITE_ROLES = {UserRole.SYSADMIN, UserRole.MANAGER}
_VALID_ITC = {"ELIGIBLE", "CAPITAL_GOODS", "INELIGIBLE_17_5", "EXEMPT_RCM"}


def _require_tax_admin(user: User) -> None:
    if not user or user.role not in _TAX_WRITE_ROLES:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Modifying statutory tax slabs, HSN rules, or rate revisions requires Manager or Administrator permissions.",
        )


def _new_id(prefix: str) -> str:
    return f"{prefix}_{uuid_pkg.uuid4().hex[:12]}"


# ---------------------------------------------------------------------------
# Schemas
# ---------------------------------------------------------------------------
class TaxSlabCreateRequest(BaseModel):
    code: str = Field(..., min_length=2, max_length=30)
    name: str = Field(..., min_length=2, max_length=100)
    rate: Decimal = Field(..., ge=0, le=100)
    description: Optional[str] = None
    is_active: bool = True


class TaxSlabUpdateRequest(BaseModel):
    name: Optional[str] = Field(None, min_length=2, max_length=100)
    rate: Optional[Decimal] = Field(None, ge=0, le=100)
    description: Optional[str] = None
    is_active: Optional[bool] = None


class HsnMasterCreateRequest(BaseModel):
    code: str = Field(..., min_length=4, max_length=20)
    code_type: str = Field("HSN", max_length=10)
    description: str = Field(..., min_length=2, max_length=500)
    gst_rate: Decimal = Field(..., ge=0, le=100)
    compensation_cess_rate: Decimal = Field(Decimal("0.00"), ge=0, le=100)
    is_active: bool = True


class HsnMasterUpdateRequest(BaseModel):
    description: Optional[str] = Field(None, min_length=2, max_length=500)
    gst_rate: Optional[Decimal] = Field(None, ge=0, le=100)
    compensation_cess_rate: Optional[Decimal] = Field(None, ge=0, le=100)
    is_active: Optional[bool] = None


class HsnRuleCreateRequest(BaseModel):
    rule_name: str = Field(..., min_length=2, max_length=120)
    category: Optional[str] = Field(None, max_length=100)
    brand: Optional[str] = Field(None, max_length=100)
    sub_class: Optional[str] = Field(None, max_length=100)
    hsn_code: str = Field(..., min_length=4, max_length=20)
    gst_rate: Decimal = Field(..., ge=0, le=100)
    cess_rate: Decimal = Field(Decimal("0.00"), ge=0, le=100)
    purchase_tax_rate: Optional[Decimal] = Field(None, ge=0, le=100)
    itc_eligibility: str = Field("ELIGIBLE", max_length=30)
    tax_inclusive: bool = True
    priority: int = Field(10, ge=1, le=999)
    notes: Optional[str] = None


class PurchaseItcBatchRequest(BaseModel):
    product_ids: Optional[List[str]] = None
    category: Optional[str] = None
    purchase_tax_rate: Decimal = Field(..., ge=0, le=100)
    itc_eligibility: str = Field("ELIGIBLE", max_length=30)
    tax_exempt: bool = False


class TaxRevisionCreateRequest(BaseModel):
    title: str = Field(..., min_length=3, max_length=180)
    target_scope: str = Field("CATEGORY", pattern="^(ALL_SKUS|CATEGORY|HSN_CODE|SKU)$")
    scope_value: Optional[str] = Field(None, max_length=120)
    old_gst_rate: Optional[Decimal] = Field(None, ge=0, le=100)
    new_gst_rate: Decimal = Field(..., ge=0, le=100)
    new_cess_rate: Decimal = Field(Decimal("0.00"), ge=0, le=100)
    new_purchase_tax_rate: Optional[Decimal] = Field(None, ge=0, le=100)
    effective_date: date
    notes: Optional[str] = None


# ---------------------------------------------------------------------------
# 1. Statutory GST Slabs (tax_references_ref)
# ---------------------------------------------------------------------------
@router.get("/slabs")
async def list_slabs(
    active_only: bool = Query(False),
    db: AsyncSession = Depends(get_company_db),
    current_user: User = Depends(get_current_user),
):
    stmt = select(TaxReferenceRef).order_by(TaxReferenceRef.rate.asc(), TaxReferenceRef.code.asc())
    if active_only:
        stmt = stmt.where(TaxReferenceRef.is_active.is_(True))
    rows = (await db.execute(stmt)).scalars().all()
    return [
        {
            "id": r.id,
            "tax_type": r.tax_type,
            "code": r.code,
            "name": r.name,
            "rate": float(r.rate),
            "cgst_rate": float(r.cgst_rate),
            "sgst_rate": float(r.sgst_rate),
            "igst_rate": float(r.igst_rate),
            "description": r.description,
            "is_active": bool(r.is_active),
        }
        for r in rows
    ]


@router.post("/slabs", status_code=201)
async def create_slab(
    req: TaxSlabCreateRequest,
    db: AsyncSession = Depends(get_company_db),
    current_user: User = Depends(get_current_user),
):
    _require_tax_admin(current_user)
    clean_code = req.code.strip().upper().replace(" ", "_")
    existing = (await db.execute(select(TaxReferenceRef).where(TaxReferenceRef.code == clean_code))).scalars().first()
    if existing:
        raise HTTPException(status_code=409, detail=f"Tax slab code '{clean_code}' already exists.")

    rate_dec = Decimal(str(req.rate)).quantize(Decimal("0.01"))
    half = (rate_dec / Decimal("2")).quantize(Decimal("0.01"))
    slab = TaxReferenceRef(
        id=_new_id("tax"),
        tax_type="GST",
        code=clean_code,
        name=req.name.strip(),
        rate=rate_dec,
        cgst_rate=half,
        sgst_rate=rate_dec - half,
        igst_rate=rate_dec,
        description=req.description,
        is_active=req.is_active,
    )
    db.add(slab)
    await db.commit()
    await db.refresh(slab)
    return {"id": slab.id, "code": slab.code, "name": slab.name, "rate": float(slab.rate), "is_active": slab.is_active}


@router.put("/slabs/{slab_id}")
async def update_slab(
    slab_id: str,
    req: TaxSlabUpdateRequest,
    db: AsyncSession = Depends(get_company_db),
    current_user: User = Depends(get_current_user),
):
    _require_tax_admin(current_user)
    slab = (await db.execute(select(TaxReferenceRef).where(TaxReferenceRef.id == slab_id))).scalars().first()
    if not slab:
        raise HTTPException(status_code=404, detail="Tax slab not found.")
    if req.name is not None:
        slab.name = req.name.strip()
    if req.rate is not None:
        rate_dec = Decimal(str(req.rate)).quantize(Decimal("0.01"))
        half = (rate_dec / Decimal("2")).quantize(Decimal("0.01"))
        slab.rate = rate_dec
        slab.cgst_rate = half
        slab.sgst_rate = rate_dec - half
        slab.igst_rate = rate_dec
    if req.description is not None:
        slab.description = req.description
    if req.is_active is not None:
        slab.is_active = req.is_active
    await db.commit()
    return {"id": slab.id, "code": slab.code, "name": slab.name, "rate": float(slab.rate), "is_active": slab.is_active}


# ---------------------------------------------------------------------------
# 2. HSN / SAC Master Directory (hsn_sac_codes_ref)
# ---------------------------------------------------------------------------
@router.get("/hsn")
async def list_hsn_master(
    query: Optional[str] = Query(None),
    active_only: bool = Query(False),
    db: AsyncSession = Depends(get_company_db),
    current_user: User = Depends(get_current_user),
):
    stmt = select(HsnSacCodeRef).order_by(HsnSacCodeRef.code.asc())
    if active_only:
        stmt = stmt.where(HsnSacCodeRef.is_active.is_(True))
    if query and query.strip():
        pat = f"%{query.strip()}%"
        stmt = stmt.where(or_(HsnSacCodeRef.code.ilike(pat), HsnSacCodeRef.description.ilike(pat)))
    rows = (await db.execute(stmt)).scalars().all()
    return [
        {
            "id": r.id,
            "code": r.code,
            "code_type": r.code_type,
            "description": r.description,
            "gst_rate": float(r.gst_rate),
            "compensation_cess_rate": float(r.compensation_cess_rate or 0),
            "is_active": bool(r.is_active),
        }
        for r in rows
    ]


@router.post("/hsn", status_code=201)
async def create_hsn_master(
    req: HsnMasterCreateRequest,
    db: AsyncSession = Depends(get_company_db),
    current_user: User = Depends(get_current_user),
):
    _require_tax_admin(current_user)
    clean_code = req.code.strip().replace(".", "")
    existing = (await db.execute(select(HsnSacCodeRef).where(HsnSacCodeRef.code == clean_code))).scalars().first()
    if existing:
        raise HTTPException(status_code=409, detail=f"HSN/SAC code '{clean_code}' already exists.")
    entry = HsnSacCodeRef(
        id=_new_id(req.code_type.lower()),
        code=clean_code,
        code_type=req.code_type.strip().upper() or "HSN",
        description=req.description.strip(),
        gst_rate=Decimal(str(req.gst_rate)).quantize(Decimal("0.01")),
        compensation_cess_rate=Decimal(str(req.compensation_cess_rate)).quantize(Decimal("0.01")),
        is_active=req.is_active,
    )
    db.add(entry)
    await db.commit()
    await db.refresh(entry)
    return {
        "id": entry.id,
        "code": entry.code,
        "code_type": entry.code_type,
        "description": entry.description,
        "gst_rate": float(entry.gst_rate),
        "compensation_cess_rate": float(entry.compensation_cess_rate),
        "is_active": entry.is_active,
    }


@router.put("/hsn/{hsn_id}")
async def update_hsn_master(
    hsn_id: str,
    req: HsnMasterUpdateRequest,
    db: AsyncSession = Depends(get_company_db),
    current_user: User = Depends(get_current_user),
):
    _require_tax_admin(current_user)
    entry = (await db.execute(select(HsnSacCodeRef).where(HsnSacCodeRef.id == hsn_id))).scalars().first()
    if not entry:
        raise HTTPException(status_code=404, detail="HSN/SAC code not found.")
    if req.description is not None:
        entry.description = req.description.strip()
    if req.gst_rate is not None:
        entry.gst_rate = Decimal(str(req.gst_rate)).quantize(Decimal("0.01"))
    if req.compensation_cess_rate is not None:
        entry.compensation_cess_rate = Decimal(str(req.compensation_cess_rate)).quantize(Decimal("0.01"))
    if req.is_active is not None:
        entry.is_active = req.is_active
    await db.commit()
    return {
        "id": entry.id,
        "code": entry.code,
        "description": entry.description,
        "gst_rate": float(entry.gst_rate),
        "compensation_cess_rate": float(entry.compensation_cess_rate),
        "is_active": entry.is_active,
    }


# ---------------------------------------------------------------------------
# 3. HSN Classification Rules (Shoper 9 TallyHSNRules Parity)
# ---------------------------------------------------------------------------
@router.get("/hsn-rules")
async def list_hsn_rules(
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    stmt = (
        select(HsnClassificationRule)
        .where(
            HsnClassificationRule.company_id == tenant_ctx.company_id,
            HsnClassificationRule.is_deleted.is_(False),
        )
        .order_by(HsnClassificationRule.priority.asc(), HsnClassificationRule.rule_name.asc())
    )
    rows = (await db.execute(stmt)).scalars().all()
    return [
        {
            "id": r.id,
            "rule_name": r.rule_name,
            "category": r.category,
            "brand": r.brand,
            "sub_class": r.sub_class,
            "hsn_code": r.hsn_code,
            "gst_rate": float(r.gst_rate),
            "cess_rate": float(r.cess_rate or 0),
            "purchase_tax_rate": float(r.purchase_tax_rate) if r.purchase_tax_rate is not None else float(r.gst_rate),
            "itc_eligibility": r.itc_eligibility,
            "tax_inclusive": bool(r.tax_inclusive),
            "priority": r.priority,
            "notes": r.notes,
        }
        for r in rows
    ]


@router.post("/hsn-rules", status_code=201)
async def create_hsn_rule(
    req: HsnRuleCreateRequest,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(get_current_user),
):
    _require_tax_admin(current_user)
    itc_norm = req.itc_eligibility.strip().upper()
    if itc_norm not in _VALID_ITC:
        raise HTTPException(status_code=400, detail="Unsupported ITC eligibility code.")
    rule = HsnClassificationRule(
        id=_new_id("hrule"),
        uuid=str(uuid_pkg.uuid4()),
        company_id=tenant_ctx.company_id,
        branch_id=tenant_ctx.branch_id,
        created_by=current_user.id,
        rule_name=req.rule_name.strip(),
        category=req.category.strip() if req.category else None,
        brand=req.brand.strip() if req.brand else None,
        sub_class=req.sub_class.strip() if req.sub_class else None,
        hsn_code=req.hsn_code.strip().replace(".", ""),
        gst_rate=Decimal(str(req.gst_rate)).quantize(Decimal("0.01")),
        cess_rate=Decimal(str(req.cess_rate)).quantize(Decimal("0.01")),
        purchase_tax_rate=(
            Decimal(str(req.purchase_tax_rate)).quantize(Decimal("0.01"))
            if req.purchase_tax_rate is not None
            else Decimal(str(req.gst_rate)).quantize(Decimal("0.01"))
        ),
        itc_eligibility=itc_norm,
        tax_inclusive=req.tax_inclusive,
        priority=req.priority,
        notes=req.notes,
    )
    db.add(rule)
    await db.commit()
    return {"id": rule.id, "rule_name": rule.rule_name, "hsn_code": rule.hsn_code}


@router.delete("/hsn-rules/{rule_id}")
async def delete_hsn_rule(
    rule_id: str,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(get_current_user),
):
    _require_tax_admin(current_user)
    rule = (
        await db.execute(
            select(HsnClassificationRule).where(
                HsnClassificationRule.id == rule_id,
                HsnClassificationRule.company_id == tenant_ctx.company_id,
            )
        )
    ).scalars().first()
    if not rule:
        raise HTTPException(status_code=404, detail="HSN rule not found.")
    rule.is_deleted = True
    rule.deleted_at = datetime.now(timezone.utc)
    rule.deleted_by = current_user.id
    await db.commit()
    return {"success": True}


@router.post("/hsn-rules/{rule_id}/apply")
async def apply_hsn_rule(
    rule_id: str,
    only_missing_hsn: bool = Query(False),
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(get_current_user),
):
    _require_tax_admin(current_user)
    rule = (
        await db.execute(
            select(HsnClassificationRule).where(
                HsnClassificationRule.id == rule_id,
                HsnClassificationRule.company_id == tenant_ctx.company_id,
                HsnClassificationRule.is_deleted.is_(False),
            )
        )
    ).scalars().first()
    if not rule:
        raise HTTPException(status_code=404, detail="HSN rule not found.")

    stmt = select(Product).where(
        Product.company_id == tenant_ctx.company_id,
        Product.is_deleted.is_(False),
    )
    if rule.category:
        stmt = stmt.where(func.lower(Product.category) == rule.category.strip().lower())
    if rule.brand:
        stmt = stmt.where(func.lower(Product.brand) == rule.brand.strip().lower())
    if only_missing_hsn:
        stmt = stmt.where(or_(Product.hsn_code.is_(None), Product.hsn_code == "", Product.hsn_code == "0000"))

    matched = (await db.execute(stmt)).scalars().all()
    updated = 0
    for prod in matched:
        if (prod.code or "").strip().upper().startswith("QUAR"):
            continue
        await sync_variant_tax_to_linked_records(
            db,
            company_id=tenant_ctx.company_id,
            product=prod,
            gst_rate=rule.gst_rate,
            hsn_code=rule.hsn_code,
            cess_rate=rule.cess_rate,
            tax_inclusive=rule.tax_inclusive,
            purchase_tax_rate=rule.purchase_tax_rate,
            itc_eligibility=rule.itc_eligibility,
        )
        updated += 1
    await db.commit()
    return {"rule_id": rule.id, "updated_skus": updated}


# ---------------------------------------------------------------------------
# 4. Purchase GST & ITC Rules Batch Update
# ---------------------------------------------------------------------------
@router.post("/purchase-itc/batch")
async def batch_update_purchase_itc(
    req: PurchaseItcBatchRequest,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(get_current_user),
):
    _require_tax_admin(current_user)
    itc_norm = req.itc_eligibility.strip().upper()
    if itc_norm not in _VALID_ITC:
        raise HTTPException(status_code=400, detail="Unsupported ITC eligibility value.")

    stmt = select(Product).where(
        Product.company_id == tenant_ctx.company_id,
        Product.is_deleted.is_(False),
    )
    if req.product_ids:
        stmt = stmt.where(Product.id.in_(req.product_ids))
    elif req.category and req.category.upper() != "ALL":
        stmt = stmt.where(func.lower(Product.category) == req.category.strip().lower())
    else:
        raise HTTPException(status_code=400, detail="Select at least one SKU or Category to update Purchase ITC rules.")

    prods = (await db.execute(stmt)).scalars().all()
    updated = 0
    for prod in prods:
        await sync_variant_tax_to_linked_records(
            db,
            company_id=tenant_ctx.company_id,
            product=prod,
            purchase_tax_rate=req.purchase_tax_rate,
            itc_eligibility=itc_norm,
            tax_exempt=req.tax_exempt,
        )
        updated += 1
    await db.commit()
    return {"updated_skus": updated, "itc_eligibility": itc_norm}


# ---------------------------------------------------------------------------
# 5. Scheduled & Historical Tax Revisions (Shoper 9 SalesTaxRevision Parity)
# ---------------------------------------------------------------------------
@router.get("/revisions")
async def list_tax_revisions(
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    stmt = (
        select(TaxRateRevision)
        .where(
            TaxRateRevision.company_id == tenant_ctx.company_id,
            TaxRateRevision.is_deleted.is_(False),
        )
        .order_by(TaxRateRevision.effective_date.desc(), TaxRateRevision.created_at.desc())
    )
    rows = (await db.execute(stmt)).scalars().all()
    return [
        {
            "id": r.id,
            "revision_code": r.revision_code,
            "title": r.title,
            "target_scope": r.target_scope,
            "scope_value": r.scope_value,
            "old_gst_rate": float(r.old_gst_rate) if r.old_gst_rate is not None else None,
            "new_gst_rate": float(r.new_gst_rate),
            "new_cess_rate": float(r.new_cess_rate or 0),
            "new_purchase_tax_rate": float(r.new_purchase_tax_rate) if r.new_purchase_tax_rate is not None else None,
            "effective_date": r.effective_date.isoformat() if r.effective_date else None,
            "applied_at": r.applied_at.isoformat() if r.applied_at else None,
            "applied_by": r.applied_by,
            "status": r.status,
            "affected_count": int(r.affected_count or 0),
            "notes": r.notes,
        }
        for r in rows
    ]


@router.post("/revisions", status_code=201)
async def create_tax_revision(
    req: TaxRevisionCreateRequest,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(get_current_user),
):
    _require_tax_admin(current_user)
    if req.target_scope != "ALL_SKUS" and not (req.scope_value and req.scope_value.strip()):
        raise HTTPException(status_code=400, detail="Scope value is required unless target scope is ALL_SKUS.")
    rev = TaxRateRevision(
        id=_new_id("trev"),
        uuid=str(uuid_pkg.uuid4()),
        company_id=tenant_ctx.company_id,
        branch_id=tenant_ctx.branch_id,
        created_by=current_user.id,
        revision_code=f"TREV-{datetime.now(timezone.utc).strftime('%Y%m%d%H%M%S')}",
        title=req.title.strip(),
        target_scope=req.target_scope,
        scope_value=req.scope_value.strip() if req.scope_value else None,
        old_gst_rate=Decimal(str(req.old_gst_rate)).quantize(Decimal("0.01")) if req.old_gst_rate is not None else None,
        new_gst_rate=Decimal(str(req.new_gst_rate)).quantize(Decimal("0.01")),
        new_cess_rate=Decimal(str(req.new_cess_rate)).quantize(Decimal("0.01")),
        new_purchase_tax_rate=(
            Decimal(str(req.new_purchase_tax_rate)).quantize(Decimal("0.01"))
            if req.new_purchase_tax_rate is not None
            else None
        ),
        effective_date=req.effective_date,
        status="SCHEDULED",
        notes=req.notes,
    )
    db.add(rev)
    await db.commit()
    return {"id": rev.id, "revision_code": rev.revision_code, "status": rev.status}


@router.post("/revisions/{revision_id}/apply")
async def apply_tax_revision(
    revision_id: str,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(get_current_user),
):
    _require_tax_admin(current_user)
    rev = (
        await db.execute(
            select(TaxRateRevision).where(
                TaxRateRevision.id == revision_id,
                TaxRateRevision.company_id == tenant_ctx.company_id,
                TaxRateRevision.is_deleted.is_(False),
            )
        )
    ).scalars().first()
    if not rev:
        raise HTTPException(status_code=404, detail="Tax rate revision not found.")
    if rev.status == "APPLIED":
        raise HTTPException(status_code=409, detail="This tax revision has already been applied.")

    stmt = select(Product).where(
        Product.company_id == tenant_ctx.company_id,
        Product.is_deleted.is_(False),
    )
    if rev.target_scope == "CATEGORY" and rev.scope_value:
        stmt = stmt.where(func.lower(Product.category) == rev.scope_value.strip().lower())
    elif rev.target_scope == "HSN_CODE" and rev.scope_value:
        stmt = stmt.where(Product.hsn_code == rev.scope_value.strip().replace(".", ""))
    elif rev.target_scope == "SKU" and rev.scope_value:
        val = rev.scope_value.strip()
        stmt = stmt.where(or_(Product.sku == val, Product.code == val))

    if rev.old_gst_rate is not None:
        stmt = stmt.where(Product.gst_percentage == rev.old_gst_rate)

    matched = (await db.execute(stmt)).scalars().all()
    count = 0
    for prod in matched:
        if (prod.code or "").strip().upper().startswith("QUAR"):
            continue
        await sync_variant_tax_to_linked_records(
            db,
            company_id=tenant_ctx.company_id,
            product=prod,
            gst_rate=rev.new_gst_rate,
            cess_rate=rev.new_cess_rate,
            purchase_tax_rate=rev.new_purchase_tax_rate,
        )
        count += 1

    rev.status = "APPLIED"
    rev.applied_at = datetime.now(timezone.utc)
    rev.applied_by = current_user.username or current_user.id
    rev.affected_count = count
    await db.commit()
    return {"id": rev.id, "status": rev.status, "affected_count": count}


@router.delete("/revisions/{revision_id}")
async def cancel_tax_revision(
    revision_id: str,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(get_current_user),
):
    _require_tax_admin(current_user)
    rev = (
        await db.execute(
            select(TaxRateRevision).where(
                TaxRateRevision.id == revision_id,
                TaxRateRevision.company_id == tenant_ctx.company_id,
            )
        )
    ).scalars().first()
    if not rev:
        raise HTTPException(status_code=404, detail="Tax revision not found.")
    if rev.status == "APPLIED":
        rev.is_deleted = True
    else:
        rev.status = "CANCELLED"
        rev.is_deleted = True
    rev.deleted_at = datetime.now(timezone.utc)
    rev.deleted_by = current_user.id
    await db.commit()
    return {"success": True}
