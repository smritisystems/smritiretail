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
from ..models.crm import CrmSegment, CrmSegmentMembership, Customer, CustomerGroup
from ..models.loyalty import LoyaltyMember, LoyaltyPointsLedger, LoyaltyTier
from ..schemas.crm import CustomerGroupUpdate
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

    async def list_customer_price_groups(self, skip: int = 0, limit: int = 100) -> List[Dict[str, Any]]:
        """List active customer price groups for dropdowns and billing rules."""
        stmt = (
            select(CustomerGroup)
            .where(
                CustomerGroup.company_id == self.tenant_ctx.company_id,
                CustomerGroup.is_deleted.is_(False),
                CustomerGroup.is_active.is_(True),
            )
            .order_by(CustomerGroup.name)
            .offset(skip)
            .limit(limit)
        )
        groups = (await self.db.execute(stmt)).scalars().all()
        return [
            {
                "id": g.id,
                "name": g.name,
                "credit_limit": float(g.credit_limit or 0),
                "unlimited_credit": bool(g.unlimited_credit),
                "credit_days": int(g.credit_days or 0),
                "tax_inclusive": bool(g.tax_inclusive),
                "default_pricing_basis": getattr(g, "default_pricing_basis", "MRP") or "MRP",
                "can_purchase_on_credit": bool(g.can_purchase_on_credit),
                "can_receive_discount": bool(g.can_receive_discount),
                "max_discount_percent": float(g.max_discount_percent or 0),
                "rounding_rule": g.rounding_rule or "Nearest1",
                "allowed_payment_methods": g.allowed_payment_methods or [],
            }
            for g in groups
        ]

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
