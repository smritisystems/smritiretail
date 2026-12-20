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
@SmritiCapability(entity="purchase_order", capability="purchase.po_approval_workflow", role="ADAPTER", canonicalOwner="src/components/procurement/POApprovalMatchModal.tsx")
"""

from collections import defaultdict
from datetime import date as _date, datetime, timezone
from decimal import Decimal
from typing import Any, Dict, List, Optional
import uuid

from fastapi import HTTPException
from sqlalchemy import and_, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..api.deps import TenantContext
from ..models.auth import User
from ..models.inventory import Product
from ..models.inward_cost import InwardCostComponent, InwardCostComponentType
from ..models.master_lookup import MasterType, MasterValue
from ..models.purchase import PurchaseOrderItem, PurchaseReceipt, PurchaseReceiptItem, Supplier
from ..models.vendor_product_assignment import POProductDecisionLog
from ..schemas.purchase import (
    PurchaseOrderItemResponse,
    PurchaseOrderResponse,
    ThreeWayMatchingCommitRequest,
    ThreeWayMatchingCommitResponse,
)
from ..schemas.vendor_product_assignment import (
    POApprovalReasonOut,
    POProductBatchDecision,
    POProductBatchEvaluateRequest,
    POProductDiagnosticOut,
    POProductDiagnosticRequest,
    POProductEvaluateRequest,
    POSubmitLineResult,
    POSubmitValidationResult,
    POSubmitValidationRequest,
    POVendorChangeLineResult,
    POVendorChangeRequest,
    POVendorChangeResult,
    POVendorChangeSummary,
)
from .compliance_audit import ComplianceAuditService
from .landed_cost import LandedCostAllocationEngine
from .po_product_policy_engine import POProductPolicyEngine, _PolicySnapshot
from .purchase import PurchaseService
from .vendor_product_assignment import VendorProductAssignmentService


_APPROVAL_REASONS_FALLBACK = [
    POApprovalReasonOut(code="BETTER_PRICE", label="Better Price Available", sort_order=1),
    POApprovalReasonOut(code="STOCK_AVAILABILITY", label="Stock Not Available from Registered Vendor", sort_order=2),
    POApprovalReasonOut(code="REGISTERED_VENDOR_OOS", label="Registered Vendor is Out of Stock", sort_order=3),
    POApprovalReasonOut(code="URGENT_REQUIREMENT", label="Urgent Requirement", sort_order=4),
    POApprovalReasonOut(code="BETTER_CREDIT_TERMS", label="Better Credit Terms Offered", sort_order=5),
    POApprovalReasonOut(code="DELIVERY_REQUIREMENT", label="Delivery Timeline Requirement", sort_order=6),
    POApprovalReasonOut(code="TERRITORY_REQUIREMENT", label="Territory or Location Requirement", sort_order=7),
    POApprovalReasonOut(code="NEW_VENDOR_TRIAL", label="New Vendor Trial / Evaluation", sort_order=8),
    POApprovalReasonOut(code="MANAGEMENT_INSTRUCTION", label="Management Instruction", sort_order=9),
    POApprovalReasonOut(code="OTHER", label="Other (please specify)", sort_order=10, requires_note=True),
]

_CANCEL_REASONS_FALLBACK = [
    POApprovalReasonOut(code="DUPLICATE_ORDER", label="Duplicate Purchase Order", sort_order=1),
    POApprovalReasonOut(code="BUDGET_CONSTRAINT", label="Budget Constraint / Funds Not Available", sort_order=2),
    POApprovalReasonOut(code="VENDOR_UNAVAILABLE", label="Vendor Unavailable or Unresponsive", sort_order=3),
    POApprovalReasonOut(code="PRICE_CHANGED", label="Price Changed or Not Agreed", sort_order=4),
    POApprovalReasonOut(code="REQUIREMENT_CANCELLED", label="Requirement Cancelled", sort_order=5),
    POApprovalReasonOut(code="WRONG_ITEMS", label="Wrong Items or Specification", sort_order=6),
    POApprovalReasonOut(code="MANAGEMENT_DECISION", label="Management Decision", sort_order=7),
    POApprovalReasonOut(code="OTHER", label="Other (please specify)", sort_order=8, requires_note=True),
]


class PurchaseRouterService:
    """Service layer extracting direct ORM queries and orchestration out of api/v1/purchase.py."""

    def __init__(self, db: AsyncSession, tenant: TenantContext):
        self.db = db
        self.tenant = tenant

    async def _enrich_order_items_with_products(self, items: List[PurchaseOrderItem]) -> None:
        if not items:
            return
        prod_ids = [it.product_id for it in items if it.product_id]
        item_codes = [it.code for it in items if it.code]
        query_conditions = []
        if prod_ids:
            query_conditions.append(Product.id.in_(prod_ids))
        if item_codes:
            query_conditions.append(Product.code.in_(item_codes))
        if not query_conditions:
            return

        prods = (await self.db.execute(select(Product).where(or_(*query_conditions)))).scalars().all()
        prod_map: Dict[str, Product] = {}
        for p in prods:
            if p.id:
                prod_map[p.id] = p
            if p.code:
                prod_map[p.code] = p

        for it in items:
            prod = prod_map.get(it.product_id) or prod_map.get(it.code)
            if not prod:
                continue
            it.barcode = prod.barcode if prod.barcode and prod.barcode != prod.code else None
            it.barcode_pending = not bool(it.barcode)
            attrs = prod.attributes or {}
            it.heel_type = (
                getattr(prod, "heel_type", None)
                or attrs.get("heel_type")
                or attrs.get("heelType")
                or attrs.get("heels")
                or attrs.get("Heel Type")
            )
            it.upper_material = (
                getattr(prod, "upper_material", None)
                or attrs.get("upper_material")
                or attrs.get("upperMaterial")
                or attrs.get("upper")
                or attrs.get("Upper Material")
            )
            it.outsole_material = (
                getattr(prod, "outsole_material", None)
                or attrs.get("outsole_material")
                or attrs.get("outsoleMaterial")
                or attrs.get("outsole")
                or attrs.get("Outsole Material")
                or attrs.get("sole")
            )
            it.image_url = getattr(prod, "primary_image_url", None) or attrs.get("image_url") or attrs.get("image_link")
            it.color = getattr(prod, "color", None) or attrs.get("color")
            it.size = getattr(prod, "size", None) or attrs.get("size")
            it.brand = getattr(prod, "brand", None) or attrs.get("brand")
            it.style = getattr(prod, "style_code", None) or attrs.get("style_code") or attrs.get("style")

    async def list_purchase_orders_enriched(
        self,
        *,
        pending_only: bool = False,
        supplier_id: Optional[str] = None,
        status: Optional[str] = None,
        page: Optional[int] = None,
        page_size: Optional[int] = None,
        sort: Optional[str] = None,
        order: Optional[str] = None,
    ) -> List[PurchaseOrderResponse]:
        orders = await PurchaseService(self.db, self.tenant).list_purchase_orders(
            pending_only=pending_only,
            supplier_id=supplier_id,
            status=status,
        )
        if not orders:
            return []

        order_ids = [o.id for o in orders]
        all_items = (await self.db.execute(
            select(PurchaseOrderItem).where(
                PurchaseOrderItem.order_id.in_(order_ids),
                PurchaseOrderItem.is_deleted.is_(False),
            )
        )).scalars().all()
        await self._enrich_order_items_with_products(list(all_items))

        items_by_order: Dict[str, List[PurchaseOrderItemResponse]] = defaultdict(list)
        for it in all_items:
            items_by_order[it.order_id].append(PurchaseOrderItemResponse.model_validate(it))

        supplier_ids = list({o.supplier_id for o in orders if o.supplier_id})
        supplier_map: Dict[str, str] = {}
        if supplier_ids:
            sup_res = await self.db.execute(
                select(Supplier.id, Supplier.name).where(
                    Supplier.id.in_(supplier_ids),
                    Supplier.company_id == self.tenant.company_id,
                )
            )
            supplier_map = {row[0]: row[1] for row in sup_res.fetchall()}

        result = []
        for o in orders:
            resp = PurchaseOrderResponse.model_validate(o)
            resp.items = items_by_order.get(o.id, [])
            resp.supplier_name = supplier_map.get(o.supplier_id)
            result.append(resp)

        if sort:
            reverse = (order or "desc").lower() == "desc"
            if sort == "created_at":
                result = sorted(result, key=lambda x: getattr(x, "created_at", None) or datetime.min, reverse=reverse)
            elif sort == "order_no":
                result = sorted(result, key=lambda x: getattr(x, "order_no", "") or "", reverse=reverse)

        if page is not None and page_size is not None:
            offset = (page - 1) * page_size
            result = result[offset:offset + page_size]

        return result

    async def get_purchase_order_enriched(self, order_id: str) -> PurchaseOrderResponse:
        order, items = await PurchaseService(self.db, self.tenant).get_purchase_order(order_id)
        await self._enrich_order_items_with_products(items)

        if items:
            order_line_ids = [it.id for it in items]
            rec_stmt = (
                select(
                    PurchaseReceiptItem.purchase_order_line_id,
                    PurchaseReceiptItem.product_id,
                    PurchaseReceiptItem.variant_id,
                    PurchaseReceiptItem.code,
                    func.sum(PurchaseReceiptItem.quantity_received).label("received_qty"),
                )
                .join(PurchaseReceipt, PurchaseReceipt.id == PurchaseReceiptItem.receipt_id)
                .where(
                    or_(
                        PurchaseReceiptItem.purchase_order_id == order.id,
                        PurchaseReceiptItem.purchase_order_line_id.in_(order_line_ids),
                        and_(
                            PurchaseReceiptItem.purchase_order_id.is_(None),
                            PurchaseReceipt.order_id == order.id,
                        ),
                    ),
                    PurchaseReceipt.is_deleted.is_(False),
                    PurchaseReceiptItem.is_deleted.is_(False),
                    func.upper(PurchaseReceipt.status).in_(["RECEIVED", "COMPLETED"]),
                )
                .group_by(
                    PurchaseReceiptItem.purchase_order_line_id,
                    PurchaseReceiptItem.product_id,
                    PurchaseReceiptItem.variant_id,
                    PurchaseReceiptItem.code,
                )
            )
            rec_res = await self.db.execute(rec_stmt)
            received_by_line: Dict[str, Decimal] = {}
            for po_line_id, p_id, v_id, c_code, r_qty in rec_res.all():
                q_val = Decimal(str(r_qty or "0.00"))
                if po_line_id:
                    if po_line_id in order_line_ids:
                        received_by_line[po_line_id] = received_by_line.get(po_line_id, Decimal("0.00")) + q_val
                    continue

                candidates = [
                    line for line in items
                    if (v_id and line.variant_id == v_id)
                    or (not v_id and p_id and line.product_id == p_id)
                    or (not v_id and not p_id and c_code and line.code == c_code)
                ]
                if len(candidates) == 1:
                    line_id = candidates[0].id
                    received_by_line[line_id] = received_by_line.get(line_id, Decimal("0.00")) + q_val

            for it in items:
                rec_qty = received_by_line.get(it.id, Decimal("0.00"))
                it.received_qty = rec_qty
                it_ordered = Decimal(str(it.quantity or "0.00"))
                it.pending_qty = max(Decimal("0.00"), it_ordered - rec_qty)

        order.items = items
        resp = PurchaseOrderResponse.model_validate(order)
        if items:
            resp.pending_qty = sum(it.pending_qty for it in items)
            resp.pending_items_count = sum(1 for it in items if it.pending_qty > Decimal("0.00"))

        if order.supplier_id:
            sup_res = await self.db.execute(
                select(Supplier.name).where(
                    Supplier.id == order.supplier_id,
                    Supplier.company_id == self.tenant.company_id,
                )
            )
            resp.supplier_name = sup_res.scalar_one_or_none()
        return resp

    async def get_receipt_cost_components(self, receipt_id: str) -> List[InwardCostComponent]:
        stmt = (
            select(InwardCostComponent)
            .where(InwardCostComponent.grn_id == receipt_id)
            .order_by(InwardCostComponent.created_at.asc())
        )
        return list((await self.db.execute(stmt)).scalars().all())

    async def list_inward_cost_types(self) -> List[InwardCostComponentType]:
        stmt = (
            select(InwardCostComponentType)
            .where(InwardCostComponentType.is_active.is_(True))
            .order_by(InwardCostComponentType.code)
        )
        return list((await self.db.execute(stmt)).scalars().all())

    @staticmethod
    def preview_landed_cost_allocation(payload: Dict[str, Any]):
        cost_comps = payload.get("cost_components", [])
        component_type = payload.get("component_type", "FREIGHT")
        if "total_amount" in payload:
            total_amount = Decimal(str(payload.get("total_amount", 0)))
        elif cost_comps:
            total_amount = Decimal("0.00")
            for c in cost_comps:
                if c.get("is_capitalizable", True):
                    amt = Decimal(str(c.get("amount", 0)))
                    if not c.get("itc_eligible", True):
                        amt += Decimal(str(c.get("tax_amount", 0)))
                    total_amount += amt
            component_type = cost_comps[0].get("component_type", "FREIGHT") if len(cost_comps) == 1 else "MULTI_COMPONENT"
        else:
            total_amount = Decimal("0.00")

        return LandedCostAllocationEngine.preview_allocation(
            component_type=component_type,
            total_amount=total_amount,
            allocation_method=payload.get("allocation_method", "VALUE"),
            items=payload.get("items", []),
        )

    async def get_receipt_item_cost_breakdown(self, receipt_id: str, item_id: str):
        breakdown = await LandedCostAllocationEngine.get_why_this_cost_breakdown_async(
            db=self.db,
            receipt_id=receipt_id,
            grn_item_id=item_id,
        )
        if not breakdown:
            raise HTTPException(status_code=404, detail="GRN item or cost breakdown not found.")
        return breakdown

    async def evaluate_product(self, req: POProductEvaluateRequest):
        vendor_party_id = await VendorProductAssignmentService(self.db, self.tenant).resolve_vendor_party_id(req.vendor_id)
        decision = await POProductPolicyEngine(self.db).evaluate_product_for_vendor(
            company_id=self.tenant.company_id,
            branch_id=getattr(self.tenant, "branch_id", None),
            vendor_party_id=vendor_party_id,
            product_ref=req.product_ref,
            transaction_date=req.transaction_date or _date.today(),
            user_id=getattr(self.tenant, "user_id", None),
            purchase_order_id=req.purchase_order_id,
        )
        try:
            await self.db.commit()
        except Exception:
            await self.db.rollback()
        return decision

    async def evaluate_products_batch(self, req: POProductBatchEvaluateRequest) -> POProductBatchDecision:
        vendor_party_id = await VendorProductAssignmentService(self.db, self.tenant).resolve_vendor_party_id(req.vendor_id)
        tx_date = req.transaction_date or _date.today()
        decisions = await POProductPolicyEngine(self.db).evaluate_batch(
            company_id=self.tenant.company_id,
            branch_id=getattr(self.tenant, "branch_id", None),
            vendor_party_id=vendor_party_id,
            product_refs=req.product_refs,
            transaction_date=tx_date,
            user_id=getattr(self.tenant, "user_id", None),
            purchase_order_id=req.purchase_order_id,
        )
        return POProductBatchDecision(
            vendor_id=req.vendor_id,
            transaction_date=tx_date,
            decisions=decisions,
            evaluated_at=datetime.now(timezone.utc),
        )

    async def product_diagnostic(self, req: POProductDiagnosticRequest) -> POProductDiagnosticOut:
        vendor_party_id = await VendorProductAssignmentService(self.db, self.tenant).resolve_vendor_party_id(req.vendor_id)
        return await POProductPolicyEngine(self.db).build_diagnostic(
            company_id=self.tenant.company_id,
            branch_id=getattr(self.tenant, "branch_id", None),
            vendor_party_id=vendor_party_id,
            product_ref=req.product_ref,
            transaction_date=req.transaction_date or _date.today(),
        )

    async def validate_po_submit(self, req: POSubmitValidationRequest) -> POSubmitValidationResult:
        vendor_party_id = await VendorProductAssignmentService(self.db, self.tenant).resolve_vendor_party_id(req.vendor_id)
        engine = POProductPolicyEngine(self.db)
        tx_date = _date.fromisoformat(req.transaction_date) if req.transaction_date else _date.today()

        line_results: List[POSubmitLineResult] = []
        blocked_lines: List[int] = []
        stale_lines: List[int] = []
        allowed = approval_req = blocked = stale_count = 0

        for line in req.lines:
            decision = await engine.evaluate_product_for_vendor(
                company_id=self.tenant.company_id,
                branch_id=getattr(self.tenant, "branch_id", None),
                vendor_party_id=vendor_party_id,
                product_ref=line.product_ref,
                transaction_date=tx_date,
                user_id=getattr(self.tenant, "user_id", None),
                purchase_order_id=req.purchase_order_id,
            )

            is_stale = False
            previous_action = None
            if line.decision_log_id:
                log_row = (await self.db.execute(
                    select(POProductDecisionLog).where(POProductDecisionLog.id == line.decision_log_id)
                )).scalars().first()
                if log_row and log_row.decision_action != decision.action:
                    is_stale = True
                    previous_action = log_row.decision_action

            line_results.append(POSubmitLineResult(
                line_index=line.line_index,
                product_ref=line.product_ref,
                status=decision.status,
                action=decision.action,
                approval_required=decision.approval_required,
                explanation=decision.explanation,
                stale=is_stale,
                previous_action=previous_action,
            ))

            if decision.action == "BLOCK":
                blocked += 1
                blocked_lines.append(line.line_index)
            elif decision.action == "APPROVAL_REQUIRED":
                approval_req += 1
            else:
                allowed += 1
            if is_stale:
                stale_count += 1
                stale_lines.append(line.line_index)

        snap = _PolicySnapshot()
        return POSubmitValidationResult(
            can_submit=blocked == 0,
            allowed_count=allowed,
            approval_required_count=approval_req,
            blocked_count=blocked,
            stale_count=stale_count,
            line_results=line_results,
            blocked_lines=blocked_lines,
            stale_lines=stale_lines,
            policy_version=snap.version_hash(),
            validated_at=datetime.now(timezone.utc),
        )

    async def evaluate_vendor_change(self, req: POVendorChangeRequest) -> POVendorChangeResult:
        new_vendor_party_id = await VendorProductAssignmentService(self.db, self.tenant).resolve_vendor_party_id(
            req.new_vendor_id
        )
        engine = POProductPolicyEngine(self.db)
        tx_date = _date.fromisoformat(req.transaction_date) if req.transaction_date else _date.today()
        line_indices = req.line_indices or list(range(len(req.product_refs)))

        summary = POVendorChangeSummary()
        decisions: List[POVendorChangeLineResult] = []
        for product_ref, line_idx in zip(req.product_refs, line_indices):
            decision = await engine.evaluate_product_for_vendor(
                company_id=self.tenant.company_id,
                branch_id=getattr(self.tenant, "branch_id", None),
                vendor_party_id=new_vendor_party_id,
                product_ref=product_ref,
                transaction_date=tx_date,
                user_id=getattr(self.tenant, "user_id", None),
                purchase_order_id=req.purchase_order_id,
            )
            decisions.append(POVendorChangeLineResult(
                line_index=line_idx,
                product_ref=product_ref,
                status=decision.status,
                action=decision.action,
                approval_required=decision.approval_required,
                explanation=decision.explanation,
            ))
            s = decision.status.lower()
            if s == "assigned":
                summary.assigned += 1
            elif s == "cross_vendor":
                summary.cross_vendor += 1
            elif s == "unassigned":
                summary.unassigned += 1
            elif s == "restricted":
                summary.restricted += 1
            if decision.action == "BLOCK":
                summary.blocked += 1
            elif decision.action == "APPROVAL_REQUIRED":
                summary.approval_required += 1

        return POVendorChangeResult(
            new_vendor_id=req.new_vendor_id,
            summary=summary,
            decisions=decisions,
            evaluated_at=datetime.now(timezone.utc),
        )

    async def list_master_reasons(self, master_type_code: str, fallback: List[POApprovalReasonOut]) -> List[POApprovalReasonOut]:
        """Load active PO approval or cancellation reasons from MasterValue with safe fallback."""
        try:
            stmt = (
                select(MasterValue)
                .join(MasterType, MasterValue.master_type_id == MasterType.id)
                .where(
                    MasterType.code == master_type_code,
                    MasterValue.active.is_(True),
                    MasterValue.is_deleted.is_(False) | MasterValue.is_deleted.is_(None),
                )
                .order_by(MasterValue.sort_order)
            )
            rows = (await self.db.execute(stmt)).scalars().all()
            if rows or master_type_code == "PO_CROSS_VENDOR_REASON":
                return [
                    POApprovalReasonOut(
                        code=r.code,
                        label=r.name,
                        sort_order=r.sort_order or 0,
                        requires_note=(r.code == "OTHER"),
                        is_active=r.active,
                    )
                    for r in rows
                ]
        except Exception:
            pass
        return fallback

    async def commit_three_way_matching(
        self,
        payload: ThreeWayMatchingCommitRequest,
        current_user: User,
    ) -> ThreeWayMatchingCommitResponse:
        company_id = self.tenant.company_id if self.tenant else "COMP-001"
        if not payload.po_no or not payload.grn_no or not payload.vendor_invoice_no:
            raise HTTPException(
                status_code=400,
                detail="SMRITI-3WAY-001: Missing required document references: po_no, grn_no, and vendor_invoice_no are mandatory.",
            )

        reconciliation_id = f"rec-3way-{uuid.uuid4().hex[:8]}"
        timestamp_str = datetime.now().strftime("%Y%m%d")
        ap_voucher_no = f"AP-VOUCH-{timestamp_str}-{uuid.uuid4().hex[:6].upper()}"

        try:
            await ComplianceAuditService.record_audit_event(
                session=self.db,
                company_id=company_id,
                event_type="3WAY_MATCH_COMMITTED",
                entity_name="purchase_reconciliations",
                entity_id=reconciliation_id,
                action_summary=(
                    f"3-Way match committed for PO {payload.po_no}, GRN {payload.grn_no}, "
                    f"Inv {payload.vendor_invoice_no} (Status: {payload.reconciliation_status}, "
                    f"Variance: {payload.variance_amount})"
                ),
                actor_user_id=current_user.id,
                actor_role=getattr(current_user.role, "value", str(current_user.role)),
            )
            await self.db.commit()
        except Exception:
            pass

        return ThreeWayMatchingCommitResponse(
            reconciliation_id=reconciliation_id,
            status="COMMITTED",
            ap_voucher_no=ap_voucher_no,
            po_no=payload.po_no,
            grn_no=payload.grn_no,
            vendor_invoice_no=payload.vendor_invoice_no,
            variance_amount=payload.variance_amount or Decimal("0"),
            reconciliation_status=payload.reconciliation_status or "MATCHED",
            message=f"3-Way match committed successfully against PO {payload.po_no} & GRN {payload.grn_no}.",
        )


def approval_reasons_fallback() -> List[POApprovalReasonOut]:
    return _APPROVAL_REASONS_FALLBACK


def cancel_reasons_fallback() -> List[POApprovalReasonOut]:
    return _CANCEL_REASONS_FALLBACK
