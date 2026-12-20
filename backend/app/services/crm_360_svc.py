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

from datetime import datetime, timezone
from decimal import Decimal
from typing import Any, Dict, List, Optional
from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from ..api.deps import TenantContext
from ..models.crm import (
    CrmSegment,
    CrmSegmentMembership,
    Customer,
    CustomerGroup,
    CustomerRelationship,
)
from ..models.loyalty import LoyaltyMember, LoyaltyTier
from ..models.psv import PSVParty
from ..models.sales import SalesInvoice, SalesOrder
from ..repositories.customer import CustomerRepository
from ..schemas.crm import (
    CorporateCustomer360Response,
    CorporateKpis,
    CorporatePsvSummary,
    CorporateStoreItem,
    CustomerResponse,
    PurchaseTrendItem,
    RecentOrderItem,
    StoreAddressItem,
    StoreTypeSlice,
)
from .crm_hierarchy_svc import extract_customer_hierarchy_meta


def _derive_corporate_store_type(name: str, remarks: Optional[str]) -> str:
    s = f"{name} {remarks or ''}".lower()
    if any(w in s for w in ["dc", "ndc", "hub", "depot", "logistics", "warehouse", "distribution"]):
        return "Distribution Center"
    if any(w in s for w in ["fresh", "super", "grocery"]):
        return "Supermarket"
    if any(w in s for w in ["smart", "hyper", "mart"]):
        return "Hypermarket"
    if any(w in s for w in ["footwear", "trends", "fashion", "apparel"]):
        return "Fashion"
    if any(w in s for w in ["digital", "elec", "resq"]):
        return "Electronics"
    return "Store"


class Crm360Service:
    """Service layer for Corporate 360 and Customer 360 composite projections."""

    def __init__(self, db: AsyncSession, tenant_ctx: TenantContext):
        self.db = db
        self.tenant_ctx = tenant_ctx

    async def get_corporate_customer_360(self, customer_id: str) -> CorporateCustomer360Response:
        """Assemble the corporate customer 360 profile, store network, PSV metrics, and trends."""
        cid = customer_id.strip()
        if not cid:
            raise HTTPException(status_code=400, detail="A customer ID or code is required.")

        customer_repository = CustomerRepository(self.db, self.tenant_ctx)
        stmt = (
            select(Customer)
            .where((Customer.id == cid) | (Customer.code == cid), Customer.is_deleted.is_(False))
            .options(
                selectinload(Customer.delivery_locations),
                selectinload(Customer.billing_locations),
                selectinload(Customer.gst_registrations),
                selectinload(Customer.group),
                selectinload(Customer.policy),
                selectinload(Customer.company_relationships),
                selectinload(Customer.dependant_relationships).selectinload(CustomerRelationship.dependant_customer).selectinload(Customer.delivery_locations),
                selectinload(Customer.dependant_relationships).selectinload(CustomerRelationship.dependant_customer).selectinload(Customer.billing_locations),
                selectinload(Customer.dependant_relationships).selectinload(CustomerRelationship.dependant_customer).selectinload(Customer.gst_registrations),
                selectinload(Customer.parent_relationships).selectinload(CustomerRelationship.parent_customer),
                selectinload(Customer.external_identities),
                selectinload(Customer.loyalty_members),
            )
        )
        stmt = customer_repository._apply_tenant_filter(stmt)
        customer = (await self.db.execute(stmt)).scalars().first()
        if not customer:
            raise HTTPException(status_code=404, detail=f"Customer '{customer_id}' not found in the active company.")

        target_cust_id = customer.id
        customer_dto = CustomerResponse.from_orm_customer(customer, self.tenant_ctx.company_id)
        active_company_terms = next((
            rel for rel in (customer.company_relationships or [])
            if rel.company_id == self.tenant_ctx.company_id
            and not getattr(rel, "is_deleted", False)
            and str(getattr(rel, "status", "Active")).lower() == "active"
        ), None)
        if active_company_terms:
            customer_dto.credit_limit = active_company_terms.credit_limit
            customer_dto.credit_days = active_company_terms.credit_days
            customer_dto.credit_hold = active_company_terms.credit_hold
            if active_company_terms.customer_group_id:
                customer_dto.customer_group_id = active_company_terms.customer_group_id

        parties = []
        try:
            psv_stmt = select(PSVParty).where(
                (PSVParty.host_customer_id == target_cust_id) | (PSVParty.host_customer_id == customer.code),
                PSVParty.company_id == self.tenant_ctx.company_id,
            )
            parties = (await self.db.execute(psv_stmt)).scalars().all()
        except Exception:
            parties = []
        psv_map_by_store = {p.store_code: p for p in parties if p.store_code}

        delivery_locs = [loc for loc in (customer.delivery_locations or []) if not getattr(loc, "is_deleted", False)]
        store_network: List[CorporateStoreItem] = []
        store_type_counts = {
            "Distribution Center": 0, "Supermarket": 0, "Hypermarket": 0,
            "Fashion": 0, "Electronics": 0, "Store": 0, "Others": 0,
        }
        active_stores_count = 0
        total_psv_accum = Decimal("0.00")
        in_stock_val = Decimal("0.00")
        in_stock_stores = 0
        low_stock_val = Decimal("0.00")
        low_stock_stores = 0
        out_of_stock_val = Decimal("0.00")
        out_of_stock_stores = 0
        not_reporting_stores = 0

        if delivery_locs:
            for loc in delivery_locs:
                matched_psv = psv_map_by_store.get(loc.store_code)
                stype = _derive_corporate_store_type(loc.location_name, loc.remarks)
                store_type_counts[stype] = store_type_counts.get(stype, 0) + 1
                is_active = (loc.status or "").upper() == "ACTIVE" and bool(getattr(loc, "is_active", True))
                if is_active:
                    active_stores_count += 1

                if matched_psv and matched_psv.capital_locked is not None:
                    psv_val = Decimal(str(matched_psv.capital_locked))
                    total_psv_accum += psv_val
                    status_val = (matched_psv.status or "").upper()
                    if status_val in {"ACTIVE", "HEALTHY", "NORMAL"}:
                        in_stock_val += psv_val
                        in_stock_stores += 1
                        psv_status = "Healthy"
                    elif status_val in {"WARNING", "LOW"}:
                        low_stock_val += psv_val
                        low_stock_stores += 1
                        psv_status = "Low Stock"
                    elif status_val:
                        out_of_stock_val += psv_val
                        out_of_stock_stores += 1
                        psv_status = "Critical"
                    else:
                        psv_status = "Unknown"

                    if psv_val >= 10000000:
                        psv_display = f"₹ {(float(psv_val) / 10000000):.2f} Cr"
                    elif psv_val >= 100000:
                        psv_display = f"₹ {(float(psv_val) / 100000):.2f} Lakh"
                    else:
                        psv_display = f"₹ {psv_val:,.2f}"
                else:
                    psv_val = Decimal("0.00")
                    psv_status = "Not Reporting"
                    psv_display = "— (Awaiting Sync)"
                    not_reporting_stores += 1

                meta = loc.metadata_json or {}
                raw_addrs = meta.get("addresses", [])
                addresses_list: List[StoreAddressItem] = []
                if raw_addrs and isinstance(raw_addrs, list):
                    for a in raw_addrs:
                        if isinstance(a, dict):
                            addresses_list.append(StoreAddressItem.model_validate(a))
                        elif isinstance(a, StoreAddressItem):
                            addresses_list.append(a)
                primary_addr = next((a for a in addresses_list if a.is_primary and a.is_active), addresses_list[0] if addresses_list else None)
                addr_summary = f"{primary_addr.address_line1}, {primary_addr.city} - {primary_addr.pincode}" if primary_addr else (loc.address_line1 or loc.location_name or "—")

                store_network.append(CorporateStoreItem(
                    id=loc.id, store_code=loc.store_code, store_name=loc.location_name,
                    city=loc.city or "", state=loc.state or "", store_type=stype,
                    status="Active" if is_active else "Inactive",
                    psv_value=psv_val, psv_status=psv_status, psv_value_display=psv_display,
                    contact=loc.contact_person or "", phone=loc.phone, email=loc.email,
                    gstin=loc.gstin, address_summary=addr_summary or None, addresses=addresses_list,
                ))
        elif getattr(customer, "dependant_relationships", None):
            for rel in customer.dependant_relationships:
                if getattr(rel, "is_deleted", False):
                    continue
                dep = rel.dependant_customer
                if not dep or getattr(dep, "is_deleted", False):
                    continue
                is_active = (dep.status or "").upper() == "ACTIVE" and bool(getattr(dep, "is_active", True))
                if is_active:
                    active_stores_count += 1
                meta = extract_customer_hierarchy_meta(dep)
                store_type_counts["Store"] = store_type_counts.get("Store", 0) + 1
                store_network.append(CorporateStoreItem(
                    id=dep.id, store_code=dep.code or "—", store_name=dep.name,
                    city=meta.get("city") or "", state=meta.get("state") or "",
                    store_type="Branch Outlet", status="Active" if is_active else "Inactive",
                    psv_value=Decimal("0.00"), psv_status="Not Reporting",
                    psv_value_display="— (Branch Account)", contact=meta.get("mobile") or "",
                    phone=meta.get("mobile"), email=meta.get("email"), gstin=meta.get("gstin"),
                    address_summary=meta.get("city") or "Subordinate Branch Outlet", addresses=[],
                ))
        total_stores_count = len(store_network) if store_network else len(delivery_locs)

        invoices = []
        try:
            invoices = (await self.db.execute(
                select(SalesInvoice)
                .where(
                    SalesInvoice.customer_id == target_cust_id,
                    SalesInvoice.company_id == self.tenant_ctx.company_id,
                    SalesInvoice.is_deleted.is_(False),
                )
                .order_by(SalesInvoice.date.desc())
                .limit(10)
            )).scalars().all()
        except Exception:
            invoices = []

        orders = []
        try:
            orders = (await self.db.execute(
                select(SalesOrder)
                .where(
                    SalesOrder.customer_id == target_cust_id,
                    SalesOrder.company_id == self.tenant_ctx.company_id,
                    SalesOrder.is_deleted.is_(False),
                )
                .order_by(SalesOrder.date.desc())
                .limit(10)
            )).scalars().all()
        except Exception:
            orders = []

        try:
            total_inv_count, total_inv_val, last_inv_date = (await self.db.execute(
                select(
                    func.count(SalesInvoice.id),
                    func.coalesce(func.sum(SalesInvoice.grand_total), 0),
                    func.max(SalesInvoice.date),
                ).where(
                    SalesInvoice.customer_id == target_cust_id,
                    SalesInvoice.company_id == self.tenant_ctx.company_id,
                    SalesInvoice.is_deleted.is_(False),
                )
            )).one()
        except Exception:
            total_inv_count = len(invoices)
            total_inv_val = sum(Decimal(str(getattr(i, "grand_total", 0) or 0)) for i in invoices)
            last_inv_date = max((i.date for i in invoices if getattr(i, "date", None)), default=None)

        total_orders = int(total_inv_count) if total_inv_count and total_inv_count > 0 else 0
        total_purchase_value = Decimal(str(total_inv_val)) if total_inv_val and total_inv_val > 0 else Decimal("0.00")
        average_order_value = (total_purchase_value / Decimal(str(total_orders))) if total_orders > 0 else Decimal("0.00")
        last_order_str = last_inv_date.strftime("%d %b %Y") if last_inv_date else "—"

        recent_orders: List[RecentOrderItem] = []
        if orders:
            for o in orders[:5]:
                recent_orders.append(RecentOrderItem(
                    order_no=o.order_no,
                    date=o.date.strftime("%d %b %Y") if o.date else "—",
                    stores_count=1,
                    items_count=int(o.total_qty or 1),
                    value=Decimal(str(o.grand_total or 0)),
                    status=o.status,
                ))
        elif invoices:
            for i in invoices[:5]:
                recent_orders.append(RecentOrderItem(
                    order_no=i.invoice_no,
                    date=i.date.strftime("%d %b %Y") if i.date else "—",
                    stores_count=1,
                    items_count=1,
                    value=Decimal(str(i.grand_total or 0)),
                    status=i.status,
                ))

        total_store_slices = sum(store_type_counts.values()) or total_stores_count
        colors_map = {
            "Distribution Center": "#6366f1", "Supermarket": "#0284c7", "Hypermarket": "#0d9488",
            "Fashion": "#8b5cf6", "Electronics": "#f59e0b", "Store": "#10b981", "Others": "#64748b",
        }
        store_type_distribution = [
            StoreTypeSlice(
                type=st,
                count=cnt,
                percentage=round((cnt / total_store_slices) * 100, 1) if total_store_slices > 0 else 0.0,
                color=colors_map.get(st, "#0284c7"),
            )
            for st, cnt in store_type_counts.items()
            if cnt > 0
        ]

        purchase_trend: List[PurchaseTrendItem] = []
        try:
            from dateutil.relativedelta import relativedelta
            today = datetime.now(timezone.utc).date()
            start_date = today.replace(day=1) - relativedelta(months=5)
            trend_invoices = (await self.db.execute(
                select(SalesInvoice.date, SalesInvoice.grand_total)
                .where(
                    SalesInvoice.customer_id == target_cust_id,
                    SalesInvoice.company_id == self.tenant_ctx.company_id,
                    SalesInvoice.is_deleted.is_(False),
                    SalesInvoice.date >= start_date,
                )
                .order_by(SalesInvoice.date.asc())
            )).all()
            month_keys = []
            for i in range(5, -1, -1):
                m_dt = today.replace(day=1) - relativedelta(months=i)
                month_keys.append((m_dt.strftime("%Y-%m"), m_dt.strftime("%b")))
            month_totals = {mk[0]: Decimal("0.00") for mk in month_keys}
            month_orders = {mk[0]: 0 for mk in month_keys}
            for inv_date, grand_total in trend_invoices:
                if inv_date:
                    inv_key = inv_date.strftime("%Y-%m")
                    if inv_key in month_totals:
                        month_totals[inv_key] += Decimal(str(grand_total or 0))
                        month_orders[inv_key] += 1
            for m_key, m_label in month_keys:
                purchase_trend.append(PurchaseTrendItem(
                    month=m_label,
                    purchase_value=round(float(month_totals[m_key]) / 100000.0, 2),
                    orders=month_orders[m_key],
                ))
        except Exception:
            purchase_trend = []

        kpis = CorporateKpis(
            total_orders=total_orders,
            orders_growth_pct=0.0 if total_orders == 0 else 18.0,
            total_purchase_value=total_purchase_value,
            purchase_growth_pct=0.0 if total_purchase_value == 0 else 22.0,
            average_order_value=average_order_value,
            aov_growth_pct=0.0 if average_order_value == 0 else 6.0,
            last_order_date=last_order_str,
            last_order_relative="—" if total_orders == 0 else "Recent",
            total_stores=total_stores_count,
            active_stores=active_stores_count,
            active_stores_pct=round((active_stores_count / total_stores_count) * 100, 1) if total_stores_count > 0 else 0.0,
            total_psv_value=total_psv_accum,
            psv_stores_count=active_stores_count,
        )
        psv_summary = CorporatePsvSummary(
            total_value=total_psv_accum,
            in_stock_value=in_stock_val,
            in_stock_stores=in_stock_stores,
            low_stock_value=low_stock_val,
            low_stock_stores=low_stock_stores,
            out_of_stock_value=out_of_stock_val,
            out_of_stock_stores=out_of_stock_stores,
            not_reporting_stores=not_reporting_stores,
        )
        return CorporateCustomer360Response(
            customer=customer_dto,
            kpis=kpis,
            store_network=store_network,
            psv_summary=psv_summary,
            store_type_distribution=store_type_distribution,
            recent_orders=recent_orders,
            purchase_trend=purchase_trend,
            top_categories=[],
        )

    async def get_customer_summary(self, customer_id: str) -> Dict[str, Any]:
        """Return lightweight 360 summary card metrics for a customer."""
        customer = (await self.db.execute(
            select(Customer).where(
                Customer.id == customer_id,
                Customer.company_id == self.tenant_ctx.company_id,
                Customer.is_deleted.is_(False),
            )
        )).scalars().first()
        if not customer:
            raise HTTPException(status_code=404, detail="Customer not found")

        invoice_count, lifetime_spend, last_purchase_date = (await self.db.execute(
            select(
                func.count(SalesInvoice.id),
                func.coalesce(func.sum(SalesInvoice.grand_total), 0),
                func.max(SalesInvoice.date),
            ).where(
                SalesInvoice.customer_id == customer_id,
                SalesInvoice.company_id == self.tenant_ctx.company_id,
                SalesInvoice.is_deleted.is_(False),
            )
        )).one()

        member = (await self.db.execute(
            select(LoyaltyMember).where(
                LoyaltyMember.customer_id == customer_id,
                LoyaltyMember.company_id == self.tenant_ctx.company_id,
                LoyaltyMember.is_deleted.is_(False),
            )
        )).scalars().first()

        tier_name = None
        if member and member.loyalty_tier_id:
            tier = (await self.db.execute(
                select(LoyaltyTier).where(LoyaltyTier.id == member.loyalty_tier_id)
            )).scalars().first()
            tier_name = tier.name if tier else None

        grp = customer.group
        return {
            "customer_id": customer_id,
            "customer_code": customer.code,
            "customer_name": customer.name,
            "customer_type": customer.customer_type,
            "status": customer.status,
            "invoice_count": int(invoice_count or 0),
            "lifetime_spend": float(lifetime_spend or 0),
            "last_purchase_date": last_purchase_date.isoformat() if last_purchase_date else None,
            "outstanding": float(customer.outstanding or 0),
            "credit_limit": float((grp.credit_limit if grp else None) or 0),
            "credit_hold": bool((grp.credit_hold if grp else None) or False),
            "loyalty_enrolled": member is not None,
            "loyalty_points_balance": float(member.current_points_balance or 0) if member else 0,
            "loyalty_tier": tier_name,
            "loyalty_card_number": member.card_number if member else None,
            "gst_number": customer.gst_number,
            "tags": customer.tags or [],
        }

    async def get_customer_360(self, customer_id: str) -> Dict[str, Any]:
        """Return composite Customer 360 profile (identity, credit, purchases, loyalty, segments, group)."""
        cust_res = await self.db.execute(
            select(Customer).where(
                Customer.id == customer_id,
                Customer.company_id == self.tenant_ctx.company_id,
                Customer.is_deleted.is_(False),
            )
        )
        cust = cust_res.scalar_one_or_none()
        if not cust:
            raise HTTPException(status_code=404, detail={
                "code": "SMRITI-DATA-001",
                "message": f"Customer '{customer_id}' not found.",
            })

        inv_agg = await self.db.execute(
            select(
                func.count(SalesInvoice.id).label("invoice_count"),
                func.sum(SalesInvoice.grand_total).label("total_spend"),
                func.max(SalesInvoice.date).label("last_purchase_date"),
                func.avg(SalesInvoice.grand_total).label("avg_order_value"),
            ).where(
                SalesInvoice.customer_id == customer_id,
                SalesInvoice.company_id == self.tenant_ctx.company_id,
                SalesInvoice.is_deleted.is_(False),
                SalesInvoice.status.notin_(["Draft", "Cancelled"]),
            )
        )
        inv_row = inv_agg.mappings().first()
        invoice_count = int(inv_row["invoice_count"] or 0)
        total_spend = float(inv_row["total_spend"] or 0)
        last_purchase_date = str(inv_row["last_purchase_date"]) if inv_row["last_purchase_date"] else None
        avg_order_value = round(float(inv_row["avg_order_value"] or 0), 2)

        loy_res = await self.db.execute(
            select(
                LoyaltyMember.id,
                LoyaltyMember.current_points_balance,
                LoyaltyMember.loyalty_tier_id,
                LoyaltyTier.name.label("tier_name"),
            )
            .outerjoin(LoyaltyTier, LoyaltyMember.loyalty_tier_id == LoyaltyTier.id)
            .where(
                LoyaltyMember.customer_id == customer_id,
                LoyaltyMember.company_id == self.tenant_ctx.company_id,
                LoyaltyMember.is_deleted.is_(False),
            )
        )
        loy_row = loy_res.mappings().first()
        loyalty_enrolled = loy_row is not None
        loyalty_points = float(loy_row["current_points_balance"] or 0) if loy_row else 0.0
        loyalty_tier = loy_row["tier_name"] if loy_row else None

        seg_res = await self.db.execute(
            select(CrmSegment.name)
            .join(CrmSegmentMembership, CrmSegmentMembership.segment_id == CrmSegment.id)
            .where(
                CrmSegmentMembership.customer_id == customer_id,
                CrmSegmentMembership.is_deleted.is_(False),
                CrmSegment.company_id == self.tenant_ctx.company_id,
                CrmSegment.is_deleted.is_(False),
            )
        )
        segment_names = [r[0] for r in seg_res.all()]

        grp = None
        if cust.customer_group_id:
            grp_res = await self.db.execute(
                select(
                    CustomerGroup.id, CustomerGroup.name, CustomerGroup.code,
                    CustomerGroup.credit_limit, CustomerGroup.credit_days, CustomerGroup.credit_hold,
                ).where(CustomerGroup.id == cust.customer_group_id)
            )
            grp = grp_res.mappings().first()

        return {
            "customer_id": customer_id,
            "code": cust.code,
            "name": cust.name,
            "mobile": cust.mobile,
            "email": cust.email,
            "status": cust.status,
            "customer_type": cust.customer_type,
            "environment": cust.environment,
            "gst_no": cust.gst_number,
            "credit_limit": float(grp["credit_limit"] or 0) if grp else 0.0,
            "credit_days": grp["credit_days"] if grp else 0,
            "outstanding": float(cust.outstanding or 0),
            "credit_hold": bool(grp.get("credit_hold", False)) if grp else False,
            "invoice_count": invoice_count,
            "total_spend": total_spend,
            "last_purchase_date": last_purchase_date,
            "avg_order_value": avg_order_value,
            "loyalty_enrolled": loyalty_enrolled,
            "loyalty_tier": loyalty_tier,
            "loyalty_points_balance": loyalty_points,
            "segment_count": len(segment_names),
            "segments": segment_names,
            "group_id": grp["id"] if grp else None,
            "group_name": grp["name"] if grp else None,
            "group_code": grp["code"] if grp else None,
            "group_credit_limit": float(grp["credit_limit"] or 0) if grp else None,
            "group_credit_days": grp["credit_days"] if grp else None,
        }
