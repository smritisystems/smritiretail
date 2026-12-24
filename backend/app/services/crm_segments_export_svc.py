"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 7.2.0
Created      : 2026-12-20
Modified     : 2026-12-20
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Internal
@SmritiCapability(entity="customer", capability="customer.crud", role="ADAPTER", canonicalOwner="backend/app/services/crm.py")
"""

import csv
import io
import uuid
from typing import Any, Dict, List, Optional
from fastapi import HTTPException
from fastapi.responses import JSONResponse, StreamingResponse
from sqlalchemy import func, select, text as sa_text
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from ..api.deps import TenantContext
from ..models.crm import CrmSegment, CrmSegmentMembership, Customer, CustomerGroup, CustomerPolicy, CustomerPriceGroup
from ..models.pricing import SalesFactor
from ..models.loyalty import LoyaltyMember, LoyaltyPointsLedger, LoyaltyTier
from ..schemas.crm import CustomerGroupUpdate, CustomerPriceGroupPayload
from .sales_hook import write_loyalty_bonus, write_loyalty_expiry


def _customer_export_row(c: Customer, *, include_group_code: bool = False) -> Dict[str, str]:
    grp = c.group
    pol = c.policy
    row = {
        "code": c.code or "",
        "name": c.name or "",
        "mobile": c.mobile or "",
        "email": c.email or "",
        "gst_number": c.gst_number or "",
        "customer_type": c.customer_type or "",
        "environment": c.environment or "",
        "status": c.status or "Active",
        "outstanding": str(c.outstanding or 0),
    }
    if include_group_code:
        row["group_code"] = (grp.code if grp else "") or ""
    row.update({
        "group_name": grp.name if grp else "",
        "credit_limit": str(grp.credit_limit if grp else 0),
        "credit_days": str(grp.credit_days if grp else 0),
        "payment_category": (pol.payment_category if pol else "") or "",
        "payment_term": (pol.payment_term if pol else "") or "",
        "tags": "|".join(c.tags or []),
    })
    return row


class CrmSegmentsExportService:
    """Service layer for customer groups, segments, loyalty adjustments, and exports."""

    def __init__(self, db: AsyncSession, tenant_ctx: TenantContext):
        self.db = db
        self.tenant_ctx = tenant_ctx

    async def get_customer_loyalty(self, customer_id: str) -> Dict[str, Any]:
        """Return loyalty membership, tier name, and recent ledger entries for a customer."""
        member = (await self.db.execute(
            select(LoyaltyMember).where(
                LoyaltyMember.customer_id == customer_id,
                LoyaltyMember.company_id == self.tenant_ctx.company_id,
                LoyaltyMember.is_deleted.is_(False),
            )
        )).scalars().first()
        if not member:
            return {
                "customer_id": customer_id,
                "enrolled": False,
                "member_id": None,
                "card_number": None,
                "loyalty_program_id": None,
                "loyalty_program_code": None,
                "tier_id": None,
                "tier_name": None,
                "current_points_balance": 0,
                "total_points_earned": 0,
                "total_points_redeemed": 0,
                "total_lifetime_spend": 0,
                "joined_date": None,
                "recent_transactions": [],
            }

        tier_name = None
        if member.loyalty_tier_id:
            tier = (await self.db.execute(
                select(LoyaltyTier).where(LoyaltyTier.id == member.loyalty_tier_id)
            )).scalars().first()
            tier_name = tier.name if tier else None

        txns = (await self.db.execute(
            select(LoyaltyPointsLedger)
            .where(LoyaltyPointsLedger.member_id == member.id)
            .order_by(LoyaltyPointsLedger.timestamp.desc())
            .limit(10)
        )).scalars().all()
        recent_transactions = [
            {
                "id": t.id,
                "transaction_type": t.transaction_type,
                "points": float(t.points or 0),
                "reference_invoice_id": t.reference_invoice_id,
                "narration": t.narration,
                "timestamp": t.timestamp.isoformat() if t.timestamp else None,
            }
            for t in txns
        ]

        return {
            "customer_id": customer_id,
            "enrolled": True,
            "member_id": member.id,
            "card_number": member.card_number,
            "loyalty_program_id": member.loyalty_program_id,
            "loyalty_program_code": member.loyalty_program_code,
            "tier_id": member.loyalty_tier_id,
            "tier_name": tier_name,
            "current_points_balance": float(member.current_points_balance or 0),
            "total_points_earned": float(member.total_points_earned or 0),
            "total_points_redeemed": float(member.total_points_redeemed or 0),
            "total_lifetime_spend": float(member.total_lifetime_spend or 0),
            "joined_date": member.joined_date.isoformat() if member.joined_date else None,
            "recent_transactions": recent_transactions,
        }

    async def adjust_loyalty_points(
        self,
        *,
        member_id: str,
        points: float,
        reason: str,
        reference_id: str,
        current_user: Any,
        mode: str,
    ) -> Dict[str, Any]:
        """Grant BONUS points or expire/deduct points for a loyalty member."""
        role = (getattr(current_user, "role", "") or "").upper()
        if role not in ("ADMIN", "SYSADMIN", "SUPERADMIN", "MANAGER"):
            verb = "grant loyalty bonus points" if mode == "bonus" else "expire loyalty points"
            raise HTTPException(status_code=403, detail={
                "code": "SMRITI-PERM-001",
                "message": f"Only managers or administrators can {verb}.",
            })
        if points <= 0:
            raise HTTPException(status_code=422, detail={
                "code": "SMRITI-VAL-001",
                "message": "Points must be greater than zero.",
            })

        creator = getattr(current_user, "id", None) or "system"
        writer = write_loyalty_bonus if mode == "bonus" else write_loyalty_expiry
        default_ref_prefix = "BONUS" if mode == "bonus" else "EXPIRY"
        ok = await writer(
            db=self.db,
            member_id=member_id,
            company_id=self.tenant_ctx.company_id,
            branch_id=self.tenant_ctx.branch_id,
            points=points,
            reason=reason,
            reference_id=reference_id or f"{default_ref_prefix}-{member_id}",
            creator=creator,
        )
        await self.db.commit()
        if not ok:
            raise HTTPException(status_code=404, detail={
                "code": "SMRITI-DATA-001",
                "message": f"Loyalty member '{member_id}' not found or inactive.",
            })
        if mode == "bonus":
            return {"member_id": member_id, "bonus_points": points, "status": "granted"}
        return {"member_id": member_id, "expired_points": points, "status": "expired"}

    async def update_customer_group(self, group_id: str, group_in: CustomerGroupUpdate) -> CustomerGroup:
        """Update mutable fields on a tenant-scoped or global customer group."""
        stmt = select(CustomerGroup).where(
            CustomerGroup.id == group_id,
            (CustomerGroup.company_id == self.tenant_ctx.company_id) | (CustomerGroup.company_id.is_(None)),
            CustomerGroup.is_deleted.is_(False),
        )
        group = (await self.db.execute(stmt)).scalars().first()
        if not group:
            raise HTTPException(status_code=404, detail="Customer group not found")

        update_data = group_in.model_dump(exclude_unset=True, by_alias=False)
        for field, value in update_data.items():
            if hasattr(group, field):
                setattr(group, field, value)

        await self.db.commit()
        await self.db.refresh(group)
        return group

    @staticmethod
    def _serialize_price_group(
        g: CustomerPriceGroup,
        customer_counts: Dict[str, int],
        factor_counts: Dict[str, int],
    ) -> Dict[str, Any]:
        code_upper = (g.code or "").strip().upper()
        tax_exclusive = bool(g.tax_exclusive_invoice)
        return {
            "id": g.code,
            "uuid": g.uuid,
            "code": code_upper,
            "name": g.description,
            "description": g.description,
            "payment_terms": g.payment_terms or "PT",
            "paymentTerms": g.payment_terms or "PT",
            "credit_days": int(g.credit_days or 0),
            "creditDays": int(g.credit_days or 0),
            "dest_tax_type": g.dest_tax_type or "Local",
            "destTaxType": g.dest_tax_type or "Local",
            "credit_limit": float(g.credit_limit or 0),
            "creditLimit": float(g.credit_limit or 0),
            "unlimited_credit": False,
            "is_factor_by_class": bool(g.is_factor_by_class),
            "itemClassificationPriceFactorApplicable": bool(g.is_factor_by_class),
            "allow_credit_invoice": bool(g.allow_credit_invoice),
            "allowCreditInvoice": bool(g.allow_credit_invoice),
            "can_purchase_on_credit": bool(g.allow_credit_invoice),
            "allow_cash_invoice": bool(g.allow_cash_invoice),
            "allowCashInvoice": bool(g.allow_cash_invoice),
            "tax_exclusive_invoice": tax_exclusive,
            "taxExclusiveInvoice": tax_exclusive,
            "tax_inclusive": not tax_exclusive,
            "is_tax_inclusive": not tax_exclusive,
            "isTaxInclusive": not tax_exclusive,
            "allow_misc_issue": bool(g.allow_misc_issue),
            "allowMiscIssue": bool(g.allow_misc_issue),
            "status": g.status or ("Active" if g.is_active else "Inactive"),
            "is_active": bool(g.is_active),
            "linked_customer_count": customer_counts.get(code_upper, 0),
            "linkedCustomerCount": customer_counts.get(code_upper, 0),
            "linked_factor_count": factor_counts.get(code_upper, 0),
            "linkedFactorCount": factor_counts.get(code_upper, 0),
            "created_at": g.created_at.isoformat() if g.created_at else None,
            "modified_at": g.modified_at.isoformat() if g.modified_at else None,
        }

    async def list_customer_price_groups(self, skip: int = 0, limit: int = 100) -> List[Dict[str, Any]]:
        """List active customer price groups (tenant overrides merged over global baseline)."""
        company_id = self.tenant_ctx.company_id
        stmt = (
            select(CustomerPriceGroup)
            .where(
                CustomerPriceGroup.is_deleted.is_(False),
                (CustomerPriceGroup.company_id == company_id) | (CustomerPriceGroup.company_id.is_(None)),
            )
            .order_by(CustomerPriceGroup.code)
        )
        rows = (await self.db.execute(stmt)).scalars().all()

        # Merge global baselines with tenant-specific overrides keyed by uppercase code
        merged: Dict[str, CustomerPriceGroup] = {}
        for row in rows:
            c = (row.code or "").strip().upper()
            if not c:
                continue
            if c not in merged or row.company_id == company_id:
                merged[c] = row

        # Live assignment counts per price_group_code for the current company
        cust_counts: Dict[str, int] = {}
        cp_stmt = (
            select(func.upper(CustomerPolicy.price_group_code), func.count(CustomerPolicy.id))
            .where(
                CustomerPolicy.company_id == company_id,
                CustomerPolicy.is_deleted.is_(False),
                CustomerPolicy.price_group_code.is_not(None),
            )
            .group_by(func.upper(CustomerPolicy.price_group_code))
        )
        for pg_code, cnt in (await self.db.execute(cp_stmt)).all():
            if pg_code:
                cust_counts[str(pg_code).strip().upper()] = int(cnt or 0)

        factor_counts: Dict[str, int] = {}
        sf_stmt = (
            select(func.upper(SalesFactor.price_group_code), func.count(SalesFactor.id))
            .where(
                (SalesFactor.company_id == company_id) | (SalesFactor.company_id.is_(None)),
                SalesFactor.is_deleted.is_(False),
                SalesFactor.is_active.is_(True),
                SalesFactor.price_group_code.is_not(None),
            )
            .group_by(func.upper(SalesFactor.price_group_code))
        )
        for sf_code, cnt in (await self.db.execute(sf_stmt)).all():
            if sf_code:
                factor_counts[str(sf_code).strip().upper()] = int(cnt or 0)

        ordered = sorted(merged.values(), key=lambda r: (r.code or "").upper())
        sliced = ordered[skip : skip + limit]
        return [self._serialize_price_group(g, cust_counts, factor_counts) for g in sliced]

    async def upsert_customer_price_group(
        self, payload: CustomerPriceGroupPayload, target_code: Optional[str] = None
    ) -> Dict[str, Any]:
        """Create or update a tenant-scoped Customer Price Group."""
        company_id = self.tenant_ctx.company_id
        code_upper = (target_code or payload.code or "").strip().upper()
        if not code_upper:
            raise HTTPException(status_code=422, detail="Customer Price Group code is required.")
        desc = (payload.description or "").strip()
        if not desc:
            raise HTTPException(status_code=422, detail="Customer Price Group description is required.")

        tax_exclusive = bool(payload.tax_exclusive_invoice)
        if payload.is_tax_inclusive is not None:
            tax_exclusive = not bool(payload.is_tax_inclusive)

        stmt = select(CustomerPriceGroup).where(
            CustomerPriceGroup.company_id == company_id,
            func.upper(CustomerPriceGroup.code) == code_upper,
            CustomerPriceGroup.is_deleted.is_(False),
        )
        existing = (await self.db.execute(stmt)).scalars().first()

        if existing:
            existing.description = desc
            existing.payment_terms = payload.payment_terms or "PT"
            existing.credit_days = int(payload.credit_days or 0)
            existing.credit_limit = payload.credit_limit or 0
            existing.dest_tax_type = payload.dest_tax_type or "Local"
            existing.is_factor_by_class = bool(payload.is_factor_by_class)
            existing.allow_credit_invoice = bool(payload.allow_credit_invoice)
            existing.allow_cash_invoice = bool(payload.allow_cash_invoice)
            existing.tax_exclusive_invoice = tax_exclusive
            existing.is_tax_inclusive = not tax_exclusive
            existing.allow_misc_issue = bool(payload.allow_misc_issue)
            existing.status = payload.status or "Active"
            existing.is_active = (existing.status == "Active")
            record = existing
        else:
            record = CustomerPriceGroup(
                id=f"cpg-{company_id[:8]}-{code_upper.lower()}-{uuid.uuid4().hex[:6]}",
                company_id=company_id,
                branch_id=self.tenant_ctx.branch_id,
                code=code_upper,
                description=desc,
                payment_terms=payload.payment_terms or "PT",
                credit_days=int(payload.credit_days or 0),
                credit_limit=payload.credit_limit or 0,
                dest_tax_type=payload.dest_tax_type or "Local",
                is_factor_by_class=bool(payload.is_factor_by_class),
                allow_credit_invoice=bool(payload.allow_credit_invoice),
                allow_cash_invoice=bool(payload.allow_cash_invoice),
                tax_exclusive_invoice=tax_exclusive,
                is_tax_inclusive=not tax_exclusive,
                allow_misc_issue=bool(payload.allow_misc_issue),
                status=payload.status or "Active",
                is_active=((payload.status or "Active") == "Active"),
            )
            self.db.add(record)

        await self.db.commit()
        await self.db.refresh(record)
        return self._serialize_price_group(record, {}, {})

    async def delete_customer_price_group(self, group_code: str) -> Dict[str, Any]:
        """Soft-delete a tenant-scoped Customer Price Group (or create tenant tombstone for global seed)."""
        company_id = self.tenant_ctx.company_id
        code_upper = (group_code or "").strip().upper()
        if not code_upper:
            raise HTTPException(status_code=422, detail="Price Group code is required.")

        stmt = select(CustomerPriceGroup).where(
            CustomerPriceGroup.company_id == company_id,
            func.upper(CustomerPriceGroup.code) == code_upper,
            CustomerPriceGroup.is_deleted.is_(False),
        )
        existing = (await self.db.execute(stmt)).scalars().first()
        if existing:
            existing.is_deleted = True
            existing.is_active = False
            existing.status = "Inactive"
            await self.db.commit()
            return {"code": code_upper, "status": "deleted"}

        # Check if deleting a global baseline template -> tombstone in tenant scope
        global_stmt = select(CustomerPriceGroup).where(
            CustomerPriceGroup.company_id.is_(None),
            func.upper(CustomerPriceGroup.code) == code_upper,
            CustomerPriceGroup.is_deleted.is_(False),
        )
        global_row = (await self.db.execute(global_stmt)).scalars().first()
        if not global_row:
            raise HTTPException(status_code=404, detail=f"Customer Price Group '{code_upper}' not found.")

        tombstone = CustomerPriceGroup(
            id=f"cpg-{company_id[:8]}-{code_upper.lower()}-del-{uuid.uuid4().hex[:6]}",
            company_id=company_id,
            branch_id=self.tenant_ctx.branch_id,
            code=code_upper,
            description=global_row.description,
            is_active=False,
            is_deleted=True,
            status="Inactive",
        )
        self.db.add(tombstone)
        await self.db.commit()
        return {"code": code_upper, "status": "deleted"}

    async def set_customer_group_code(self, group_id: str, payload: dict) -> Dict[str, Any]:
        """Set or update the short code for a CustomerGroup."""
        grp = (await self.db.execute(
            select(CustomerGroup).where(
                CustomerGroup.id == group_id,
                CustomerGroup.company_id == self.tenant_ctx.company_id,
                CustomerGroup.is_deleted.is_(False),
            )
        )).scalars().first()
        if not grp:
            raise HTTPException(status_code=404, detail="Customer group not found")
        new_code = (payload.get("code") or "").strip().upper()
        if not new_code:
            raise HTTPException(status_code=422, detail="code is required and must not be blank")
        grp.code = new_code
        await self.db.commit()
        return {"id": grp.id, "name": grp.name, "code": grp.code, "status": "updated"}

    async def list_crm_segments(
        self,
        *,
        skip: int = 0,
        limit: int = 100,
        segment_type: Optional[str] = None,
        include_tag_derived: bool = True,
    ) -> List[Dict[str, Any]]:
        """List DB-backed CRM segments with optional fallback to tag-derived segments."""
        stmt = select(CrmSegment).where(
            CrmSegment.company_id == self.tenant_ctx.company_id,
            CrmSegment.is_deleted.is_(False),
            CrmSegment.is_active.is_(True),
        )
        if segment_type:
            stmt = stmt.where(CrmSegment.segment_type == segment_type)
        stmt = stmt.order_by(CrmSegment.name).offset(skip).limit(limit)
        segments = (await self.db.execute(stmt)).scalars().all()

        if segments:
            return [
                {
                    "id": s.id,
                    "code": s.code,
                    "name": s.name,
                    "description": s.description,
                    "segment_type": s.segment_type,
                    "member_count": s.member_count,
                    "rule_definition": s.rule_definition,
                    "is_active": s.is_active,
                    "source": "DB",
                }
                for s in segments
            ]

        if not include_tag_derived:
            return []
        tag_stmt = sa_text("""
            SELECT tag AS segment_name, COUNT(DISTINCT id) AS member_count
            FROM customers, UNNEST(tags) AS tag
            WHERE company_id = :company_id
              AND is_deleted = false AND status = 'Active'
              AND tag IS NOT NULL AND tag != ''
            GROUP BY tag ORDER BY member_count DESC
            OFFSET :skip LIMIT :lim
        """)
        rows = (await self.db.execute(
            tag_stmt, {"company_id": self.tenant_ctx.company_id, "skip": skip, "lim": limit}
        )).fetchall()
        return [
            {
                "id": None, "code": row[0], "name": row[0], "description": None,
                "segment_type": "TAG_BASED", "member_count": row[1], "rule_definition": None,
                "is_active": True, "source": "TAG_DERIVED",
            }
            for row in rows
        ]

    async def create_crm_segment(self, payload: dict) -> Dict[str, Any]:
        """Create a named CRM segment."""
        seg = CrmSegment(
            id=f"seg-{uuid.uuid4().hex[:12]}",
            company_id=self.tenant_ctx.company_id,
            branch_id=self.tenant_ctx.branch_id,
            code=payload.get("code", "").strip().upper(),
            name=payload.get("name", "").strip(),
            description=payload.get("description"),
            segment_type=payload.get("segment_type", "MANUAL"),
            rule_definition=payload.get("rule_definition"),
            is_active=True,
        )
        if not seg.code or not seg.name:
            raise HTTPException(status_code=422, detail="code and name are required")
        self.db.add(seg)
        await self.db.commit()
        await self.db.refresh(seg)
        return {"id": seg.id, "code": seg.code, "name": seg.name, "segment_type": seg.segment_type}

    async def get_crm_segment(self, segment_id: str) -> Dict[str, Any]:
        """Get CRM segment details and live membership count."""
        seg = (await self.db.execute(
            select(CrmSegment).where(
                CrmSegment.id == segment_id,
                CrmSegment.company_id == self.tenant_ctx.company_id,
                CrmSegment.is_deleted.is_(False),
            )
        )).scalars().first()
        if not seg:
            raise HTTPException(status_code=404, detail="Segment not found")
        member_count_live = (await self.db.execute(
            select(func.count(CrmSegmentMembership.id)).where(
                CrmSegmentMembership.segment_id == segment_id,
                CrmSegmentMembership.is_deleted.is_(False),
            )
        )).scalar() or 0
        return {
            "id": seg.id, "code": seg.code, "name": seg.name,
            "description": seg.description, "segment_type": seg.segment_type,
            "member_count": member_count_live, "rule_definition": seg.rule_definition,
            "is_active": seg.is_active,
        }

    async def add_segment_member(self, segment_id: str, payload: dict) -> Dict[str, Any]:
        """Assign a customer to a CRM segment idempotently."""
        seg = (await self.db.execute(
            select(CrmSegment).where(
                CrmSegment.id == segment_id,
                CrmSegment.company_id == self.tenant_ctx.company_id,
                CrmSegment.is_deleted.is_(False),
            )
        )).scalars().first()
        if not seg:
            raise HTTPException(status_code=404, detail="Segment not found")
        customer_id = payload.get("customer_id", "").strip()
        if not customer_id:
            raise HTTPException(status_code=422, detail="customer_id is required")

        existing = (await self.db.execute(
            select(CrmSegmentMembership).where(
                CrmSegmentMembership.segment_id == segment_id,
                CrmSegmentMembership.customer_id == customer_id,
                CrmSegmentMembership.is_deleted.is_(False),
            )
        )).scalars().first()
        if existing:
            return {"status": "already_member", "segment_id": segment_id, "customer_id": customer_id}

        m = CrmSegmentMembership(
            id=f"smb-{uuid.uuid4().hex[:12]}",
            company_id=self.tenant_ctx.company_id,
            segment_id=segment_id,
            customer_id=customer_id,
            assignment_source=payload.get("assignment_source", "MANUAL"),
        )
        self.db.add(m)
        seg.member_count = (seg.member_count or 0) + 1
        await self.db.commit()
        return {"status": "added", "segment_id": segment_id, "customer_id": customer_id}

    async def get_customer_segments(self, customer_id: str) -> Dict[str, Any]:
        """Return DB-backed and tag-derived segments for a customer."""
        customer = (await self.db.execute(
            select(Customer).where(
                Customer.id == customer_id,
                Customer.company_id == self.tenant_ctx.company_id,
                Customer.is_deleted.is_(False),
            )
        )).scalars().first()
        if not customer:
            raise HTTPException(status_code=404, detail="Customer not found")

        db_memberships = (await self.db.execute(
            select(CrmSegmentMembership, CrmSegment)
            .join(CrmSegment, CrmSegment.id == CrmSegmentMembership.segment_id)
            .where(
                CrmSegmentMembership.customer_id == customer_id,
                CrmSegmentMembership.is_deleted.is_(False),
                CrmSegment.is_deleted.is_(False),
            )
        )).all()

        db_segs = [
            {
                "id": seg.id, "code": seg.code, "name": seg.name,
                "segment_type": seg.segment_type, "assignment_source": mbr.assignment_source,
                "source": "DB",
            }
            for mbr, seg in db_memberships
        ]
        tag_segs = [
            {
                "id": None, "code": t, "name": t, "segment_type": "TAG_BASED",
                "assignment_source": "TAG_SYNC", "source": "TAG_DERIVED",
            }
            for t in (customer.tags or []) if t
        ]
        all_segments = db_segs + tag_segs
        return {
            "customer_id": customer_id,
            "customer_code": customer.code,
            "customer_name": customer.name,
            "segments": all_segments,
            "segment_count": len(all_segments),
        }

    async def export_customers(
        self,
        *,
        fmt: str = "csv",
        status: Optional[str] = None,
        q: Optional[str] = None,
        limit: int = 1000,
    ):
        """Export tenant customer master data in CSV or JSON format."""
        stmt = (
            select(Customer)
            .options(selectinload(Customer.group), selectinload(Customer.policy))
            .where(
                Customer.company_id == self.tenant_ctx.company_id,
                Customer.is_deleted.is_(False),
            )
        )
        if status:
            stmt = stmt.where(Customer.status == status)
        if q:
            clean_q = q.strip()
            stmt = stmt.where(
                (Customer.name.ilike(f"%{clean_q}%"))
                | (Customer.code.ilike(f"%{clean_q}%"))
                | (Customer.mobile.ilike(f"%{clean_q}%"))
                | (Customer.email.ilike(f"%{clean_q}%"))
            )
        stmt = stmt.order_by(Customer.created_at.asc()).limit(limit)
        customers = (await self.db.execute(stmt)).scalars().all()

        fields = [
            "code", "name", "mobile", "email", "gst_number",
            "customer_type", "environment", "status", "outstanding",
            "group_name", "credit_limit", "credit_days",
            "payment_category", "payment_term", "tags",
        ]
        if fmt.lower() == "json":
            return JSONResponse(
                content={"total": len(customers), "data": [_customer_export_row(c) for c in customers]},
                headers={"Content-Disposition": "attachment; filename=customers_export.json"},
            )

        output = io.StringIO()
        writer = csv.DictWriter(output, fieldnames=fields)
        writer.writeheader()
        for c in customers:
            writer.writerow(_customer_export_row(c))
        output.seek(0)
        return StreamingResponse(
            iter([output.getvalue()]),
            media_type="text/csv",
            headers={"Content-Disposition": "attachment; filename=customers_export.csv"},
        )

    async def export_customers_batch(
        self,
        *,
        status: Optional[str] = None,
        batch_size: int = 500,
    ) -> StreamingResponse:
        """Stream all tenant customers as paginated CSV batches."""
        fields = [
            "code", "name", "mobile", "email", "gst_number",
            "customer_type", "environment", "status", "outstanding",
            "group_code", "group_name", "credit_limit", "credit_days",
            "payment_category", "payment_term", "tags",
        ]

        async def _generate():
            buf = io.StringIO()
            writer = csv.DictWriter(buf, fieldnames=fields)
            writer.writeheader()
            yield buf.getvalue()
            buf.seek(0)
            buf.truncate(0)

            offset = 0
            while True:
                stmt = (
                    select(Customer)
                    .options(selectinload(Customer.group), selectinload(Customer.policy))
                    .where(
                        Customer.company_id == self.tenant_ctx.company_id,
                        Customer.is_deleted.is_(False),
                    )
                )
                if status:
                    stmt = stmt.where(Customer.status == status)
                stmt = stmt.order_by(Customer.created_at.asc()).offset(offset).limit(batch_size)
                batch = (await self.db.execute(stmt)).scalars().all()
                if not batch:
                    break
                for c in batch:
                    writer.writerow(_customer_export_row(c, include_group_code=True))
                yield buf.getvalue()
                buf.seek(0)
                buf.truncate(0)
                offset += batch_size
                if len(batch) < batch_size:
                    break

        return StreamingResponse(
            _generate(),
            media_type="text/csv",
            headers={"Content-Disposition": "attachment; filename=customers_full_export.csv"},
        )
