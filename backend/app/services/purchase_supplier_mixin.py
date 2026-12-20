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

from datetime import datetime, timezone
from decimal import Decimal
import re
from typing import Dict, Optional

from fastapi import HTTPException
from sqlalchemy import or_
from sqlalchemy.exc import IntegrityError
from sqlalchemy.future import select
from sqlalchemy.orm import selectinload

from ..models.inventory import Product
from ..models.party import Party
from ..models.purchase import (
    PurchaseOrder,
    PurchaseOrderItem,
    PurchaseReceipt,
    PurchaseReceiptItem,
    Supplier,
)
from ..schemas.purchase import SupplierCreate, SupplierResponse, SupplierUpdate


class PurchaseSupplierMixin:
    """Supplier resolution, catalog lookup, rate discovery, and outstanding reports mixin."""

    async def _get_supplier(self, supplier_id: str) -> Supplier:
        clean_sup = (supplier_id or "").strip()
        stmt = select(Supplier).where(
            (Supplier.id == clean_sup)
            | (Supplier.code == clean_sup)
            | (Supplier.identity_code == clean_sup)
            | (Supplier.name.ilike(clean_sup)),
            Supplier.is_deleted.is_(False),
        )
        if self.tenant.company_id:
            stmt = stmt.where(
                (Supplier.company_id == self.tenant.company_id) | (Supplier.company_id.is_(None))
            )
        res = await self.db.execute(stmt)
        supplier = res.scalars().first()
        if not supplier and clean_sup:
            sub_stmt = select(Supplier).where(
                Supplier.name.ilike(f"%{clean_sup}%"),
                Supplier.is_deleted.is_(False),
            )
            if self.tenant.company_id:
                sub_stmt = sub_stmt.where(
                    (Supplier.company_id == self.tenant.company_id) | (Supplier.company_id.is_(None))
                )
            supplier = (await self.db.execute(sub_stmt)).scalars().first()

        if not supplier and clean_sup:
            party_stmt = select(Party).where(
                (Party.id == clean_sup)
                | (Party.party_code == clean_sup)
                | (Party.identity_code == clean_sup)
                | (Party.legal_name.ilike(clean_sup))
                | (Party.legal_name.ilike(f"%{clean_sup}%")),
                Party.is_deleted.is_(False),
            )
            if self.tenant.company_id:
                party_stmt = party_stmt.where(
                    (Party.company_id == self.tenant.company_id) | (Party.company_id.is_(None))
                )
            party = (await self.db.execute(party_stmt)).scalars().first()
            if party:
                sup_check = await self.db.execute(
                    select(Supplier).where(
                        (Supplier.code == party.party_code) | (Supplier.id == party.id),
                        Supplier.is_deleted.is_(False),
                    )
                )
                supplier = sup_check.scalars().first()
                if not supplier:
                    eff_branch = await self.get_effective_branch_id()
                    supplier = Supplier(
                        id=party.id,
                        name=party.legal_name or party.trade_name or party.party_code,
                        code=party.party_code,
                        identity_code=party.identity_code,
                        gst_number=party.gstin,
                        mobile=party.mobile or party.phone,
                        email=party.email,
                        address=party.address_line1,
                        city=party.city,
                        state=party.state,
                        pincode=party.pincode,
                        outstanding=Decimal("0.00"),
                        company_id=self.tenant.company_id,
                        branch_id=eff_branch,
                    )
                    self.db.add(supplier)
                    await self.db.flush()

        if not supplier:
            raise HTTPException(
                status_code=404,
                detail=f"Supplier not found for identifier '{clean_sup}'. "
                       f"Please verify the supplier ID and try again.",
            )
        return supplier

    async def _resolve_supplier_aliases(self, supplier_id: str) -> list[str]:
        """Resolve supplier identifier into all associated Party and Supplier identifiers."""
        clean_sup = (supplier_id or "").strip()
        if not clean_sup:
            return []
        aliases = {clean_sup}

        if clean_sup.startswith("sup-"):
            code = clean_sup[4:].strip()
            if code:
                aliases.add(code)
                aliases.add(code.upper())
                aliases.add(code.lower())

        party_stmt = select(Party).where(
            or_(Party.id.in_(list(aliases)), Party.party_code.in_(list(aliases))),
            Party.is_deleted.is_(False),
        )
        if self.tenant.company_id:
            party_stmt = party_stmt.where(
                or_(Party.company_id == self.tenant.company_id, Party.company_id.is_(None))
            )
        for p in (await self.db.execute(party_stmt)).scalars().all():
            aliases.add(p.id)
            if p.party_code:
                aliases.add(p.party_code)
                aliases.add(p.party_code.upper())
                aliases.add(p.party_code.lower())
                aliases.add(f"sup-{p.party_code.lower()}")

        supp_stmt = select(Supplier).where(
            or_(Supplier.id.in_(list(aliases)), Supplier.code.in_(list(aliases))),
            Supplier.is_deleted.is_(False),
        )
        if self.tenant.company_id:
            supp_stmt = supp_stmt.where(
                or_(Supplier.company_id == self.tenant.company_id, Supplier.company_id.is_(None))
            )
        for s in (await self.db.execute(supp_stmt)).scalars().all():
            aliases.add(s.id)
            if s.code:
                aliases.add(s.code)
                aliases.add(s.code.upper())
                aliases.add(s.code.lower())
                aliases.add(f"sup-{s.code.lower()}")

        return list(aliases)

    async def _get_product(self, product_id: str) -> Product:
        stmt = select(Product).where(
            (Product.id == product_id)
            | (Product.code == product_id)
            | (Product.sku == product_id)
            | (Product.barcode == product_id),
            Product.is_deleted.is_(False),
        )
        if self.tenant.company_id:
            stmt = stmt.where(
                (Product.company_id == self.tenant.company_id) | (Product.company_id.is_(None))
            )
        product = (await self.db.execute(stmt)).scalars().first()
        if not product and self.tenant.company_id:
            from .product_resolution_service import ProductResolutionService
            resolved = await ProductResolutionService.resolve(
                session=self.db,
                company_id=self.tenant.company_id,
                identifier=product_id,
            )
            if resolved and resolved.product_id:
                p_stmt = select(Product).where(
                    Product.id == resolved.product_id,
                    Product.is_deleted.is_(False),
                )
                if self.tenant.company_id:
                    p_stmt = p_stmt.where(
                        (Product.company_id == self.tenant.company_id) | (Product.company_id.is_(None))
                    )
                product = (await self.db.execute(p_stmt)).scalars().first()

        if not product:
            raise HTTPException(
                status_code=404,
                detail={
                    "code": "ITEM_NOT_FOUND",
                    "title": "Item Not Found",
                    "message": f"Item/SKU/Barcode '{product_id}' not found in Item Master. Please create the item in Item Master first.",
                },
            )
        return product

    @staticmethod
    def _build_supplier_response(s: Supplier, matched_p: Optional[Party]) -> SupplierResponse:
        sp = getattr(matched_p, "supplier_profile", None) if matched_p else None
        meta_comm = ((getattr(matched_p, "metadata_json", None) or {}).get("commercial_terms", {})) if matched_p else {}

        pt_days = getattr(sp, "payment_terms_days", 120) if sp else 120
        payment_terms = meta_comm.get("payment_terms") or (f"{pt_days} Days" if pt_days else "120 Days")
        freight_terms = meta_comm.get("freight_terms") or "Paid by Supplier"
        delivery_terms = meta_comm.get("delivery_terms") or (
            "Ex-Factory"
            if any(w in (freight_terms or "").lower() for w in ["buyer", "to-pay", "to pay"])
            else "Door Delivery"
        )
        currency = meta_comm.get("currency") or "INR - Indian Rupee"
        buyer = meta_comm.get("buyer") or None
        department = meta_comm.get("department") or None
        special_instructions = meta_comm.get("special_instructions") or meta_comm.get("business_terms") or None
        business_terms = meta_comm.get("business_terms") or meta_comm.get("special_instructions") or None

        comm_dict = {
            "payment_terms_days": pt_days,
            "payment_terms": payment_terms,
            "freight_terms": freight_terms,
            "delivery_terms": delivery_terms,
            "currency": currency,
            "buyer": buyer,
            "department": department,
            "special_instructions": special_instructions,
            "business_terms": business_terms,
        }
        return SupplierResponse(
            id=s.id,
            identity_code=s.identity_code,
            name=s.name,
            code=s.code,
            gst_number=s.gst_number,
            mobile=s.mobile,
            email=s.email,
            address=s.address,
            city=s.city,
            state=s.state,
            pincode=s.pincode,
            outstanding=s.outstanding,
            company_id=s.company_id,
            branch_id=s.branch_id,
            payment_terms_days=pt_days,
            payment_terms=payment_terms,
            freight_terms=freight_terms,
            delivery_terms=delivery_terms,
            currency=currency,
            buyer=buyer,
            department=department,
            special_instructions=special_instructions,
            business_terms=business_terms,
            commercial_terms=comm_dict,
        )

    async def create_supplier(self, req: SupplierCreate) -> Supplier:
        supplier = Supplier(
            id=req.id,
            name=req.name,
            code=req.code,
            gst_number=req.gst_number,
            mobile=req.mobile,
            email=req.email,
            address=req.address,
            city=req.city,
            state=req.state,
            pincode=req.pincode,
            outstanding=Decimal("0.00"),
            company_id=self.tenant.company_id,
            branch_id=self.tenant.branch_id,
        )
        self.db.add(supplier)
        try:
            await self.db.commit()
        except IntegrityError:
            await self.db.rollback()
            raise HTTPException(
                status_code=400,
                detail="A supplier with this ID or code already exists. Please use a different supplier code.",
            )
        await self.db.refresh(supplier)
        return supplier

    async def list_suppliers(self) -> list[SupplierResponse]:
        stmt = select(Supplier).where(
            Supplier.company_id == self.tenant.company_id,
            Supplier.is_deleted.is_(False),
        )
        if self.tenant.branch_id:
            stmt = stmt.where(self._branch_filter(Supplier.branch_id))
        suppliers = (await self.db.execute(stmt)).scalars().all()
        if not suppliers:
            return []

        sup_codes = [s.code for s in suppliers if s.code]
        sup_ids = [s.id for s in suppliers if s.id]
        sup_idents = [s.identity_code for s in suppliers if s.identity_code]

        pty_conds = []
        if sup_codes:
            pty_conds.append(Party.party_code.in_(sup_codes))
        if sup_ids:
            pty_conds.append(Party.id.in_(sup_ids))
        if sup_idents:
            pty_conds.append(Party.identity_code.in_(sup_idents))

        party_map: Dict[str, Party] = {}
        if pty_conds:
            pty_stmt = (
                select(Party)
                .options(selectinload(Party.supplier_profile))
                .where(
                    Party.company_id == self.tenant.company_id,
                    Party.is_deleted.is_(False),
                    or_(*pty_conds),
                )
            )
            for p in (await self.db.execute(pty_stmt)).scalars().all():
                if p.party_code:
                    party_map[p.party_code] = p
                if p.id:
                    party_map[p.id] = p
                if p.identity_code:
                    party_map[p.identity_code] = p

        enriched_list: list[SupplierResponse] = []
        for s in suppliers:
            matched_p = (
                party_map.get(s.code)
                or party_map.get(s.id)
                or (party_map.get(s.identity_code) if s.identity_code else None)
            )
            enriched_list.append(self._build_supplier_response(s, matched_p))
        return enriched_list

    async def get_supplier(self, supplier_id: str) -> SupplierResponse:
        s = await self._get_supplier(supplier_id)
        pty_stmt = (
            select(Party)
            .options(selectinload(Party.supplier_profile))
            .where(
                Party.company_id == self.tenant.company_id,
                Party.is_deleted.is_(False),
                or_(
                    Party.party_code == s.code,
                    Party.id == s.id,
                    Party.identity_code == s.identity_code if s.identity_code else False,
                ),
            )
        )
        matched_p = (await self.db.execute(pty_stmt)).scalars().first()
        return self._build_supplier_response(s, matched_p)

    async def update_supplier(self, supplier_id: str, update_in: SupplierUpdate) -> Supplier:
        """Partial-update a supplier."""
        supplier = await self._get_supplier(supplier_id)
        for attr in ("name", "gst_number", "mobile", "email", "address", "city", "state", "pincode"):
            val = getattr(update_in, attr)
            if val is not None:
                setattr(supplier, attr, val)
        supplier.modified_at = datetime.now(timezone.utc)
        self.db.add(supplier)
        await self.db.commit()
        await self.db.refresh(supplier)
        return supplier

    async def delete_supplier(self, supplier_id: str) -> dict:
        """Soft-delete a supplier."""
        supplier = await self._get_supplier(supplier_id)
        supplier.is_deleted = True
        supplier.deleted_at = datetime.now(timezone.utc)
        supplier.modified_at = datetime.now(timezone.utc)
        self.db.add(supplier)
        await self.db.commit()
        return {"success": True, "message": f"Supplier '{supplier.name}' has been removed successfully."}

    async def get_outstanding_suppliers(self, supplier_id: Optional[str] = None) -> list[dict]:
        """Outstanding report and SLA Scorecard metrics across suppliers."""
        sup_stmt = select(Supplier).where(
            Supplier.company_id == self.tenant.company_id,
            Supplier.is_deleted.is_(False),
        )
        suppliers = (await self.db.execute(sup_stmt)).scalars().all()
        supplier_map = {s.id: s for s in suppliers}

        target_supplier_ids: Optional[set[str]] = None
        if supplier_id and str(supplier_id).strip():
            resolved = await self._resolve_supplier_aliases(str(supplier_id).strip())
            target_supplier_ids = set(resolved)

        po_stmt = select(PurchaseOrder).where(
            PurchaseOrder.company_id == self.tenant.company_id,
            PurchaseOrder.is_deleted.is_(False),
        )
        if self.tenant.branch_id:
            po_stmt = po_stmt.where(self._branch_filter(PurchaseOrder.branch_id))
        orders = (await self.db.execute(po_stmt)).scalars().all()

        po_summary: dict[str, dict] = {}
        for po in orders:
            sid = po.supplier_id
            if sid not in po_summary:
                po_summary[sid] = {
                    "total_orders": 0,
                    "open_orders": 0,
                    "received_orders": 0,
                    "total_value": Decimal("0.00"),
                    "open_value": Decimal("0.00"),
                    "statuses": set(),
                    "last_order_date": None,
                    "on_time_count": 0,
                    "completed_count": 0,
                    "orders": [],
                }
            summary = po_summary[sid]
            summary["total_orders"] += 1
            gt = Decimal(str(po.grand_total or po.subtotal or "0.00"))
            summary["total_value"] += gt
            summary["statuses"].add(po.status)

            od_str = po.created_at.strftime("%Y-%m-%d") if po.created_at else None
            if po.notes and "dated" in po.notes:
                m = re.search(r"dated ([0-9-]+)", po.notes)
                if m:
                    od_str = m.group(1)
            if not summary["last_order_date"] or (od_str and od_str > summary["last_order_date"]):
                summary["last_order_date"] = od_str

            rs = po.rule_snapshots or {}
            expected_d = rs.get("delivery_date")
            actual_d = rs.get("received_date")
            is_on_time = True

            if po.status in ["DRAFT", "CONFIRMED", "SUBMITTED"]:
                summary["open_orders"] += 1
                summary["open_value"] += gt
            elif po.status in ["RECEIVED", "COMPLETED"]:
                summary["received_orders"] += 1
                summary["completed_count"] += 1
                is_on_time = (str(actual_d) <= str(expected_d)) if (expected_d and actual_d) else True
                if is_on_time:
                    summary["on_time_count"] += 1

            summary["orders"].append({
                "id": po.id,
                "order_no": po.order_no or po.id,
                "status": po.status,
                "order_date": od_str or "—",
                "delivery_date": expected_d or od_str or "—",
                "received_date": actual_d or (od_str if po.status in ["RECEIVED", "COMPLETED"] else None),
                "grand_total": float(gt),
                "is_on_time": is_on_time,
            })

        all_supplier_ids = set(po_summary.keys()) | {
            s.id for s in suppliers if Decimal(str(s.outstanding or 0.00)) > Decimal("0.00")
        }
        if target_supplier_ids:
            matching_sups = {
                s.id for s in suppliers
                if s.id in target_supplier_ids or (s.code and s.code in target_supplier_ids)
            }
            all_supplier_ids = (all_supplier_ids | matching_sups)
            all_supplier_ids = {
                sid for sid in all_supplier_ids
                if sid in target_supplier_ids or (supplier_map.get(sid) and supplier_map[sid].code in target_supplier_ids)
            }

        rows = []
        for sid in all_supplier_ids:
            supplier = supplier_map.get(sid)
            if not supplier:
                continue
            po_data = po_summary.get(sid, {
                "total_orders": 0, "open_orders": 0, "received_orders": 0,
                "total_value": Decimal("0.00"), "open_value": Decimal("0.00"),
                "statuses": set(), "last_order_date": None, "on_time_count": 0,
                "completed_count": 0, "orders": [],
            })
            sup_outstanding = Decimal(str(supplier.outstanding or 0.00))
            effective_outstanding = (
                sup_outstanding
                if sup_outstanding > Decimal("0.00")
                else (po_data["open_value"] if po_data["open_value"] > Decimal("0.00") else po_data["total_value"])
            )
            completed_n = po_data["completed_count"]
            on_time_pct = 100.0 if completed_n == 0 else round((po_data["on_time_count"] / completed_n) * 100, 1)
            po_data["orders"].sort(key=lambda o: (o["order_date"], o["order_no"]), reverse=True)

            rows.append({
                "supplier_id": sid,
                "supplier_name": supplier.name,
                "supplier_code": supplier.code or "",
                "order_count": po_data["total_orders"],
                "total_orders": po_data["total_orders"],
                "total_value": float(po_data["total_value"]),
                "outstanding_value": float(effective_outstanding),
                "total_outstanding": float(effective_outstanding),
                "ledger_outstanding": float(sup_outstanding),
                "overdue_value": 0.00,
                "on_time_delivery_pct": on_time_pct,
                "quality_score": 98.5 if po_data["total_orders"] > 0 else 100.0,
                "fill_rate_pct": 100.0,
                "last_order_date": po_data["last_order_date"] or "—",
                "open_statuses": list(po_data["statuses"]),
                "orders": po_data["orders"],
            })

        rows.sort(key=lambda x: -x["total_value"])
        return rows

    async def get_pending_delivery_pos(self) -> list[dict]:
        """Pending delivery: CONFIRMED POs that have no linked purchase receipt."""
        orders = (await self.db.execute(
            select(PurchaseOrder).where(
                PurchaseOrder.company_id == self.tenant.company_id,
                PurchaseOrder.branch_id == self.tenant.branch_id,
                PurchaseOrder.is_deleted.is_(False),
                PurchaseOrder.status == "CONFIRMED",
            )
        )).scalars().all()

        pending = []
        for po in orders:
            receipt = (await self.db.execute(
                select(PurchaseReceipt).where(
                    PurchaseReceipt.order_id == po.id,
                    PurchaseReceipt.is_deleted.is_(False),
                )
            )).scalars().first()
            if receipt is None:
                supplier = (await self.db.execute(select(Supplier).where(Supplier.id == po.supplier_id))).scalars().first()
                items = (await self.db.execute(
                    select(PurchaseOrderItem).where(
                        PurchaseOrderItem.order_id == po.id,
                        PurchaseOrderItem.is_deleted.is_(False),
                    )
                )).scalars().all()
                total_qty = sum(it.quantity for it in items)
                pending.append({
                    "order_id": po.id,
                    "order_no": po.order_no,
                    "supplier_id": po.supplier_id,
                    "supplier_name": supplier.name if supplier else "Unknown",
                    "status": po.status,
                    "pending_qty": int(total_qty),
                    "pending_amount": float(po.grand_total or 0.0),
                    "created_at": po.created_at.isoformat() if po.created_at else None,
                })
        return pending

    async def get_supplier_default_rate(self, supplier_id: str, product_id: str) -> dict:
        """Return last GRN / PO / Product Master cost_price for supplier + product."""
        prod = await self._get_product(product_id)
        canon_var_id = getattr(prod, "item_variant_id", None) or (str(prod.variant_id) if getattr(prod, "variant_id", None) else None)

        async def _last_doc_rate(item_model, doc_model, doc_id_attr: str):
            stmt = (
                select(item_model)
                .join(doc_model, doc_model.id == getattr(item_model, doc_id_attr))
                .where(
                    doc_model.is_deleted.is_(False),
                    doc_model.supplier_id == supplier_id,
                )
            )
            if canon_var_id:
                stmt = stmt.where(
                    or_(
                        item_model.variant_id == canon_var_id,
                        item_model.product_id == product_id,
                    )
                )
            else:
                stmt = stmt.where(item_model.product_id == product_id)
            if self.tenant.company_id:
                stmt = stmt.where(
                    or_(doc_model.company_id == self.tenant.company_id, doc_model.company_id.is_(None))
                )
            if self.tenant.branch_id:
                stmt = stmt.where(self._branch_filter(doc_model.branch_id))
            stmt = stmt.order_by(doc_model.created_at.desc()).limit(1)
            return (await self.db.execute(stmt)).scalars().first()

        grn_item = await _last_doc_rate(PurchaseReceiptItem, PurchaseReceipt, "receipt_id")
        if grn_item and grn_item.cost_price:
            return {"supplier_id": supplier_id, "product_id": product_id, "default_rate": float(grn_item.cost_price), "source": "last_grn"}

        po_item = await _last_doc_rate(PurchaseOrderItem, PurchaseOrder, "order_id")
        if po_item and po_item.cost_price:
            return {"supplier_id": supplier_id, "product_id": product_id, "default_rate": float(po_item.cost_price), "source": "last_purchase_order"}

        if prod.cost_price and Decimal(str(prod.cost_price)) > Decimal("0.00"):
            return {"supplier_id": supplier_id, "product_id": product_id, "default_rate": float(prod.cost_price), "source": "product_master_cost"}
        if prod.buying_price and Decimal(str(prod.buying_price)) > Decimal("0.00"):
            return {"supplier_id": supplier_id, "product_id": product_id, "default_rate": float(prod.buying_price), "source": "product_master_buying_price"}

        raise HTTPException(
            status_code=404,
            detail=f"No purchase history or product cost found in database for supplier '{supplier_id}' and product '{product_id}'.",
        )
