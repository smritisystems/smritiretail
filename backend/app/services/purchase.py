"""
Project      : SMRITI Retail OS
Repository   : SMRITIRetailNX
Organization : AITDL NETWORKS

Founders

* Pushpa Devi Jawahar Mallah
  * Founder & Chairperson
  * Phone: +91 9324117007
  * Email: founder@aitdl.com

* Jawahar Ramkripal Mallah
  * Founder, Chief Executive Officer (CEO) & Chief Software Architect
  * Email: founder@aitdl.com

* Websites: aitdl.com | erpnbook.com | smritibooks.com

* Version    : 3.125.0
* Created    : 2026-07-11
* Modified   : 2026-10-27
* Copyright  : © AITDL.com and SMRITIBooks.com. All Rights Reserved.
* License    : Proprietary Commercial Software
Classification: Internal
"""

import logging
import re
import uuid
from typing import Optional, List, Any, Dict
from decimal import Decimal
from datetime import date, datetime, timezone
from zoneinfo import ZoneInfo

logger = logging.getLogger(__name__)
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select
from sqlalchemy import and_, or_, func
from sqlalchemy.orm import selectinload
from sqlalchemy.exc import IntegrityError
from fastapi import HTTPException

from ..models.purchase import (
    Supplier,
    PurchaseOrder, PurchaseOrderItem,
    PurchaseReceipt, PurchaseReceiptItem,
    PurchaseReorderConfig, PurchaseJurisdictionConfig,
    PurchaseBill, PurchaseBillItem,
)
from ..models.party import Party, SupplierProfile
from ..models.inventory import Product, StockMovement
from ..models.item_master import BarcodeRegistryAudit, Item, ItemBarcode, ItemVariant
from ..models.workflow import WorkflowEvent
from ..api.deps import TenantContext
from ..schemas.purchase import (
    SupplierCreate, SupplierUpdate, SupplierResponse,
    PurchaseOrderCreate, PurchaseOrderAmendRequest,
    PurchaseOrderItemBarcodeRequest,
    PurchaseReceiptCreate,
    DebitNoteCreate, PurchaseBillCreate,
)
from ..models.approval import ApprovalRequest
from ..schemas.approval import (
    ApprovalEnforcementCheckRequest,
    ApprovalRequestCreateRequest,
)
from .approval_engine import ApprovalEngine
from .identity.engine import IdentityEngine


class PurchaseService:
    def __init__(self, db: AsyncSession, tenant: TenantContext):
        self.db = db
        self.tenant = tenant

    async def _sync_purchase_order_receipt_status(self, order: PurchaseOrder) -> None:
        lines_res = await self.db.execute(
            select(PurchaseOrderItem).where(
                PurchaseOrderItem.order_id == order.id,
                PurchaseOrderItem.is_deleted == False,
            )
        )
        lines = lines_res.scalars().all()
        if not lines:
            return

        lines_by_id = {line.id: line for line in lines}
        line_ids = list(lines_by_id)
        receipt_items_stmt = (
            select(PurchaseReceiptItem)
            .join(PurchaseReceipt, PurchaseReceipt.id == PurchaseReceiptItem.receipt_id)
            .where(
                or_(
                    PurchaseReceiptItem.purchase_order_id == order.id,
                    PurchaseReceiptItem.purchase_order_line_id.in_(line_ids),
                    and_(
                        PurchaseReceiptItem.purchase_order_id.is_(None),
                        PurchaseReceipt.order_id == order.id,
                    ),
                ),
                PurchaseReceiptItem.is_deleted == False,
                PurchaseReceipt.is_deleted == False,
                func.upper(PurchaseReceipt.status).in_(["RECEIVED", "COMPLETED"]),
            )
        )
        receipt_items = (await self.db.execute(receipt_items_stmt)).scalars().all()

        received_by_line: dict[str, Decimal] = {}
        for receipt_item in receipt_items:
            line_id = receipt_item.purchase_order_line_id
            if line_id in lines_by_id:
                received_by_line[line_id] = (
                    received_by_line.get(line_id, Decimal("0.00"))
                    + Decimal(str(receipt_item.quantity_received or "0.00"))
                )
                continue

            if line_id:
                continue

            candidates = [
                line for line in lines
                if (
                    receipt_item.variant_id
                    and line.variant_id == receipt_item.variant_id
                ) or (
                    not receipt_item.variant_id
                    and receipt_item.product_id
                    and line.product_id == receipt_item.product_id
                )
            ]
            if len(candidates) == 1:
                candidate_id = candidates[0].id
                received_by_line[candidate_id] = (
                    received_by_line.get(candidate_id, Decimal("0.00"))
                    + Decimal(str(receipt_item.quantity_received or "0.00"))
                )

        positive_lines = [
            line for line in lines
            if Decimal(str(line.quantity or "0.00")) > Decimal("0.00")
        ]
        if not positive_lines:
            return

        all_received = all(
            received_by_line.get(line.id, Decimal("0.00"))
            >= Decimal(str(line.quantity))
            for line in positive_lines
        )
        any_received = any(
            received_by_line.get(line.id, Decimal("0.00")) > Decimal("0.00")
            for line in positive_lines
        )
        order.status = (
            "RECEIVED" if all_received
            else "PARTIALLY_RECEIVED" if any_received
            else "CONFIRMED"
        )
        order.modified_at = datetime.now(timezone.utc)

    async def _validate_receiving_warehouse(self, warehouse_id: Optional[str]) -> str:
        if not warehouse_id:
            raise HTTPException(
                status_code=422,
                detail={
                    "code": "PURCHASE_WAREHOUSE_REQUIRED",
                    "title": "Receiving warehouse required",
                    "explanation": "A stock purchase must have a receiving warehouse.",
                    "suggested_action": "Select an active warehouse belonging to this company.",
                },
            )
        from .inventory_warehouse_resolver import InventoryWarehouseResolver

        try:
            warehouse = await InventoryWarehouseResolver(self.db).resolve(
                company_id=self.tenant.company_id,
                warehouse_id=warehouse_id,
            )
        except ValueError as exc:
            raise HTTPException(
                status_code=422,
                detail={
                    "code": "PURCHASE_WAREHOUSE_INVALID",
                    "title": "Receiving warehouse unavailable",
                    "explanation": "The selected warehouse is missing, inactive, or belongs to another company.",
                    "suggested_action": "Refresh the warehouse list and select an active warehouse for this company.",
                },
            ) from exc
        return warehouse.id

    def _effective_branch_id(self) -> str:
        if not self.tenant.branch_id or self.tenant.branch_id == "MAIN":
            return "BR-MAIN-001"
        return self.tenant.branch_id

    async def get_effective_branch_id(self) -> str:
        """
        Dynamically resolve active branch from the database for this company.
        Falls back to tenant branch or default seed branch.
        """
        if self.tenant.branch_id and self.tenant.branch_id not in ("MAIN", ""):
            return self.tenant.branch_id
        from ..models.tenant import Branch
        if self.tenant.company_id:
            b_stmt = (
                select(Branch.id)
                .where(
                    Branch.company_id == self.tenant.company_id,
                    Branch.is_active == True,
                    Branch.is_deleted == False,
                )
                .order_by(Branch.created_at.asc())
                .limit(1)
            )
            b_res = await self.db.execute(b_stmt)
            b_id = b_res.scalars().first()
            if b_id:
                return b_id
        return self._effective_branch_id()

    def _branch_filter(self, col):
        if not self.tenant.branch_id:
            return True
        if self.tenant.branch_id in ("BR-MAIN-001", "MAIN", "BR-001"):
            return or_(col.in_(["BR-MAIN-001", "MAIN", "BR-001"]), col.is_(None))
        return or_(col == self.tenant.branch_id, col.is_(None))

    def _build_provisional_po_item(
        self,
        item: Any,
        order_id: str,
        branch_id: str,
        line_no: int,
    ) -> PurchaseOrderItem:
        article_no = (getattr(item, "article_no", None) or item.code or "").strip()
        product_name = (getattr(item, "product_name", None) or item.name or "").strip()
        category = (getattr(item, "category", None) or "").strip()
        uom = (getattr(item, "uom", None) or "").strip()
        if not article_no or not product_name or not category or not uom:
            raise HTTPException(
                status_code=422,
                detail={
                    "code": "PROVISIONAL_ARTICLE_ATTRIBUTES_REQUIRED",
                    "message": f"New article line {line_no} requires article number, product name, category, and UOM.",
                    "line_no": line_no,
                },
            )
        code = (item.code or article_no).strip()
        if len(article_no) > 50 or len(code) > 50:
            raise HTTPException(
                status_code=422,
                detail=f"Article number and SKU on new article line {line_no} must be 50 characters or fewer.",
            )
        quantity = Decimal(str(item.quantity))
        cost_price = Decimal(str(item.cost_price or 0))
        gst_rate = Decimal(str(item.gst_rate))
        mrp = Decimal(str(item.mrp or 0))
        if quantity <= 0 or cost_price < 0 or mrp < 0 or gst_rate < 0 or gst_rate > 28:
            raise HTTPException(
                status_code=422,
                detail=f"New article line {line_no} has an invalid quantity, cost, MRP, or GST rate.",
            )
        tax_amount = (cost_price * quantity * gst_rate / 100).quantize(Decimal("0.01"))
        line_total = (cost_price * quantity + tax_amount).quantize(Decimal("0.01"))
        return PurchaseOrderItem(
            id=IdentityEngine.generate_technical_id(),
            uuid=IdentityEngine.generate_technical_id(),
            order_id=order_id,
            product_id=None,
            item_id=None,
            variant_id=None,
            code=code,
            name=product_name,
            is_new_article=True,
            provisional_article_no=article_no,
            provisional_category=category,
            provisional_brand=(getattr(item, "brand", None) or "").strip() or None,
            provisional_color=(getattr(item, "color", None) or "").strip() or None,
            provisional_size=(getattr(item, "size", None) or "").strip() or None,
            provisional_hsn_code=(getattr(item, "hsn_code", None) or "").strip() or None,
            provisional_mrp=mrp,
            provisional_uom=uom,
            provisional_specs=getattr(item, "specifications", None) or {},
            quantity=quantity,
            cost_price=cost_price,
            gst_rate=gst_rate,
            tax_amount=tax_amount,
            line_total=line_total,
            company_id=self.tenant.company_id,
            branch_id=branch_id,
        )

    async def _promote_provisional_po_items(
        self,
        order: PurchaseOrder,
        confirmed_by: Optional[str],
        finalized_at: datetime,
    ) -> None:
        lines_stmt = select(PurchaseOrderItem).where(
            PurchaseOrderItem.order_id == order.id,
            PurchaseOrderItem.is_new_article == True,
            PurchaseOrderItem.is_deleted == False,
        )
        lines = (await self.db.execute(lines_stmt)).scalars().all()
        if not lines:
            return

        item_by_article: Dict[str, Item] = {}
        product_by_sku: Dict[tuple[str, str], Product] = {}
        variant_by_sku: Dict[tuple[str, str], ItemVariant] = {}
        details_by_article: Dict[str, dict[str, Any]] = {}
        sku_owners: Dict[str, str] = {}

        # Check the whole PO before adding any master rows so a collision cannot
        # leave a partially promoted set of articles in the session.
        for line in lines:
            article_no = (line.provisional_article_no or line.code or "").strip()
            if not article_no:
                raise HTTPException(status_code=422, detail="A provisional PO line is missing its article number.")
            article_key = article_no.casefold()
            details_by_article.setdefault(
                article_key,
                {
                    "article_no": article_no,
                    "name": line.name,
                    "category": line.provisional_category or "GENERAL",
                    "brand": line.provisional_brand,
                    "hsn_code": line.provisional_hsn_code,
                    "mrp": Decimal(str(line.provisional_mrp or 0)),
                    "uom": line.provisional_uom or "PCS",
                    "cost_price": Decimal(str(line.cost_price or 0)),
                },
            )
            candidate_sku = (line.code or article_no).strip()
            sku_key = candidate_sku.casefold()
            other_article = sku_owners.get(sku_key)
            if other_article and other_article != article_key:
                raise HTTPException(
                    status_code=409,
                    detail=f"SKU '{candidate_sku}' is assigned to multiple new articles on this PO.",
                )
            sku_owners[sku_key] = article_key

        article_keys = list(details_by_article)
        sku_keys = list(sku_owners)
        existing_articles = (
            await self.db.execute(
                select(Item.item_code).where(
                    Item.company_id == self.tenant.company_id,
                    func.lower(Item.item_code).in_(article_keys),
                )
            )
        ).scalars().all()
        if existing_articles:
            article_no = existing_articles[0]
            raise HTTPException(
                status_code=409,
                detail={
                    "code": "DUPLICATE_ARTICLE_NO",
                    "message": (
                        f"Article number '{article_no}' is now present in Item Master. "
                        "Resolve the catalog collision before approving this PO."
                    ),
                    "article_no": article_no,
                    "order_no": order.order_no,
                },
            )

        existing_products = (
            await self.db.execute(
                select(Product.code).where(func.lower(Product.code).in_(sku_keys))
            )
        ).scalars().all()
        if existing_products:
            sku = existing_products[0]
            article_no = details_by_article[sku_owners[sku.casefold()]]["article_no"]
            raise HTTPException(
                status_code=409,
                detail={
                    "code": "DUPLICATE_PRODUCT_CODE",
                    "message": (
                        f"SKU '{sku}' is already present in the product catalog. "
                        "Resolve the collision before approving this PO."
                    ),
                    "article_no": article_no,
                    "order_no": order.order_no,
                },
            )

        existing_variants = (
            await self.db.execute(
                select(ItemVariant.variant_sku).where(
                    ItemVariant.company_id == self.tenant.company_id,
                    func.lower(ItemVariant.variant_sku).in_(sku_keys),
                )
            )
        ).scalars().all()
        if existing_variants:
            sku = existing_variants[0]
            article_no = details_by_article[sku_owners[sku.casefold()]]["article_no"]
            raise HTTPException(
                status_code=409,
                detail={
                    "code": "DUPLICATE_VARIANT_SKU",
                    "message": f"SKU '{sku}' is already assigned to an Item Master variant.",
                    "article_no": article_no,
                    "order_no": order.order_no,
                },
            )

        for line in lines:
            article_no = (line.provisional_article_no or line.code or "").strip()
            article_key = article_no.casefold()
            details = details_by_article[article_key]
            item = item_by_article.get(article_key)
            if item is None:
                item_id = IdentityEngine.generate_technical_id()
                item = Item(
                    id=item_id,
                    item_code=article_no,
                    item_name=details["name"],
                    item_type="FINISHED_GOOD",
                    category=details["category"],
                    brand=details["brand"],
                    style_code=article_no,
                    hsn_code=details["hsn_code"],
                    tax_rate=line.gst_rate,
                    primary_uom=details["uom"],
                    uom=details["uom"],
                    mrp=details["mrp"],
                    selling_price=details["mrp"],
                    cost_price=details["cost_price"],
                    status="ACTIVE",
                    company_id=self.tenant.company_id,
                    branch_id=order.branch_id,
                    metadata_json={
                        "originating_purchase_order_id": order.id,
                        "originating_purchase_order_no": order.order_no,
                        "originating_purchase_order_line_id": line.id,
                    },
                )
                self.db.add(item)
                await self.db.flush()
                item_by_article[article_key] = item

            sku = (line.code or article_no).strip()
            product_key = (article_key, sku.casefold())
            product = product_by_sku.get(product_key)
            if product is None:
                variant_key = (item.id, sku.casefold())
                variant = variant_by_sku.get(variant_key)
                if variant is None:
                    variant = ItemVariant(
                        id=IdentityEngine.generate_technical_id(),
                        item_id=item.id,
                        variant_sku=sku,
                        variant_name=(
                            f"{line.name} ({line.provisional_color or line.provisional_size or 'Standard'})"
                        )[:255],
                        color=line.provisional_color,
                        size=line.provisional_size,
                        attributes_json=dict(line.provisional_specs or {}),
                        hsn_code=line.provisional_hsn_code,
                        tax_rate=line.gst_rate,
                        mrp=line.provisional_mrp,
                        selling_price=line.provisional_mrp,
                        cost_price=line.cost_price,
                        company_id=self.tenant.company_id,
                        branch_id=order.branch_id,
                    )
                    self.db.add(variant)
                    await self.db.flush()
                    variant_by_sku[variant_key] = variant

                product = Product(
                    id=IdentityEngine.generate_technical_id(),
                    item_id=item.id,
                    item_variant_id=variant.id,
                    code=sku,
                    name=line.name,
                    price=line.provisional_mrp or 0,
                    stock=0,
                    category=line.provisional_category or "GENERAL",
                    brand=line.provisional_brand,
                    color=line.provisional_color,
                    size=line.provisional_size,
                    mrp=line.provisional_mrp or 0,
                    gst_percentage=line.gst_rate,
                    style_code=article_no,
                    buying_price=line.cost_price,
                    cost_price=line.cost_price,
                    hsn_code=line.provisional_hsn_code,
                    attributes=dict(line.provisional_specs or {}),
                    workflow_status="Approved",
                    company_id=self.tenant.company_id,
                    branch_id=order.branch_id,
                )
                self.db.add(product)
                product_by_sku[product_key] = product

            line.product_id = product.id
            line.item_id = item.id
            line.variant_id = product.item_variant_id
            line.is_new_article = False
            self.db.add(line)
            self.db.add(WorkflowEvent(
                doc_type="PurchaseOrder",
                doc_id=order.id,
                action="PROMOTE_NEW_ARTICLE",
                from_status="SUBMITTED",
                to_status="CONFIRMED",
                performed_by_name=confirmed_by,
                company_id=self.tenant.company_id,
                branch_id=order.branch_id or self.tenant.branch_id or "BR-001",
                notes=f"Promoted Item Master record {item.id} ({article_no}) from PO {order.order_no}.",
                created_at=finalized_at,
            ))
        await self.db.flush()

    # ──────────────────────────────────────────────────────────────
    # Supplier helpers
    # ──────────────────────────────────────────────────────────────

    async def _get_supplier(self, supplier_id: str) -> Supplier:
        clean_sup = (supplier_id or "").strip()
        stmt = select(Supplier).where(
            (Supplier.id == clean_sup) | (Supplier.code == clean_sup) | (Supplier.identity_code == clean_sup) | (Supplier.name.ilike(clean_sup)),
            Supplier.is_deleted == False,
        )
        if self.tenant.company_id:
            stmt = stmt.where(
                (Supplier.company_id == self.tenant.company_id) | (Supplier.company_id.is_(None))
            )
        res = await self.db.execute(stmt)
        supplier = res.scalars().first()
        if not supplier and clean_sup:
            # Fallback 1: substring match on Supplier name
            sub_stmt = select(Supplier).where(
                Supplier.name.ilike(f"%{clean_sup}%"),
                Supplier.is_deleted == False,
            )
            if self.tenant.company_id:
                sub_stmt = sub_stmt.where(
                    (Supplier.company_id == self.tenant.company_id) | (Supplier.company_id.is_(None))
                )
            sub_res = await self.db.execute(sub_stmt)
            supplier = sub_res.scalars().first()

        if not supplier and clean_sup:
            # Fallback 2: Check Universal Party Master (parties table)
            from ..models.party import Party
            party_stmt = select(Party).where(
                (Party.id == clean_sup) | (Party.party_code == clean_sup) | (Party.identity_code == clean_sup) | (Party.legal_name.ilike(clean_sup)) | (Party.legal_name.ilike(f"%{clean_sup}%")),
                Party.is_deleted == False,
            )
            if self.tenant.company_id:
                party_stmt = party_stmt.where(
                    (Party.company_id == self.tenant.company_id) | (Party.company_id.is_(None))
                )
            party_res = await self.db.execute(party_stmt)
            party = party_res.scalars().first()
            if party:
                sup_check = await self.db.execute(
                    select(Supplier).where(
                        (Supplier.code == party.party_code) | (Supplier.id == party.id),
                        Supplier.is_deleted == False,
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
        """
        Resolves a supplier identifier into all associated sovereign identifiers
        (Universal Party UUID, legacy supplier ID, and vendor code) so queries filter correctly.
        """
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

        from ..models.party import Party
        party_stmt = select(Party).where(
            or_(Party.id.in_(list(aliases)), Party.party_code.in_(list(aliases))),
            Party.is_deleted == False,
        )
        if self.tenant.company_id:
            party_stmt = party_stmt.where(
                or_(Party.company_id == self.tenant.company_id, Party.company_id.is_(None))
            )
        parties = (await self.db.execute(party_stmt)).scalars().all()
        for p in parties:
            aliases.add(p.id)
            if p.party_code:
                aliases.add(p.party_code)
                aliases.add(p.party_code.upper())
                aliases.add(p.party_code.lower())
                aliases.add(f"sup-{p.party_code.lower()}")

        supp_stmt = select(Supplier).where(
            or_(Supplier.id.in_(list(aliases)), Supplier.code.in_(list(aliases))),
            Supplier.is_deleted == False,
        )
        if self.tenant.company_id:
            supp_stmt = supp_stmt.where(
                or_(Supplier.company_id == self.tenant.company_id, Supplier.company_id.is_(None))
            )
        suppliers = (await self.db.execute(supp_stmt)).scalars().all()
        for s in suppliers:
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
            Product.is_deleted == False,
        )
        if self.tenant.company_id:
            stmt = stmt.where(
                (Product.company_id == self.tenant.company_id) | (Product.company_id.is_(None))
            )
        res = await self.db.execute(stmt)
        product = res.scalars().first()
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
                    Product.is_deleted == False,
                )
                if self.tenant.company_id:
                    p_stmt = p_stmt.where(
                        (Product.company_id == self.tenant.company_id) | (Product.company_id.is_(None))
                    )
                p_res = await self.db.execute(p_stmt)
                product = p_res.scalars().first()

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

    # ──────────────────────────────────────────────────────────────
    # Supplier CRUD
    # ──────────────────────────────────────────────────────────────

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
                detail="A supplier with this ID or code already exists. "
                       "Please use a different supplier code.",
            )
        await self.db.refresh(supplier)
        return supplier

    async def list_suppliers(self) -> list[SupplierResponse]:
        stmt = select(Supplier).where(
            Supplier.company_id == self.tenant.company_id,
            Supplier.is_deleted == False,
        )
        if self.tenant.branch_id:
            stmt = stmt.where(self._branch_filter(Supplier.branch_id))
        res = await self.db.execute(stmt)
        suppliers = res.scalars().all()
        if not suppliers:
            return []

        # Batch load matching parties and supplier_profiles for commercial terms mapping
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
                    Party.is_deleted == False,
                    or_(*pty_conds),
                )
            )
            pty_res = await self.db.execute(pty_stmt)
            for p in pty_res.scalars().all():
                if p.party_code:
                    party_map[p.party_code] = p
                if p.id:
                    party_map[p.id] = p
                if p.identity_code:
                    party_map[p.identity_code] = p

        enriched_list: list[SupplierResponse] = []
        for s in suppliers:
            matched_p = party_map.get(s.code) or party_map.get(s.id) or (party_map.get(s.identity_code) if s.identity_code else None)
            sp = getattr(matched_p, "supplier_profile", None) if matched_p else None
            meta_comm = ((getattr(matched_p, "metadata_json", None) or {}).get("commercial_terms", {})) if matched_p else {}

            pt_days = getattr(sp, "payment_terms_days", 120) if sp else 120
            payment_terms = meta_comm.get("payment_terms") or (f"{pt_days} Days" if pt_days else "120 Days")
            freight_terms = meta_comm.get("freight_terms") or "Paid by Supplier"
            delivery_terms = meta_comm.get("delivery_terms") or ("Ex-Factory" if any(w in (freight_terms or "").lower() for w in ["buyer", "to-pay", "to pay"]) else "Door Delivery")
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

            resp = SupplierResponse(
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
            enriched_list.append(resp)
        return enriched_list

    async def get_supplier(self, supplier_id: str) -> SupplierResponse:
        s = await self._get_supplier(supplier_id)
        pty_stmt = (
            select(Party)
            .options(selectinload(Party.supplier_profile))
            .where(
                Party.company_id == self.tenant.company_id,
                Party.is_deleted == False,
                or_(
                    Party.party_code == s.code,
                    Party.id == s.id,
                    Party.identity_code == s.identity_code if s.identity_code else False,
                ),
            )
        )
        pty_res = await self.db.execute(pty_stmt)
        matched_p = pty_res.scalars().first()
        sp = getattr(matched_p, "supplier_profile", None) if matched_p else None
        meta_comm = ((getattr(matched_p, "metadata_json", None) or {}).get("commercial_terms", {})) if matched_p else {}

        pt_days = getattr(sp, "payment_terms_days", 120) if sp else 120
        payment_terms = meta_comm.get("payment_terms") or (f"{pt_days} Days" if pt_days else "120 Days")
        freight_terms = meta_comm.get("freight_terms") or "Paid by Supplier"
        delivery_terms = meta_comm.get("delivery_terms") or ("Ex-Factory" if any(w in (freight_terms or "").lower() for w in ["buyer", "to-pay", "to pay"]) else "Door Delivery")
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

    # ──────────────────────────────────────────────────────────────
    # Purchase Order
    # ──────────────────────────────────────────────────────────────

    @staticmethod
    def _enforce_strict_item_master_line(item: Any, line_no: int) -> None:
        """Block inline provisional items or custom extra specs in POs when Item Master lockdown is active."""
        if getattr(item, "is_new_article", False):
            raise HTTPException(
                status_code=422,
                detail={
                    "code": "SMRITI-PO-ITEM-MASTER-ONLY",
                    "title": "Item Master Setup Required",
                    "explanation": (
                        f"Line {line_no}: Only articles, colors, and sizes already set up in Item Master "
                        "can be used in a Purchase Order."
                    ),
                    "suggested_action": (
                        "Create the article, color, and size variants in Item Master first, "
                        "then select the existing variants on the Purchase Order."
                    ),
                    "line_no": line_no,
                },
            )

    @staticmethod
    def _coerce_iso_date(raw_val: Any) -> Optional[date]:
        """Parse an explicit date/datetime/string value into a calendar date."""
        if raw_val is None:
            return None
        if isinstance(raw_val, datetime):
            return raw_val.date()
        if isinstance(raw_val, date):
            return raw_val
        s = str(raw_val).strip()
        if not s:
            return None
        for fmt in ("%Y-%m-%d",):
            try:
                return datetime.strptime(s[:10], fmt).date()
            except ValueError:
                pass
        try:
            return datetime.fromisoformat(s.replace("Z", "+00:00")).date()
        except ValueError as exc:
            raise HTTPException(
                status_code=422,
                detail={
                    "code": "SMRITI-PO-INVALID-DATE",
                    "title": "Invalid Purchase Order Date",
                    "explanation": f"Purchase Order date '{s}' is not a valid calendar date.",
                    "suggested_action": "Use YYYY-MM-DD format with today's current date.",
                },
            ) from exc

    @classmethod
    def _resolve_and_validate_po_order_date(
        cls,
        req: Any,
        *,
        allow_backdated_po: bool,
        existing_order_date: Optional[date] = None,
    ) -> date:
        """Enforce today's IST date unless SMRITI.PURCHASE.ORDER.ALLOW_BACKDATED_PO is enabled."""
        today_ist = datetime.now(ZoneInfo("Asia/Kolkata")).date()
        req_snaps = getattr(req, "rule_snapshots", None) or {}
        raw_req_date = getattr(req, "order_date", None)
        if raw_req_date is None and isinstance(req_snaps, dict):
            raw_req_date = req_snaps.get("order_date")
        parsed_date = cls._coerce_iso_date(raw_req_date)

        if not allow_backdated_po:
            if parsed_date is not None:
                if existing_order_date is not None and parsed_date == existing_order_date:
                    return existing_order_date
                if parsed_date < today_ist:
                    raise HTTPException(
                        status_code=422,
                        detail={
                            "code": "SMRITI-PO-BACKDATED-NOT-ALLOWED",
                            "title": "Backdated Purchase Order Not Allowed",
                            "explanation": (
                                f"Backdated Purchase Order date ({parsed_date.isoformat()}) is blocked by policy. "
                                f"Purchase Order date must always be today's current date ({today_ist.isoformat()})."
                            ),
                            "suggested_action": (
                                "Use today's current date or ask an administrator to enable "
                                "Backdated Purchase Orders in System Parameters."
                            ),
                            "order_date": parsed_date.isoformat(),
                            "expected_date": today_ist.isoformat(),
                        },
                    )
                if parsed_date > today_ist:
                    raise HTTPException(
                        status_code=422,
                        detail={
                            "code": "SMRITI-PO-DATE-MUST-BE-TODAY",
                            "title": "Purchase Order Date Must Be Today",
                            "explanation": (
                                f"Purchase Order date ({parsed_date.isoformat()}) must match today's current date "
                                f"({today_ist.isoformat()})."
                            ),
                            "suggested_action": (
                                "Use today's current date or ask an administrator to enable "
                                "custom Purchase Order dates in System Parameters."
                            ),
                            "order_date": parsed_date.isoformat(),
                            "expected_date": today_ist.isoformat(),
                        },
                    )
                return parsed_date
            return existing_order_date if existing_order_date is not None else today_ist

        return parsed_date or existing_order_date or today_ist

    async def create_purchase_order(
        self,
        req: PurchaseOrderCreate,
        *,
        strict_item_master_only: bool = True,
        cost_tax_mode: str = "EXCLUSIVE",
        allow_backdated_po: bool = False,
    ) -> PurchaseOrder:
        # Validate supplier belongs to tenant
        supplier = await self._get_supplier(req.supplier_id)
        warehouse_id = (
            await self._validate_receiving_warehouse(req.warehouse_id)
            if req.warehouse_id
            else None
        )

        if not req.items:
            raise HTTPException(
                status_code=400,
                detail="A purchase order must contain at least one item.",
            )

        if strict_item_master_only:
            for idx, item in enumerate(req.items):
                self._enforce_strict_item_master_line(item, idx + 1)

        resolved_order_date = self._resolve_and_validate_po_order_date(
            req, allow_backdated_po=allow_backdated_po
        )

        # ── Prevent duplicate order_no for this company (HREP-compliant 409) ──
        if req.order_no:
            existing_stmt = select(PurchaseOrder).where(
                PurchaseOrder.order_no == req.order_no.strip(),
                PurchaseOrder.company_id == self.tenant.company_id,
                PurchaseOrder.is_deleted == False,
            )
            existing_res = await self.db.execute(existing_stmt)
            if existing_res.scalars().first():
                req_pfx = "PO"
                if "-" in req.order_no:
                    req_pfx = req.order_no.split("-")[0]
                elif "/" in req.order_no:
                    req_pfx = req.order_no.split("/")[0]
                next_info = await self.get_next_order_number(prefix=req_pfx)
                sug_no = next_info.get("suggested_order_no") or next_info.get("next_order_no")
                raise HTTPException(
                    status_code=409,
                    detail={
                        "code": "DUPLICATE_ORDER_NO",
                        "message": (
                            f"A purchase order with number '{req.order_no.strip()}' already exists. "
                            f"Please use suggested number '{sug_no}' or retrieve the existing order."
                        ),
                        "duplicate_order_no": req.order_no.strip(),
                        "suggested_number": sug_no,
                        "suggested_order_no": sug_no,
                        "next_order_no": next_info.get("next_order_no"),
                    },
                )

        eff_branch_id = await self.get_effective_branch_id()
        tech_id, identity_code = await IdentityEngine.allocate_internal(
            session=self.db,
            entity_type="PURCHASE_ORDER",
            tenant_id=getattr(self.tenant, "tenant_id", None) or self.tenant.company_id,
            company_id=self.tenant.company_id,
            branch_id=eff_branch_id,
            purpose="ENTITY_CREATION",
        )
        po_id = tech_id

        subtotal  = Decimal("0.00")
        tax_total = Decimal("0.00")
        item_rows = []

        from .cost_engine import CostManagementEngine
        from .product_resolution_service import ProductResolutionService
        from ..schemas.product_resolution import TransactionLineItemInput

        cost_excludes_gst = str(cost_tax_mode or "EXCLUSIVE").strip().upper() != "INCLUSIVE"

        for idx, item in enumerate(req.items):
            line_no = idx + 1
            if strict_item_master_only:
                self._enforce_strict_item_master_line(item, line_no)
            if item.is_new_article:
                provisional = self._build_provisional_po_item(item, po_id, eff_branch_id, line_no)
                item_rows.append(provisional)
                subtotal += provisional.cost_price * provisional.quantity
                tax_total += provisional.tax_amount
                continue
            clean_item_code = (item.code or "").strip()
            clean_prod_id = (item.product_id or "").strip()

            clean_barcode = (getattr(item, "barcode", None) or "").strip()
            line_input = TransactionLineItemInput(
                line_no=line_no,
                product_id=clean_prod_id or None,
                variant_id=getattr(item, "variant_id", None) or None,
                code=clean_item_code or None,
                sku=clean_item_code or None,
                barcode=clean_barcode or None,
                quantity=item.quantity,
            )
            res = await ProductResolutionService.validate_line(
                session=self.db,
                company_id=self.tenant.company_id,
                line=line_input,
                allow_inactive=False,
            )
            if not res.success:
                err = res.error_detail
                status_code = 404 if res.code == "PRODUCT_NOT_FOUND" else 400
                ident_val = clean_item_code or clean_prod_id
                raise HTTPException(
                    status_code=status_code,
                    detail={
                        "code": res.code or "PRODUCT_NOT_FOUND",
                        "title": err.title if err else "Product Not Found",
                        "explanation": err.explanation if err else f"Product '{ident_val}' was not found in Product List.",
                        "suggested_action": err.suggested_action if err else "Please add the product to Product List before continuing.",
                        "identifier": ident_val,
                        "line_no": line_no,
                    },
                )

            # Ensure we have a persistent Product row reference for transactional foreign keys
            product = await self.db.get(Product, res.product_id) if res.product_id else None
            if not product:
                p_stmt = select(Product).where(
                    (Product.id == res.product_id) | (Product.code == res.sku) | (Product.item_id == res.item_id),
                    Product.is_deleted == False,
                )
                if self.tenant.company_id:
                    p_stmt = p_stmt.where((Product.company_id == self.tenant.company_id) | (Product.company_id.is_(None)))
                product = (await self.db.execute(p_stmt)).scalars().first()

            linked_product_variant_id = getattr(product, "item_variant_id", None) if product else None
            if not product and res.item_id:
                # Synchronize legacy Product bridge record linked directly to canonical item_id
                bc_val = (res.barcode or "").strip() or None
                var_suffix = f"_{res.variant_id[-8:]}" if res.variant_id else f"_{res.item_id[-6:]}"
                product = Product(
                    id=f"prd_{res.item_id[:20]}{var_suffix}",
                    item_id=res.item_id,
                    item_variant_id=res.variant_id,
                    code=res.sku or clean_item_code or f"SKU{var_suffix}",
                    name=res.name or item.name or clean_item_code or "Product",
                    category=res.category or "GENERAL",
                    barcode=bc_val,
                    hsn_code=res.hsn_code or "6109",
                    company_id=self.tenant.company_id,
                    branch_id=eff_branch_id,
                    price=res.selling_price,
                    cost_price=Decimal(str(item.cost_price or 0.00)),
                    stock=0,
                    reserved_stock=Decimal("0.0000"),
                )
                self.db.add(product)
                await self.db.flush()

            if not product:
                ident_val = clean_item_code or clean_prod_id
                raise HTTPException(
                    status_code=404,
                    detail={
                        "code": "PRODUCT_NOT_FOUND",
                        "title": "Product Not Found",
                        "explanation": f"Product '{ident_val}' was not found in Product List.",
                        "suggested_action": "Please add the product to Product List before continuing.",
                        "identifier": ident_val,
                        "line_no": line_no,
                    },
                )

            norm_unit_cost, line_sub, tax_amt, line_tot = CostManagementEngine.compute_line_cost_totals(
                item.cost_price,
                item.quantity,
                item.gst_rate,
                cost_excludes_gst=cost_excludes_gst,
            )
            subtotal  += line_sub
            tax_total += tax_amt

            # Resolve variant_id with strict ambiguity guard (ADR-001 / R-01)
            po_variant_id = (
                getattr(item, "variant_id", None)
                or linked_product_variant_id
            )
            canonical_item_id = getattr(product, "item_id", None) or res.item_id
            if not po_variant_id and canonical_item_id:
                var_q = select(ItemVariant).where(
                    ItemVariant.item_id == canonical_item_id,
                    ItemVariant.company_id == self.tenant.company_id,
                    ItemVariant.is_active == True,
                    ItemVariant.is_deleted == False,
                )
                active_vars = (await self.db.execute(var_q)).scalars().all()
                matched_var = next(
                    (v for v in active_vars if clean_item_code and v.variant_sku == clean_item_code),
                    None,
                )
                if matched_var:
                    po_variant_id = matched_var.id
                elif len(active_vars) == 1:
                    po_variant_id = active_vars[0].id
                elif len(active_vars) > 1:
                    raise HTTPException(
                        status_code=400,
                        detail={
                            "code": "AMBIGUOUS_ITEM_VARIANT",
                            "title": "Ambiguous Item Variant",
                            "explanation": (
                                f"Item '{product.code or clean_item_code}' has {len(active_vars)} active variants. "
                                "A specific variant_id must be provided; silent variant inference is prohibited."
                            ),
                            "suggested_action": "Select the specific variant (Size/Color) to include in this purchase order.",
                            "line_no": line_no,
                            "available_variants": [{"id": v.id, "sku": v.variant_sku} for v in active_vars],
                        },
                    )
                else:
                    po_variant_id = res.variant_id
            elif not po_variant_id:
                po_variant_id = res.variant_id

            item_rows.append(PurchaseOrderItem(
                id=IdentityEngine.generate_technical_id(),
                uuid=IdentityEngine.generate_technical_id(),
                order_id=po_id,
                product_id=product.id,
                item_id=getattr(product, "item_id", None),
                variant_id=po_variant_id,
                code=product.code or item.code,
                name=product.name or item.name,
                quantity=item.quantity,
                cost_price=norm_unit_cost,
                gst_rate=item.gst_rate,
                tax_amount=tax_amt,
                line_total=line_tot,
                company_id=self.tenant.company_id,
                branch_id=eff_branch_id,
            ))

        # ── Normalize and guard status server-side ──────────────────────────
        # Clients may send DRAFT (or omit). CONFIRMED may only be set via the
        # /confirm endpoint, never by the create payload directly.
        _ALLOWED_CREATE_STATUSES = {"DRAFT", "SUBMITTED", "CONFIRMED"}
        raw_status = str(req.status or "DRAFT").strip().upper()
        if raw_status not in _ALLOWED_CREATE_STATUSES:
            raw_status = "DRAFT"
        # For safety: only MANAGER/SYSADMIN can create as CONFIRMED via payload.
        # DRAFT is the safe default for all create operations.
        po_status = raw_status if raw_status == "DRAFT" else "DRAFT"

        rule_snaps = dict(getattr(req, "rule_snapshots", {}) or {})
        rule_snaps["order_date"] = resolved_order_date.isoformat()
        rule_snaps.setdefault("cost_tax_mode", cost_tax_mode)
        rule_snaps.setdefault("cost_price_excludes_gst", cost_excludes_gst)
        if getattr(req, "commercial_terms", None):
            rule_snaps["commercial_terms"] = req.commercial_terms

        if req.order_no and req.order_no.strip():
            assigned_order_no = req.order_no.strip()
        else:
            po_seq_info = await self.get_next_order_number("PO")
            assigned_order_no = po_seq_info["next_order_no"]

        order = PurchaseOrder(
            id=po_id,
            identity_code=identity_code,
            order_no=assigned_order_no,
            supplier_id=supplier.id,
            warehouse_id=warehouse_id,
            status=po_status,
            notes=req.notes,
            rule_snapshots=rule_snaps,
            subtotal=subtotal.quantize(Decimal("0.01")),
            tax_total=tax_total.quantize(Decimal("0.01")),
            grand_total=(subtotal + tax_total).quantize(Decimal("0.01")),
            company_id=self.tenant.company_id,
            branch_id=eff_branch_id,
        )
        self.db.add(order)
        self.db.add_all(item_rows)
        try:
            await self.db.commit()
        except IntegrityError as e:
            await self.db.rollback()
            logger.error(f"[PO INTEGRITY ERROR] {e} | orig: {getattr(e, 'orig', e)}")
            err_str = str(getattr(e, "orig", e)).lower()
            # Human-readable constraint translation (SMRITI HREP policy)
            if "uq_purchase_orders_order_no_company" in err_str or "purchase_orders_order_no_key" in err_str or ("order_no" in err_str and "unique" in err_str):
                req_pfx = "PO"
                if req.order_no:
                    if "-" in req.order_no:
                        req_pfx = req.order_no.split("-")[0]
                    elif "/" in req.order_no:
                        req_pfx = req.order_no.split("/")[0]
                next_info = await self.get_next_order_number(prefix=req_pfx)
                sug_no = next_info.get("suggested_order_no") or next_info.get("next_order_no")
                raise HTTPException(
                    status_code=409,
                    detail={
                        "code": "DUPLICATE_ORDER_NO",
                        "message": (
                            f"A purchase order with number '{req.order_no}' already exists. "
                            f"Please use suggested number '{sug_no}' or retrieve the existing order."
                        ),
                        "duplicate_order_no": req.order_no,
                        "suggested_number": sug_no,
                        "suggested_order_no": sug_no,
                        "next_order_no": next_info.get("next_order_no"),
                    },
                )
            elif "uq_purchase_orders_identity_code" in err_str or ("identity_code" in err_str and "unique" in err_str):
                raise HTTPException(
                    status_code=409,
                    detail="An internal identity code conflict occurred. Please try again.",
                )
            elif "foreign key" in err_str or "fk" in err_str:
                raise HTTPException(
                    status_code=400,
                    detail="One or more referenced records (product, supplier, or branch) could not be found. Please verify your selections and try again.",
                )
            else:
                raise HTTPException(
                    status_code=400,
                    detail="The purchase order could not be saved due to a data conflict. Please check your entries and try again.",
                )
        await self.db.refresh(order)
        order.items = item_rows          # attach items for response serialisation
        return order

    async def list_purchase_orders(
        self,
        pending_only: bool = False,
        supplier_id: Optional[str] = None,
        status: Optional[str] = None,
    ) -> list[PurchaseOrder]:
        """
        List purchase orders for the tenant.
        Phase B: status filter — pass a single status value (e.g. 'DRAFT',
        'SUBMITTED', 'CONFIRMED') or None for all.
        """
        stmt = select(PurchaseOrder).where(
            PurchaseOrder.company_id == self.tenant.company_id,
            PurchaseOrder.is_deleted == False,
        )
        if supplier_id:
            supplier_ids = await self._resolve_supplier_aliases(supplier_id)
            stmt = stmt.where(PurchaseOrder.supplier_id.in_(supplier_ids))
        if status:
            # Normalise to uppercase; support comma-separated multi-status
            statuses = [s.strip().upper() for s in status.split(",") if s.strip()]
            if statuses:
                stmt = stmt.where(PurchaseOrder.status.in_(statuses))
        elif pending_only:
            stmt = stmt.where(
                ~PurchaseOrder.status.in_(["RECEIVED", "COMPLETED", "CANCELLED", "Received", "Completed", "Cancelled", "DRAFT", "Draft"])
            )
        if self.tenant.branch_id:
            stmt = stmt.where(self._branch_filter(PurchaseOrder.branch_id))
        stmt = stmt.order_by(PurchaseOrder.created_at.desc())
        res = await self.db.execute(stmt)
        return res.scalars().all()

    @staticmethod
    def get_financial_year(target_date: Optional[Any] = None) -> str:
        """
        Return the Indian Financial Year (FY) string (e.g. '26-27' for FY 2026-2027).
        Indian FY runs from April 1 to March 31.
        """
        from datetime import date as dt_date, datetime as dt_datetime
        d = target_date or dt_date.today()
        if isinstance(d, dt_datetime):
            d = d.date()
        elif isinstance(d, str):
            try:
                d = dt_datetime.strptime(d[:10], "%Y-%m-%d").date()
            except Exception:
                d = dt_date.today()
        if d.month >= 4:
            return f"{str(d.year)[2:]}-{str(d.year + 1)[2:]}"
        else:
            return f"{str(d.year - 1)[2:]}-{str(d.year)[2:]}"

    async def get_next_order_number(self, prefix: Optional[str] = None, order_date: Optional[Any] = None) -> dict:
        """
        Return the next available sequential order number for the given prefix
        and company based on Financial Year + Running Number, with collision prevention.
        Canonical Format: {PREFIX}/{FINANCIAL_YEAR}/{RUNNING_NUMBER:04d}
        Sequential Format: {PREFIX}-{RUNNING_NUMBER}
        """
        import re
        pfx = (prefix or "PO").strip().rstrip("/-")
        fy = self.get_financial_year(order_date)

        # Align with configured Bill Prefix / DocumentSeries Studio configuration if active
        active_ds = None
        if not prefix or prefix.strip().upper() == "PO":
            try:
                from ..models.numbering import DocumentSeries
                from .documents_engine import resolve_document_type_aliases
                from sqlalchemy import or_

                po_aliases = resolve_document_type_aliases("PURCHASE_ORDER")
                ds_stmt = select(DocumentSeries).where(
                    func.upper(DocumentSeries.document_type).in_(po_aliases),
                    DocumentSeries.is_deleted == False,
                    DocumentSeries.is_active == True,
                )
                if self.tenant.company_id:
                    ds_stmt = ds_stmt.where(
                        or_(
                            DocumentSeries.company_id == self.tenant.company_id,
                            DocumentSeries.company_code == self.tenant.company_id,
                            DocumentSeries.company_id.is_(None),
                        )
                    )
                ds_res = await self.db.execute(ds_stmt)
                candidates = list(ds_res.scalars().all())
                if candidates:
                    candidates.sort(
                        key=lambda s: (
                            0 if (getattr(s, "company_id", None) == self.tenant.company_id or getattr(s, "company_code", None) == self.tenant.company_id) else 1,
                            0 if getattr(s, "branch_id", None) == self.tenant.branch_id else 1,
                            0 if (getattr(s, "terminal_id", None) == "COMMON" or getattr(s, "is_common_across_terminals", False)) else 1,
                        )
                    )
                    active_ds = candidates[0]
                if active_ds and active_ds.prefix:
                    pfx = active_ds.prefix.strip().rstrip("/-")
            except Exception:
                pass

        stmt = select(PurchaseOrder.order_no).where(
            PurchaseOrder.company_id == self.tenant.company_id,
            PurchaseOrder.is_deleted == False,
        )
        res = await self.db.execute(stmt)
        order_nos: list[str] = [row[0] for row in res.fetchall() if row[0]]
        existing_set = set(order_nos)

        canonical_seqs: list[int] = []
        simple_seqs: list[int] = []

        # 1. Matches: PO/26-27/0001, PO-26-27-0001, PO_26-27_0001
        p_canonical = re.compile(rf"^{re.escape(pfx)}[/\-_]{re.escape(fy)}[/\-_](\d+)", re.IGNORECASE)
        # 2. Matches: PO-1, PO-15, PO/15, PO15
        p_simple = re.compile(rf"^{re.escape(pfx)}[/\-_]?(\d+)$", re.IGNORECASE)

        for no in order_nos:
            m1 = p_canonical.search(no)
            if m1:
                canonical_seqs.append(int(m1.group(1)))
            m2 = p_simple.search(no)
            if m2:
                val = int(m2.group(1))
                if val < 900000:
                    simple_seqs.append(val)

        run_len = getattr(active_ds, "running_length", None) or 4
        ds_start = getattr(active_ds, "start_number", None) or 1
        ds_curr = getattr(active_ds, "current_number", None) or 0
        ds_floor = max(ds_curr + 1, ds_start) if ds_curr > 0 else ds_start
        next_canonical = max((max(canonical_seqs) + 1) if canonical_seqs else 1, ds_floor)
        while f"{pfx}/{fy}/{next_canonical:0{run_len}d}" in existing_set:
            next_canonical += 1

        next_simple = max(simple_seqs) + 1 if simple_seqs else 1
        while (
            f"{pfx}-{next_simple}" in existing_set
            or f"{pfx}-{next_simple:03d}" in existing_set
            or f"{pfx}/{next_simple}" in existing_set
            or f"{pfx}{next_simple}" in existing_set
        ):
            next_simple += 1

        suggested_simple = f"{pfx}-{next_simple}"
        suggested_canonical = f"{pfx}/{fy}/{next_canonical:0{run_len}d}"

        return {
            "prefix": pfx,
            "financial_year": fy,
            "next_number": next_canonical,
            "next_order_no": suggested_canonical,
            "suggested_number": suggested_canonical,
            "suggested_order_no": suggested_canonical,
            "suggested_canonical": suggested_canonical,
            "suggested_simple": suggested_simple,
        }

    async def get_next_receipt_number(self, prefix: Optional[str] = None, receipt_date: Optional[Any] = None) -> dict:
        """
        Return the next available sequential GRN number for the given prefix
        and company based on Financial Year + Running Number, with collision prevention.
        Canonical Format: {PREFIX}/{FINANCIAL_YEAR}/{RUNNING_NUMBER:04d}
        Example: GRN/26-27/0001
        """
        import re
        pfx = (prefix or "GRN").strip().rstrip("/-")
        fy = self.get_financial_year(receipt_date)

        # Align with DocumentSeries Studio configuration if active
        active_ds = None
        if not prefix or prefix == "GRN":
            try:
                from ..models.numbering import DocumentSeries
                ds_stmt = select(DocumentSeries).where(
                    DocumentSeries.document_type.in_(["GOODS_RECEIPT_NOTE", "Goods Receipt", "PURCHASE_RECEIPT", "GOODS RECEIPT"]),
                    DocumentSeries.is_deleted == False,
                    DocumentSeries.is_active == True,
                )
                if self.tenant.company_id:
                    ds_stmt = ds_stmt.where(or_(DocumentSeries.company_id == self.tenant.company_id, DocumentSeries.company_id.is_(None)))
                ds_res = await self.db.execute(ds_stmt)
                active_ds = ds_res.scalars().first()
                if active_ds and active_ds.prefix:
                    pfx = active_ds.prefix.strip().rstrip("/-")
            except Exception:
                pass

        stmt = select(PurchaseReceipt.receipt_no).where(
            PurchaseReceipt.is_deleted == False,
        )
        if self.tenant.company_id:
            stmt = stmt.where(
                or_(
                    PurchaseReceipt.company_id == self.tenant.company_id,
                    PurchaseReceipt.company_id.is_(None),
                )
            )
        res = await self.db.execute(stmt)
        receipt_nos: list[str] = [row[0] for row in res.fetchall() if row[0]]
        existing_set = set(receipt_nos)

        canonical_seqs: list[int] = []
        simple_seqs: list[int] = []

        p_canonical = re.compile(rf"^{re.escape(pfx)}[/\-_]{re.escape(fy)}[/\-_](\d+)", re.IGNORECASE)
        p_simple = re.compile(rf"^{re.escape(pfx)}[/\-_]?(\d+)$", re.IGNORECASE)

        for no in receipt_nos:
            m1 = p_canonical.search(no)
            if m1:
                canonical_seqs.append(int(m1.group(1)))
            m2 = p_simple.search(no)
            if m2:
                val = int(m2.group(1))
                if val < 900000:
                    simple_seqs.append(val)

        run_len = getattr(active_ds, "running_length", None) or 4
        next_canonical = max(canonical_seqs) + 1 if canonical_seqs else 1
        while f"{pfx}/{fy}/{next_canonical:0{run_len}d}" in existing_set:
            next_canonical += 1

        next_simple = max(simple_seqs) + 1 if simple_seqs else 1
        while (
            f"{pfx}-{next_simple}" in existing_set
            or f"{pfx}-{next_simple:03d}" in existing_set
            or f"{pfx}/{next_simple}" in existing_set
            or f"{pfx}{next_simple}" in existing_set
        ):
            next_simple += 1

        suggested_simple = f"{pfx}-{next_simple}"
        suggested_canonical = f"{pfx}/{fy}/{next_canonical:0{run_len}d}"

        return {
            "prefix": pfx,
            "financial_year": fy,
            "next_number": next_canonical,
            "next_receipt_no": suggested_canonical,
            "suggested_number": suggested_canonical,
            "suggested_receipt_no": suggested_canonical,
            "suggested_order_no": suggested_canonical,
            "suggested_canonical": suggested_canonical,
            "suggested_simple": suggested_simple,
        }

    async def get_purchase_order(self, order_id: str) -> tuple[PurchaseOrder, list[PurchaseOrderItem]]:
        stmt = select(PurchaseOrder).where(
            (PurchaseOrder.id == order_id) | (PurchaseOrder.order_no == order_id) | (PurchaseOrder.identity_code == order_id),
            PurchaseOrder.company_id == self.tenant.company_id,
            PurchaseOrder.is_deleted == False,
        )
        if self.tenant.branch_id:
            stmt = stmt.where(self._branch_filter(PurchaseOrder.branch_id))
        res = await self.db.execute(stmt)
        order = res.scalars().first()
        if not order:
            raise HTTPException(status_code=404, detail="Purchase order not found.")

        items_res = await self.db.execute(
            select(PurchaseOrderItem).where(
                PurchaseOrderItem.order_id == order.id,
                PurchaseOrderItem.is_deleted == False,
            )
        )
        return order, items_res.scalars().all()

    async def assign_purchase_order_item_barcode(
        self,
        order_id: str,
        line_id: str,
        req: PurchaseOrderItemBarcodeRequest,
        assigned_by: Optional[str] = None,
        *,
        enforce_grn_only: bool = False,
    ) -> ItemBarcode:
        if enforce_grn_only:
            raise HTTPException(
                status_code=409,
                detail={
                    "code": "SMRITI-BARCODE-PRE-GRN",
                    "title": "Barcode Assignment Blocked Until GRN Posting",
                    "explanation": "Barcodes cannot be assigned when creating or approving a Purchase Order.",
                    "suggested_action": "Post the Goods Receipt Note (GRN) after goods physically arrive; barcodes are assigned only after GRN posting.",
                },
            )
        order, items = await self.get_purchase_order(order_id)
        if (order.status or "").upper() != "CONFIRMED":
            raise HTTPException(
                status_code=409,
                detail="Barcodes can be attached only after the purchase order is confirmed.",
            )

        line = next((item for item in items if item.id == line_id), None)
        if not line:
            raise HTTPException(status_code=404, detail="Purchase order line not found.")

        receipt_stmt = (
            select(PurchaseReceipt.id)
            .outerjoin(PurchaseReceiptItem, PurchaseReceiptItem.receipt_id == PurchaseReceipt.id)
            .where(
                PurchaseReceipt.company_id == self.tenant.company_id,
                PurchaseReceipt.is_deleted == False,
                (PurchaseReceiptItem.id.is_(None) | (PurchaseReceiptItem.is_deleted == False)),
                (PurchaseReceipt.order_id == order.id)
                | (PurchaseReceiptItem.purchase_order_id == order.id),
            )
            .limit(1)
        )
        if (await self.db.execute(receipt_stmt)).scalar_one_or_none():
            raise HTTPException(
                status_code=409,
                detail="Barcodes cannot be changed after receiving has started for this purchase order.",
            )

        product = await self.db.get(Product, line.product_id)
        if not product or product.company_id != self.tenant.company_id:
            raise HTTPException(status_code=404, detail="Purchase order product not found.")

        variant_id = line.variant_id or product.item_variant_id
        if not variant_id or not product.item_id:
            raise HTTPException(
                status_code=409,
                detail=(
                    "This product is not linked to a canonical item variant; "
                    "link the item before assigning a barcode."
                ),
            )

        variant_stmt = select(ItemVariant).where(
            ItemVariant.id == variant_id,
            ItemVariant.item_id == product.item_id,
            ItemVariant.company_id == self.tenant.company_id,
            ItemVariant.is_active == True,
            ItemVariant.is_deleted == False,
        )
        variant = (await self.db.execute(variant_stmt)).scalars().first()
        if not variant:
            raise HTTPException(status_code=409, detail="The purchase order line's item variant is no longer active.")

        is_internal = req.source == "INTERNAL"
        barcode = (
            f"INT{uuid.uuid4().hex.upper()}"
            if is_internal
            else (req.barcode or "").strip()
        )
        barcode_purpose = "INTERNAL" if is_internal else "RETAIL"
        from .barcode_policy import validate_barcode_value
        try:
            barcode_type = validate_barcode_value(
                "CODE128" if is_internal else req.barcode_type,
                barcode,
                purpose=barcode_purpose,
                standard="CUSTOM" if is_internal else "NONE",
            )
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc
        normalized = "".join(char for char in barcode if char.isalnum()).upper()
        primary_stmt = select(ItemBarcode).where(
            ItemBarcode.company_id == self.tenant.company_id,
            ItemBarcode.variant_id == variant.id,
            ItemBarcode.is_primary == True,
            ItemBarcode.is_deleted == False,
        )
        primary = (await self.db.execute(primary_stmt)).scalars().first()
        if primary and not is_internal and primary.barcode_normalized != normalized:
            raise HTTPException(
                status_code=409,
                detail=f"This item variant already has primary barcode '{primary.barcode}'.",
            )

        if not is_internal and product.barcode and product.barcode != product.code and product.barcode != barcode:
            raise HTTPException(
                status_code=409,
                detail="This product already has a barcode; update the existing barcode through the item master.",
            )

        barcode_stmt = select(ItemBarcode).where(
            ItemBarcode.company_id == self.tenant.company_id,
            ItemBarcode.barcode_normalized == normalized,
            ItemBarcode.is_deleted == False,
        )
        barcode_record = (await self.db.execute(barcode_stmt)).scalars().first()
        if barcode_record and (
            barcode_record.status != "UNASSIGNED"
            or barcode_record.item_id is not None
            or barcode_record.variant_id is not None
            or barcode_record.barcode_type != barcode_type
        ):
            if barcode_record.variant_id == variant.id and barcode_record.status == "ASSIGNED":
                product.barcode = barcode_record.barcode
                await self.db.commit()
                return barcode_record
            raise HTTPException(status_code=409, detail="This barcode is already registered or assigned.")

        if primary:
            barcode_record = primary
            product.barcode = primary.barcode
            await self.db.commit()
            return primary

        if barcode_record:
            previous_status = barcode_record.status
            barcode_record.item_id = variant.item_id
            barcode_record.variant_id = variant.id
            barcode_record.is_primary = True
            barcode_record.status = "ASSIGNED"
            barcode_record.barcode_purpose = barcode_purpose
            barcode_record.encoding_standard = "CUSTOM" if is_internal else "NONE"
            barcode_record.source = req.source
            barcode_record.assigned_at = date.today()
            barcode_record.assigned_by = assigned_by
            barcode_record.source_reference = order.order_no
        else:
            from ..schemas.item_master import ItemBarcodeCreateRequest
            from .item_domain_svc import BusinessLogicError, ItemDomainService

            try:
                barcode_record = await ItemDomainService.create_barcode(
                    self.db,
                    ItemBarcodeCreateRequest(
                        variant_id=variant.id,
                        barcode=barcode,
                        barcode_type=barcode_type,
                        barcode_purpose=barcode_purpose,
                        is_primary=True,
                    ),
                    company_id=self.tenant.company_id,
                    branch_id=product.branch_id,
                    commit=False,
                )
            except BusinessLogicError as exc:
                raise HTTPException(status_code=409, detail=exc.message) from exc
            previous_status = None
            barcode_record.barcode_purpose = barcode_purpose
            barcode_record.encoding_standard = "CUSTOM" if is_internal else "NONE"
            barcode_record.source = req.source
            barcode_record.source_reference = order.order_no
            barcode_record.assigned_at = date.today()
            barcode_record.assigned_by = assigned_by

        product.barcode = barcode_record.barcode
        try:
            await self.db.flush()
            self.db.add(BarcodeRegistryAudit(
                id=f"bca_{uuid.uuid4().hex[:12]}",
                company_id=self.tenant.company_id,
                branch_id=product.branch_id,
                barcode_id=barcode_record.id,
                action="ASSIGN",
                previous_status=previous_status,
                next_status="ASSIGNED",
                details_json={
                    "purchase_order_id": order.id,
                    "purchase_order_line_id": line.id,
                    "variant_id": variant.id,
                    "source": req.source.strip().upper(),
                },
                reason=req.reason,
                created_by=assigned_by,
            ))
            await self.db.commit()
        except IntegrityError as exc:
            await self.db.rollback()
            raise HTTPException(
                status_code=409,
                detail="The barcode or primary barcode was assigned concurrently; refresh and try again.",
            ) from exc
        await self.db.refresh(barcode_record)
        return barcode_record

    # ──────────────────────────────────────────────────────────────
    # Purchase Receipt (GRN)
    # ──────────────────────────────────────────────────────────────

    async def _assign_barcodes_on_grn_post(
        self,
        receipt: PurchaseReceipt,
        item_rows: list[PurchaseReceiptItem],
        req_items: list[Any],
        allocation_mode: str = "POOL_FIRST",
        assigned_by: Optional[str] = None,
    ) -> None:
        """Atomically reuse or assign primary ItemBarcode records only on GRN post."""
        from .barcode_policy import validate_barcode_value
        from .item_domain_svc import ItemDomainService
        from ..schemas.item_master import ItemBarcodeCreateRequest

        claimed_pool_ids: set[str] = set()
        for idx, item_row in enumerate(item_rows):
            if Decimal(str(item_row.quantity_received or 0)) <= Decimal("0"):
                continue

            product = await self.db.get(Product, item_row.product_id) if item_row.product_id else None
            variant_id = item_row.variant_id or (getattr(product, "item_variant_id", None) if product else None)
            item_id = item_row.item_id or (getattr(product, "item_id", None) if product else None)
            if not variant_id or not item_id:
                continue

            v_stmt = (
                select(ItemVariant)
                .where(
                    ItemVariant.id == variant_id,
                    ItemVariant.company_id == self.tenant.company_id,
                    ItemVariant.is_deleted.is_(False),
                )
                .with_for_update()
            )
            variant = (await self.db.execute(v_stmt)).scalars().first()
            if not variant:
                continue

            primary_stmt = select(ItemBarcode).where(
                ItemBarcode.company_id == self.tenant.company_id,
                ItemBarcode.variant_id == variant.id,
                ItemBarcode.is_primary.is_(True),
                ItemBarcode.is_deleted.is_(False),
            )
            existing_primary = (await self.db.execute(primary_stmt)).scalars().first()
            if existing_primary:
                item_row.barcode = existing_primary.barcode
                if product and product.barcode != existing_primary.barcode:
                    product.barcode = existing_primary.barcode
                continue

            req_item = req_items[idx] if idx < len(req_items) else None
            scanned_bc = (getattr(req_item, "barcode", None) or "").strip() if req_item else ""
            assigned_record: Optional[ItemBarcode] = None

            if scanned_bc and allocation_mode != "POOL_ONLY":
                try:
                    b_type = validate_barcode_value("EAN13" if scanned_bc.isdigit() and len(scanned_bc) == 13 else "CODE128", scanned_bc, purpose="RETAIL" if scanned_bc.isdigit() else "INTERNAL", standard="NONE" if scanned_bc.isdigit() else "CUSTOM")
                except ValueError as exc:
                    raise HTTPException(status_code=422, detail=str(exc)) from exc
                norm = "".join(c for c in scanned_bc if c.isalnum()).upper()
                dup_stmt = select(ItemBarcode).where(
                    ItemBarcode.company_id == self.tenant.company_id,
                    ItemBarcode.barcode_normalized == norm,
                    ItemBarcode.is_deleted.is_(False),
                ).with_for_update()
                dup = (await self.db.execute(dup_stmt)).scalars().first()
                if dup:
                    if dup.status == "UNASSIGNED" and dup.variant_id is None and dup.item_id is None:
                        dup.item_id = variant.item_id
                        dup.variant_id = variant.id
                        dup.is_primary = True
                        dup.status = "ASSIGNED"
                        dup.assigned_at = date.today()
                        dup.assigned_by = assigned_by or "GRN_POST"
                        dup.source_reference = receipt.receipt_no
                        assigned_record = dup
                    elif dup.variant_id == variant.id:
                        dup.is_primary = True
                        dup.status = "ASSIGNED"
                        assigned_record = dup
                    else:
                        raise HTTPException(status_code=409, detail=f"Barcode '{scanned_bc}' is already assigned to another variant.")
                else:
                    assigned_record = await ItemDomainService.create_barcode(
                        self.db,
                        ItemBarcodeCreateRequest(
                            variant_id=variant.id,
                            barcode=scanned_bc,
                            barcode_type=b_type,
                            barcode_purpose="RETAIL" if b_type in {"EAN13", "EAN8", "UPCA", "UPCE"} else "INTERNAL",
                            is_primary=True,
                        ),
                        company_id=self.tenant.company_id,
                        branch_id=self.tenant.branch_id,
                        commit=False,
                    )
                    assigned_record.encoding_standard = (
                        "NONE" if b_type in {"EAN13", "EAN8", "UPCA", "UPCE"} else "CUSTOM"
                    )
                    assigned_record.source = "SUPPLIER"
                    assigned_record.source_reference = receipt.receipt_no
                    assigned_record.assigned_at = date.today()
                    assigned_record.assigned_by = assigned_by or "GRN_POST"
            else:
                pool_stmt = (
                    select(ItemBarcode)
                    .where(
                        ItemBarcode.company_id == self.tenant.company_id,
                        ItemBarcode.status == "UNASSIGNED",
                        ItemBarcode.item_id.is_(None),
                        ItemBarcode.variant_id.is_(None),
                        ItemBarcode.is_deleted.is_(False),
                    )
                    .order_by(ItemBarcode.created_at.asc(), ItemBarcode.id.asc())
                    .with_for_update(skip_locked=True)
                )
                if claimed_pool_ids:
                    pool_stmt = pool_stmt.where(~ItemBarcode.id.in_(claimed_pool_ids))
                pool_bc = (await self.db.execute(pool_stmt.limit(1))).scalars().first()
                if pool_bc:
                    claimed_pool_ids.add(pool_bc.id)
                    pool_bc.item_id = variant.item_id
                    pool_bc.variant_id = variant.id
                    pool_bc.is_primary = True
                    pool_bc.status = "ASSIGNED"
                    pool_bc.assigned_at = date.today()
                    pool_bc.assigned_by = assigned_by or "GRN_POST"
                    pool_bc.source_reference = receipt.receipt_no
                    assigned_record = pool_bc
                elif allocation_mode == "POOL_ONLY":
                    raise HTTPException(
                        status_code=409,
                        detail={
                            "code": "SMRITI-BARCODE-POOL-EMPTY",
                            "title": "No Unassigned Barcodes Available",
                            "explanation": f"Cannot post GRN '{receipt.receipt_no}': variant '{variant.variant_sku}' has no barcode and the UNASSIGNED barcode pool is empty.",
                            "suggested_action": "Upload or register barcodes in Barcode Registry before posting the GRN.",
                        },
                    )
                else:
                    gen_code = f"INT{uuid.uuid4().hex[:13].upper()}"
                    assigned_record = await ItemDomainService.create_barcode(
                        self.db,
                        ItemBarcodeCreateRequest(
                            variant_id=variant.id,
                            barcode=gen_code,
                            barcode_type="CODE128",
                            barcode_purpose="INTERNAL",
                            is_primary=True,
                        ),
                        company_id=self.tenant.company_id,
                        branch_id=self.tenant.branch_id,
                        commit=False,
                    )
                    assigned_record.encoding_standard = "CUSTOM"
                    assigned_record.source = "INTERNAL"
                    assigned_record.source_reference = receipt.receipt_no
                    assigned_record.assigned_at = date.today()
                    assigned_record.assigned_by = assigned_by or "GRN_POST"

            if assigned_record:
                item_row.barcode = assigned_record.barcode
                if product:
                    product.barcode = assigned_record.barcode
                self.db.add(WorkflowEvent(
                    doc_type="PurchaseReceipt",
                    doc_id=receipt.id,
                    action="BARCODE_ASSIGNED_ON_GRN_POST",
                    from_status="UNASSIGNED",
                    to_status="ASSIGNED",
                    performed_by_name=assigned_by or "GRN_POST",
                    company_id=self.tenant.company_id,
                    branch_id=self.tenant.branch_id or "BR-001",
                    notes=f"Assigned barcode '{assigned_record.barcode}' to variant '{variant.variant_sku}' on GRN post '{receipt.receipt_no}'.",
                ))

    async def create_purchase_receipt(
        self,
        req: PurchaseReceiptCreate,
        *,
        assign_barcodes_on_post: bool = False,
        grn_barcode_allocation_mode: str = "POOL_FIRST",
        assigned_by: Optional[str] = None,
        cost_tax_mode: Optional[str] = None,
    ) -> PurchaseReceipt:
        await self._get_supplier(req.supplier_id)
        from .cost_engine import CostManagementEngine

        if cost_tax_mode is not None:
            grn_cost_excl_gst = str(cost_tax_mode).strip().upper() != "INCLUSIVE"
        else:
            _, grn_cost_excl_gst = await CostManagementEngine.resolve_cost_tax_mode(
                self.db,
                self.tenant.company_id,
                getattr(self.tenant, "branch_id", None),
            )

        # Pre-flight check: duplicate GRN receipt_no immutability
        if req.receipt_no and req.receipt_no.strip():
            existing_receipt_stmt = select(PurchaseReceipt).where(
                PurchaseReceipt.receipt_no == req.receipt_no.strip(),
                PurchaseReceipt.company_id == self.tenant.company_id,
                PurchaseReceipt.is_deleted == False,
            )
            existing_receipt_res = await self.db.execute(existing_receipt_stmt)
            if existing_receipt_res.scalars().first():
                raise HTTPException(
                    status_code=409,
                    detail=f"Purchase Receipt / GRN '{req.receipt_no.strip()}' has already been posted and committed. Duplicate GRN submission is prohibited.",
                )

        linked_po: Optional[PurchaseOrder] = None
        affected_purchase_orders: dict[str, PurchaseOrder] = {}
        if req.order_id:
            po_stmt = select(PurchaseOrder).where(
                (PurchaseOrder.id == req.order_id) | (PurchaseOrder.order_no == req.order_id) | (PurchaseOrder.identity_code == req.order_id),
                PurchaseOrder.company_id == self.tenant.company_id,
                PurchaseOrder.is_deleted == False,
            )
            if self.tenant.branch_id:
                po_stmt = po_stmt.where(self._branch_filter(PurchaseOrder.branch_id))
            po_res = await self.db.execute(po_stmt)
            linked_po = po_res.scalars().first()
            if not linked_po:
                raise HTTPException(
                    status_code=404,
                    detail="The linked purchase order was not found. "
                           "Please verify the order ID.",
                )
            if (linked_po.status or "").upper() in ("RECEIVED", "COMPLETED"):
                raise HTTPException(
                    status_code=409,
                    detail=f"Purchase Order '{linked_po.order_no or req.order_id}' has already been fully received and closed. Duplicate receipt against a fulfilled PO is prohibited.",
                )
            if (linked_po.status or "").upper() == "CANCELLED":
                raise HTTPException(
                    status_code=400,
                    detail=f"Purchase Order '{linked_po.order_no or req.order_id}' is cancelled and cannot be received.",
                )
            if (linked_po.status or "").upper() not in ("CONFIRMED", "PARTIALLY_RECEIVED"):
                raise HTTPException(
                    status_code=409,
                    detail=f"Purchase Order '{linked_po.order_no or req.order_id}' must be approved before stock inward is allowed.",
                )

        if not req.items:
            raise HTTPException(
                status_code=400,
                detail="A purchase receipt must contain at least one item.",
            )

        from .inventory_wms import InventoryWmsService
        from .inventory_warehouse_resolver import InventoryWarehouseResolver
        wms_service = InventoryWmsService(self.db, self.tenant)
        resolver = InventoryWarehouseResolver(self.db)
        target_warehouse_id = req.warehouse_id or (linked_po.warehouse_id if linked_po else None)
        try:
            if not target_warehouse_id:
                raise ValueError("INVENTORY_WAREHOUSE_NOT_CONFIGURED")
            wh = await resolver.resolve(
                company_id=self.tenant.company_id,
                warehouse_id=target_warehouse_id,
            )
            warehouse_id = wh.id
        except ValueError:
            raise HTTPException(
                status_code=422,
                detail={
                    "code": "SMRITI-WMS-001",
                    "title": "Receiving warehouse required or unavailable",
                    "explanation": f"Target warehouse '{target_warehouse_id or 'not selected'}' could not be resolved or is inactive for company '{self.tenant.company_id}'.",
                    "suggested_action": "Select an active receiving warehouse, or link a purchase order with a valid warehouse.",
                },
            )

        subtotal = Decimal("0.00")
        tax_total = Decimal("0.00")
        item_rows = []
        received_in_request_by_line: dict[str, Decimal] = {}

        tech_id, id_code = await IdentityEngine.allocate_internal(
            session=self.db,
            entity_type="PURCHASE_RECEIPT",
            group_code="PUR",
            company_id=self.tenant.company_id,
            branch_id=self.tenant.branch_id,
            purpose="GRN_CREATION",
        )
        receipt_id = tech_id
        if req.receipt_no and req.receipt_no.strip():
            receipt_no = req.receipt_no.strip()
        else:
            receipt_no = id_code
        identity_code = id_code

        # Register external challan/paper GRN as alias if custom number provided
        if req.receipt_no and req.receipt_no != id_code:
            try:
                await IdentityEngine.register_alias(
                    session=self.db,
                    entity_type="PURCHASE_RECEIPT",
                    entity_id=receipt_id,
                    alias_code=req.receipt_no,
                    alias_type="PHYSICAL_GRN",
                    source_system="CHALLAN",
                    canonical_identity_code=id_code,
                    company_id=self.tenant.company_id,
                    branch_id=self.tenant.branch_id,
                    notes="Supplier physical challan GRN reference",
                )
            except ValueError:
                raise HTTPException(
                    status_code=409,
                    detail=f"Purchase Receipt / GRN '{req.receipt_no.strip()}' has already been registered or committed. Duplicate GRN submission is prohibited.",
                )

        for idx, item in enumerate(req.items, start=1):
            if item.quantity_received <= Decimal("0.00"):
                raise HTTPException(
                    status_code=400,
                    detail="Quantity received must be greater than zero.",
                )
            product = await self._get_product(item.product_id)

            target_po_id = (item.purchase_order_id or item.order_id or req.order_id or "").strip()
            target_po: Optional[PurchaseOrder] = None
            target_po_line: Optional[PurchaseOrderItem] = None
            if target_po_id:
                po_stmt = select(PurchaseOrder).where(
                    (PurchaseOrder.id == target_po_id) | (PurchaseOrder.order_no == target_po_id) | (PurchaseOrder.identity_code == target_po_id),
                    PurchaseOrder.company_id == self.tenant.company_id,
                    PurchaseOrder.is_deleted == False,
                )
                if self.tenant.branch_id:
                    po_stmt = po_stmt.where(self._branch_filter(PurchaseOrder.branch_id))
                po_res = await self.db.execute(po_stmt)
                target_po = po_res.scalars().first()
                if not target_po:
                    raise HTTPException(status_code=404, detail="The linked purchase order was not found.")
                affected_purchase_orders[target_po.id] = target_po
                if target_po.supplier_id != req.supplier_id:
                    raise HTTPException(status_code=400, detail=f"Receipt supplier '{req.supplier_id}' does not match purchase order '{target_po.order_no}'.")
                if (target_po.status or "").upper() in ("RECEIVED", "COMPLETED"):
                    raise HTTPException(status_code=409, detail=f"Purchase Order '{target_po.order_no}' has already been fully received and closed.")
                if (target_po.status or "").upper() == "CANCELLED":
                    raise HTTPException(status_code=400, detail=f"Purchase Order '{target_po.order_no}' is cancelled and cannot be received.")
                if (target_po.status or "").upper() not in ("CONFIRMED", "PARTIALLY_RECEIVED"):
                    raise HTTPException(
                        status_code=409,
                        detail=f"Purchase Order '{target_po.order_no}' must be approved before stock inward is allowed.",
                    )

                canonical_variant_id = getattr(item, "variant_id", None) or getattr(product, "item_variant_id", None) or (str(product.variant_id) if getattr(product, "variant_id", None) else None)
                requested_po_line_id = (item.purchase_order_line_id or "").strip()
                if requested_po_line_id:
                    po_line_stmt = select(PurchaseOrderItem).where(
                        PurchaseOrderItem.id == requested_po_line_id,
                        PurchaseOrderItem.order_id == target_po.id,
                        PurchaseOrderItem.is_deleted == False,
                    )
                else:
                    po_line_stmt = select(PurchaseOrderItem).where(
                        PurchaseOrderItem.order_id == target_po.id,
                        PurchaseOrderItem.is_deleted == False,
                    )
                    strict_variant_matching = getattr(self.tenant, "strict_po_variant_matching", True)
                    if canonical_variant_id:
                        if strict_variant_matching:
                            po_line_stmt = po_line_stmt.where(
                                PurchaseOrderItem.variant_id == canonical_variant_id
                            )
                        else:
                            po_line_stmt = po_line_stmt.where(
                                or_(
                                    PurchaseOrderItem.variant_id == canonical_variant_id,
                                    PurchaseOrderItem.product_id == product.id,
                                )
                            )
                    else:
                        po_line_stmt = po_line_stmt.where(PurchaseOrderItem.product_id == product.id)

                po_line_res = await self.db.execute(po_line_stmt)
                matching_po_lines = po_line_res.scalars().all()
                if not matching_po_lines:
                    raise HTTPException(
                        status_code=400,
                        detail=(
                            f"Purchase order line '{requested_po_line_id}' is not present on "
                            f"purchase order '{target_po.order_no}'."
                            if requested_po_line_id
                            else f"Product '{product.code}' is not present on purchase order '{target_po.order_no}'."
                        ),
                    )
                if not requested_po_line_id and len(matching_po_lines) > 1:
                    raise HTTPException(
                        status_code=400,
                        detail=(
                            f"Product '{product.code}' appears on multiple lines of purchase order "
                            f"'{target_po.order_no}'. Select the specific purchase order line."
                        ),
                    )
                target_po_line = matching_po_lines[0]
                if (
                    target_po_line.product_id != product.id
                    or (
                        target_po_line.variant_id
                        and canonical_variant_id
                        and target_po_line.variant_id != canonical_variant_id
                    )
                ):
                    raise HTTPException(
                        status_code=400,
                        detail=f"Product '{product.code}' does not match the selected purchase order line.",
                    )

                active_receipt_filter = and_(
                    PurchaseReceiptItem.is_deleted == False,
                    PurchaseReceipt.is_deleted == False,
                    func.upper(PurchaseReceipt.status).in_(["RECEIVED", "COMPLETED"]),
                )
                exact_received_stmt = select(func.coalesce(func.sum(PurchaseReceiptItem.quantity_received), Decimal("0.00"))).select_from(PurchaseReceiptItem).join(
                    PurchaseReceipt, PurchaseReceipt.id == PurchaseReceiptItem.receipt_id
                ).where(
                    PurchaseReceiptItem.purchase_order_line_id == target_po_line.id,
                    active_receipt_filter,
                )
                exact_received = Decimal(str(
                    (await self.db.execute(exact_received_stmt)).scalar() or Decimal("0.00")
                ))

                legacy_received_stmt = select(func.coalesce(func.sum(PurchaseReceiptItem.quantity_received), Decimal("0.00"))).select_from(PurchaseReceiptItem).join(
                    PurchaseReceipt, PurchaseReceipt.id == PurchaseReceiptItem.receipt_id
                ).where(
                    PurchaseReceiptItem.purchase_order_line_id.is_(None),
                    or_(
                        PurchaseReceiptItem.purchase_order_id == target_po.id,
                        and_(
                            PurchaseReceiptItem.purchase_order_id.is_(None),
                            PurchaseReceipt.order_id == target_po.id,
                        ),
                    ),
                    active_receipt_filter,
                )
                if target_po_line.variant_id:
                    legacy_received_stmt = legacy_received_stmt.where(
                        or_(
                            PurchaseReceiptItem.variant_id == target_po_line.variant_id,
                            and_(
                                PurchaseReceiptItem.variant_id.is_(None),
                                PurchaseReceiptItem.product_id == target_po_line.product_id,
                            ),
                        )
                    )
                else:
                    legacy_received_stmt = legacy_received_stmt.where(
                        PurchaseReceiptItem.product_id == target_po_line.product_id
                    )
                legacy_received = Decimal(str(
                    (await self.db.execute(legacy_received_stmt)).scalar() or Decimal("0.00")
                ))
                already_received = (
                    exact_received
                    + legacy_received
                    + received_in_request_by_line.get(target_po_line.id, Decimal("0.00"))
                )
                remaining_allowed = max(
                    Decimal("0.00"),
                    Decimal(str(target_po_line.quantity)) - already_received,
                )
                if item.quantity_received > remaining_allowed:
                    raise HTTPException(
                        status_code=400,
                        detail=(
                            f"Receipt quantity {item.quantity_received} exceeds remaining pending quantity "
                            f"{remaining_allowed} for product '{product.code}' on purchase order '{target_po.order_no}'."
                        ),
                    )
                received_in_request_by_line[target_po_line.id] = (
                    received_in_request_by_line.get(target_po_line.id, Decimal("0.00"))
                    + item.quantity_received
                )

            norm_grn_unit_cost, grn_line_sub, tax_amt, line_tot = CostManagementEngine.compute_line_cost_totals(
                item.cost_price,
                item.quantity_received,
                item.gst_rate,
                cost_excludes_gst=grn_cost_excl_gst,
            )
            subtotal += grn_line_sub
            tax_total += tax_amt

            item_tech_id = IdentityEngine.generate_technical_id()
            batch_no = item.batch_no or f"BATCH-{receipt_no}-{idx:02d}"
            effective_batch_id = getattr(item, "batch_id", None)
            effective_loc_id = getattr(item, "warehouse_location_id", None) or getattr(item, "location_id", None)

            # Phase 2: Dual-Key Canonical Identity Resolution & Validation
            canonical_item_id = getattr(product, "item_id", None)
            grn_variant_id = (
                getattr(item, "variant_id", None)
                or (getattr(target_po_line, "variant_id", None) if target_po_line else None)
            )
            if not canonical_item_id or not grn_variant_id:
                from .product_resolution_service import ProductResolutionService
                resolved_canon = await ProductResolutionService.resolve_by_product_id(
                    session=self.db,
                    company_id=self.tenant.company_id,
                    product_id=product.id,
                )
                if resolved_canon and resolved_canon.item_id:
                    canonical_item_id = canonical_item_id or resolved_canon.item_id
                    grn_variant_id = grn_variant_id or resolved_canon.variant_id

            if not grn_variant_id:
                grn_variant_id = getattr(product, "item_variant_id", None)

            if not grn_variant_id and canonical_item_id:
                var_q = select(ItemVariant).where(
                    ItemVariant.item_id == canonical_item_id,
                    ItemVariant.company_id == self.tenant.company_id,
                    ItemVariant.is_active == True,
                    ItemVariant.is_deleted == False,
                )
                active_vars = (await self.db.execute(var_q)).scalars().all()
                matched_var = next(
                    (v for v in active_vars if v.variant_sku and (
                        (product and v.variant_sku == product.code)
                        or (product and getattr(product, "barcode", None) and v.variant_sku == product.barcode)
                    )),
                    None,
                )
                if matched_var:
                    grn_variant_id = matched_var.id
                elif len(active_vars) == 1:
                    grn_variant_id = active_vars[0].id
                elif len(active_vars) > 1:
                    raise HTTPException(
                        status_code=400,
                        detail={
                            "code": "AMBIGUOUS_ITEM_VARIANT",
                            "title": "Ambiguous Item Variant",
                            "explanation": (
                                f"Item '{product.code}' has {len(active_vars)} active variants. "
                                "A specific variant_id must be provided; silent variant inference is prohibited."
                            ),
                            "suggested_action": "Specify the exact variant_id (Size/Color) being received in the GRN.",
                            "line_no": idx,
                            "available_variants": [{"id": v.id, "sku": v.variant_sku} for v in active_vars],
                        },
                    )

            # Strict Phase 2 Gate: NO STOCK WITHOUT CANONICAL IDENTITY
            if not canonical_item_id or not grn_variant_id:
                raise HTTPException(
                    status_code=422,
                    detail={
                        "code": "UNLINKED_PRODUCT_NOT_ALLOWED",
                        "title": "Unlinked Product Prohibited",
                        "message": f"Product '{product.code}' is not linked to canonical Item Master. Stock inward via GRN is prohibited.",
                        "suggested_action": "Item/SKU/Barcode not found in Item Master. Please create the item in Item Master first.",
                    },
                )

            # Validate cross-field mismatch if caller explicitly supplied item_id or variant_id
            caller_item_id = getattr(item, "item_id", None)
            caller_variant_id = getattr(item, "variant_id", None)
            if caller_item_id and caller_item_id != canonical_item_id:
                raise HTTPException(
                    status_code=422,
                    detail={
                        "code": "PRODUCT_CANONICAL_MISMATCH",
                        "title": "Product Item Mismatch",
                        "message": f"Provided item_id '{caller_item_id}' does not match canonical item '{canonical_item_id}' for product '{product.id}'.",
                    },
                )
            if caller_variant_id and grn_variant_id and caller_variant_id != grn_variant_id:
                raise HTTPException(
                    status_code=422,
                    detail={
                        "code": "PRODUCT_CANONICAL_MISMATCH",
                        "title": "Product Variant Mismatch",
                        "message": f"Provided variant_id '{caller_variant_id}' does not match canonical variant '{grn_variant_id}' for product '{product.id}'.",
                    },
                )

            # Resolve canonical ItemBatch and ItemWarehouseLocation
            if not effective_batch_id and batch_no:
                try:
                    from .item.item_tracking_svc import ItemTrackingService
                    b_obj = await ItemTrackingService.resolve_or_create_batch(
                        session=self.db,
                        item_id=canonical_item_id,
                        variant_id=grn_variant_id,
                        batch_number=batch_no,
                        company_id=self.tenant.company_id,
                        branch_id=self.tenant.branch_id,
                        mfg_date=item.mfg_date,
                        exp_date=item.expiry_date,
                        mrp=item.mrp,
                        cost_price=norm_grn_unit_cost,
                        auto_commit=False,
                    )
                    if b_obj:
                        effective_batch_id = b_obj.id
                except HTTPException:
                    raise
                except Exception as exc:
                    logger.error(
                        f"[GRN BATCH RESOLUTION ERROR] Line {idx}: Failed to resolve or create batch '{batch_no}' "
                        f"for item '{canonical_item_id}' (company '{self.tenant.company_id}'): {exc}",
                        exc_info=True,
                    )
                    raise HTTPException(
                        status_code=422,
                        detail={
                            "code": "BATCH_RESOLUTION_FAILED",
                            "title": "Batch Tracking Resolution Failed",
                            "explanation": f"Unable to resolve or create batch '{batch_no}' for product '{product.code}'.",
                            "suggested_action": "Verify batch details and dates, or contact your system administrator.",
                            "batch_no": batch_no,
                            "error": str(exc),
                        },
                    ) from exc

            if not effective_loc_id and warehouse_id:
                try:
                    from .item.item_tracking_svc import ItemTrackingService
                    l_obj = await ItemTrackingService.resolve_or_create_warehouse_location(
                        session=self.db,
                        item_id=canonical_item_id,
                        warehouse_id=warehouse_id,
                        company_id=self.tenant.company_id,
                        branch_id=self.tenant.branch_id,
                        auto_commit=False,
                    )
                    if l_obj:
                        effective_loc_id = l_obj.id
                except HTTPException:
                    raise
                except Exception as exc:
                    logger.error(
                        f"[GRN LOCATION RESOLUTION ERROR] Line {idx}: Failed to resolve or create warehouse location "
                        f"for warehouse '{warehouse_id}' and item '{canonical_item_id}' (company '{self.tenant.company_id}'): {exc}",
                        exc_info=True,
                    )
                    raise HTTPException(
                        status_code=422,
                        detail={
                            "code": "WAREHOUSE_LOCATION_RESOLUTION_FAILED",
                            "title": "Warehouse Location Resolution Failed",
                            "explanation": f"Unable to resolve or create warehouse location for warehouse '{warehouse_id}' and product '{product.code}'.",
                            "suggested_action": "Verify warehouse assignment or contact your system administrator.",
                            "warehouse_id": warehouse_id,
                            "error": str(exc),
                        },
                    ) from exc

            item_rows.append(PurchaseReceiptItem(
                id=item_tech_id,
                uuid=item_tech_id,
                receipt_id=receipt_id,
                product_id=item.product_id,
                item_id=canonical_item_id,
                variant_id=grn_variant_id,
                purchase_order_id=target_po.id if target_po else None,
                purchase_order_no=target_po.order_no if target_po else None,
                purchase_order_line_id=target_po_line.id if target_po_line else None,
                code=item.code,
                name=item.name,
                batch_no=batch_no,
                batch_id=effective_batch_id,
                warehouse_location_id=effective_loc_id,
                mfg_date=item.mfg_date,
                expiry_date=item.expiry_date,
                mrp=item.mrp,
                quantity_ordered=item.quantity_ordered,
                quantity_received=item.quantity_received,
                quantity_damaged=item.quantity_damaged or Decimal("0.00"),
                cost_price=norm_grn_unit_cost,
                gst_rate=item.gst_rate,
                tax_amount=tax_amt,
                line_total=line_tot,
                company_id=self.tenant.company_id,
                branch_id=self.tenant.branch_id,
            ))

        grand_total = (subtotal + tax_total).quantize(Decimal("0.01"))

        # Build logistics & landed cost notes if transport details provided
        transport_parts = []
        if req.transporter_name:
            transport_parts.append(f"Transporter: {req.transporter_name}")
        if req.lr_number:
            transport_parts.append(f"LR: {req.lr_number}")
        if req.lr_date:
            transport_parts.append(f"Date: {req.lr_date}")
        if req.vehicle_number:
            transport_parts.append(f"Vehicle: {req.vehicle_number}")

        eff_delivery_terms = req.delivery_terms
        eff_freight_terms = req.freight_terms
        if linked_po:
            comm = getattr(linked_po, "commercial_terms", None)
            if isinstance(comm, dict):
                if not eff_delivery_terms:
                    eff_delivery_terms = comm.get("delivery_terms")
                if not eff_freight_terms:
                    eff_freight_terms = comm.get("freight_terms")
            if not eff_delivery_terms and linked_po.notes:
                del_m = re.search(r"delivery:\s*([^,|\]]+)", linked_po.notes, re.IGNORECASE)
                if del_m:
                    eff_delivery_terms = del_m.group(1).strip()
            if not eff_freight_terms and linked_po.notes:
                fr_m = re.search(r"freight:\s*([^,|\]]+)", linked_po.notes, re.IGNORECASE)
                if fr_m:
                    eff_freight_terms = fr_m.group(1).strip()

        if eff_delivery_terms:
            transport_parts.append(f"Delivery: {eff_delivery_terms}")
        if eff_freight_terms:
            transport_parts.append(f"Freight Terms: {eff_freight_terms}")

        if req.freight_amount and req.freight_amount > Decimal("0.00"):
            transport_parts.append(f"Freight: Rs. {req.freight_amount}")
        if req.handling_amount and req.handling_amount > Decimal("0.00"):
            transport_parts.append(f"Handling: Rs. {req.handling_amount}")
        if req.insurance_amount and req.insurance_amount > Decimal("0.00"):
            transport_parts.append(f"Insurance: Rs. {req.insurance_amount}")
        if req.pkg_forward_amount and req.pkg_forward_amount > Decimal("0.00"):
            transport_parts.append(f"P&F: Rs. {req.pkg_forward_amount}")

        combined_notes = req.notes or ""
        if transport_parts:
            transport_str = f"[LOGISTICS & LANDED COST: {', '.join(transport_parts)}]"
            combined_notes = f"{combined_notes} | {transport_str}" if combined_notes else transport_str
        if getattr(req, "attachments", None):
            import json
            import base64
            raw_json = json.dumps(req.attachments)
            b64 = base64.b64encode(raw_json.encode("utf-8")).decode("ascii")
            att_str = f"[ATTACHMENTS_METADATA_B64:{b64}]"
            combined_notes = f"{combined_notes} | {att_str}" if combined_notes else att_str

        receipt = PurchaseReceipt(
            id=receipt_id,
            uuid=receipt_id,
            receipt_no=receipt_no,
            identity_code=identity_code,
            supplier_id=req.supplier_id,
            warehouse_id=warehouse_id,
            order_id=linked_po.id if linked_po else req.order_id,
            status="RECEIVED",
            notes=combined_notes or None,
            subtotal=subtotal.quantize(Decimal("0.01")),
            tax_total=tax_total.quantize(Decimal("0.01")),
            grand_total=grand_total,
            company_id=self.tenant.company_id,
            branch_id=self.tenant.branch_id,
        )
        self.db.add(receipt)
        self.db.add_all(item_rows)

        if assign_barcodes_on_post:
            await self._assign_barcodes_on_grn_post(
                receipt=receipt,
                item_rows=item_rows,
                req_items=list(req.items),
                allocation_mode=grn_barcode_allocation_mode,
                assigned_by=assigned_by,
            )

        # Inward Landed Cost & Multi-Component Allocation Engine
        from .landed_cost import LandedCostAllocationEngine
        from ..schemas.inward_cost import InwardCostComponentCreate

        effective_components: list[InwardCostComponentCreate] = []
        if req.cost_components:
            effective_components = list(req.cost_components)
        else:
            if req.freight_amount and req.freight_amount > Decimal("0.00"):
                effective_components.append(InwardCostComponentCreate(
                    component_type="FREIGHT",
                    amount=req.freight_amount,
                    allocation_method=req.allocation_method or "VALUE",
                    transporter_name=req.transporter_name,
                    document_no=req.lr_number,
                    document_date=req.lr_date,
                    vehicle_no=req.vehicle_number,
                    itc_eligible=True,
                    is_capitalizable=True,
                ))
            if req.handling_amount and req.handling_amount > Decimal("0.00"):
                effective_components.append(InwardCostComponentCreate(
                    component_type="HANDLING",
                    amount=req.handling_amount,
                    allocation_method="QUANTITY",
                    itc_eligible=True,
                    is_capitalizable=True,
                ))
            if req.insurance_amount and req.insurance_amount > Decimal("0.00"):
                effective_components.append(InwardCostComponentCreate(
                    component_type="INSURANCE",
                    amount=req.insurance_amount,
                    allocation_method="VALUE",
                    itc_eligible=True,
                    is_capitalizable=True,
                ))
            if req.pkg_forward_amount and req.pkg_forward_amount > Decimal("0.00"):
                effective_components.append(InwardCostComponentCreate(
                    component_type="PACKING_FORWARDING",
                    amount=req.pkg_forward_amount,
                    allocation_method="VALUE",
                    itc_eligible=True,
                    is_capitalizable=True,
                ))

        if effective_components:
            await LandedCostAllocationEngine.allocate_and_persist_components_async(
                db=self.db,
                receipt=receipt,
                item_rows=item_rows,
                components_in=effective_components,
                company_id=self.tenant.company_id,
                branch_id=self.tenant.branch_id,
                user_id=getattr(self.tenant, "user_id", None),
            )

        # Inward into WMS Batch Stock atomically with true calculated landed cost
        from ..models.profitability import ProductCostValuation
        for item_row in item_rows:
            landed = getattr(item_row, "landed_cost", None)
            effective_unit_cost = (
                Decimal(str(landed))
                if landed is not None and Decimal(str(landed)) > Decimal("0.00")
                else item_row.cost_price
            )

            await wms_service.atomic_mutate_batch_stock(
                product_id=item_row.product_id,
                warehouse_id=warehouse_id,
                batch_no=item_row.batch_no,
                qty_delta=Decimal(str(item_row.quantity_received)),
                movement_type="INWARD_GRN",
                mfg_date=item_row.mfg_date,
                expiry_date=item_row.expiry_date,
                mrp=item_row.mrp,
                purchase_rate=item_row.cost_price,
                unit_cost=effective_unit_cost,
                reference_doc_type="Purchase Receipt",
                reference_doc_id=receipt_id,
                remarks=f"Inward GRN receipt {receipt_no} from supplier {req.supplier_id}",
                batch_id=item_row.batch_id,
                location_id=item_row.warehouse_location_id,
                item_id=item_row.item_id,
                variant_id=item_row.variant_id,
            )

        # Flush receipt and items so CostManagementEngine can authoritatively calculate multi-valuation and rolling WAC
        await self.db.flush()

        from .cost_engine import CostManagementEngine
        await CostManagementEngine.process_inward_valuation(
            session=self.db,
            company_id=self.tenant.company_id,
            receipt_id=receipt_id,
            branch_id=self.tenant.branch_id,
        )


        supplier = await self._get_supplier(req.supplier_id)
        curr_outstanding = Decimal(str(supplier.outstanding)) if supplier.outstanding is not None else Decimal("0.00")
        supplier.outstanding = (curr_outstanding + grand_total).quantize(Decimal("0.01"))
        supplier.modified_at = datetime.now(timezone.utc)

        for affected_po in affected_purchase_orders.values():
            await self._sync_purchase_order_receipt_status(affected_po)

        # Record Transactional Outbox event atomically within same DB transaction
        from .outbox_service import OutboxService
        await OutboxService.record_event(
            session=self.db,
            target_channel="PSV_QUEUE",
            payload={
                "action": "PURCHASE_RECEIPT_COMPLETED",
                "receipt_no": receipt.receipt_no,
                "supplier_id": receipt.supplier_id,
                "grand_total": str(receipt.grand_total),
                "company_code": self.tenant.company_id
            },
            causation_id=receipt.receipt_no
        )

        try:
            await self.db.commit()
        except IntegrityError:
            await self.db.rollback()
            raise HTTPException(
                status_code=409,
                detail="A purchase receipt with this receipt number already exists.",
            )
        await self.db.refresh(receipt)
        return receipt

    async def list_purchase_receipts(self) -> list[PurchaseReceipt]:
        stmt = (
            select(PurchaseReceipt)
            .options(
                selectinload(PurchaseReceipt.items),
                selectinload(PurchaseReceipt.cost_components),
            )
            .where(
                PurchaseReceipt.is_deleted == False,
            )
            .order_by(PurchaseReceipt.created_at.desc())
        )
        if self.tenant.company_id:
            stmt = stmt.where(
                or_(
                    PurchaseReceipt.company_id == self.tenant.company_id,
                    PurchaseReceipt.company_id.is_(None),
                )
            )
        if self.tenant.branch_id:
            stmt = stmt.where(self._branch_filter(PurchaseReceipt.branch_id))
        res = await self.db.execute(stmt)
        return list(res.scalars().all())

    async def get_purchase_receipt(
        self, receipt_id: str
    ) -> tuple[PurchaseReceipt, list[PurchaseReceiptItem]]:
        stmt = (
            select(PurchaseReceipt)
            .options(
                selectinload(PurchaseReceipt.items),
                selectinload(PurchaseReceipt.cost_components),
            )
            .where(
                PurchaseReceipt.id == receipt_id,
                PurchaseReceipt.is_deleted == False,
            )
        )
        if self.tenant.company_id:
            stmt = stmt.where(
                or_(
                    PurchaseReceipt.company_id == self.tenant.company_id,
                    PurchaseReceipt.company_id.is_(None),
                )
            )
        if self.tenant.branch_id:
            stmt = stmt.where(self._branch_filter(PurchaseReceipt.branch_id))
        res = await self.db.execute(stmt)
        receipt = res.scalars().first()
        if not receipt:
            raise HTTPException(status_code=404, detail="Purchase receipt not found.")

        return receipt, list(receipt.items or [])

    async def update_purchase_receipt(
        self, receipt_id: str, req: Any
    ) -> tuple[PurchaseReceipt, list[PurchaseReceiptItem]]:
        """Update existing purchase receipt notes, transport or attachments."""
        receipt, items = await self.get_purchase_receipt(receipt_id)
        import json
        import re

        current_notes = receipt.notes or ""
        if getattr(req, "notes", None) is not None:
            current_notes = req.notes or ""

        if getattr(req, "attachments", None) is not None:
            import base64
            cleaned = re.sub(r'\[ATTACHMENTS_METADATA_B64:[A-Za-z0-9+/=]+\]', '', current_notes)
            cleaned = re.sub(r'\[ATTACHMENTS_METADATA:\[.*?\]\]', '', cleaned)
            cleaned = cleaned.strip(' |').strip()
            if req.attachments:
                raw_json = json.dumps(req.attachments)
                b64 = base64.b64encode(raw_json.encode("utf-8")).decode("ascii")
                att_str = f"[ATTACHMENTS_METADATA_B64:{b64}]"
                current_notes = f"{cleaned} | {att_str}" if cleaned else att_str
            else:
                current_notes = cleaned

        receipt.notes = current_notes or None
        await self.db.commit()
        await self.db.refresh(receipt)
        return receipt, items

    # ──────────────────────────────────────────────────────────────
    # Reorder Suggestion logic
    # ──────────────────────────────────────────────────────────────

    async def list_reorder_suggestions(self, supplier_id: Optional[str] = None) -> list[dict]:
        """
        Generate inventory reorder suggestions per product.
        """
        # Fetch all active products
        prod_res = await self.db.execute(
            select(Product).where(
                Product.company_id == self.tenant.company_id,
                Product.branch_id  == self.tenant.branch_id,
                Product.is_deleted == False
            )
        )
        products = prod_res.scalars().all()

        # Fetch custom reorder configs from DB
        cfg_stmt = select(PurchaseReorderConfig).where(
            PurchaseReorderConfig.is_deleted == False
        )
        if self.tenant.company_id:
            cfg_stmt = cfg_stmt.where(
                or_(
                    PurchaseReorderConfig.company_id == self.tenant.company_id,
                    PurchaseReorderConfig.company_id.is_(None),
                )
            )
        if self.tenant.branch_id:
            cfg_stmt = cfg_stmt.where(self._branch_filter(PurchaseReorderConfig.branch_id))
        cfg_res = await self.db.execute(cfg_stmt)
        configs = {cfg.product_id: cfg for cfg in cfg_res.scalars().all()}

        # Fetch ItemWarehouseLocations from DB for items with reorder levels
        from ..models.item_master import ItemWarehouseLocation
        loc_res = await self.db.execute(select(ItemWarehouseLocation))
        item_locs = {loc.item_id: loc for loc in loc_res.scalars().all()}

        # Fetch all suppliers and confirmed orders for sourcing history rate calculations
        suppliers_list = await self.list_suppliers()
        confirmed_po_stmt = select(PurchaseOrder).where(
            PurchaseOrder.status.in_(["Confirmed", "Complete"]),
            PurchaseOrder.is_deleted == False,
        )
        if self.tenant.company_id:
            confirmed_po_stmt = confirmed_po_stmt.where(
                or_(
                    PurchaseOrder.company_id == self.tenant.company_id,
                    PurchaseOrder.company_id.is_(None),
                )
            )
        if self.tenant.branch_id:
            confirmed_po_stmt = confirmed_po_stmt.where(self._branch_filter(PurchaseOrder.branch_id))
        confirmed_po_res = await self.db.execute(confirmed_po_stmt)
        confirmed_orders = confirmed_po_res.scalars().all()

        suggestions = []

        for prod in products:
            # 1. Match database configuration from PurchaseReorderConfig
            db_cfg = configs.get(prod.id)
            level = None
            reorder_qty = None
            preferred_supplier_id = None

            if db_cfg:
                level = float(db_cfg.reorder_level)
                reorder_qty = float(db_cfg.reorder_quantity)
                preferred_supplier_id = db_cfg.preferred_supplier_id

            # 2. Check ItemWarehouseLocation from DB
            if level is None and prod.item_id and prod.item_id in item_locs:
                loc = item_locs[prod.item_id]
                if loc.min_reorder_level and float(loc.min_reorder_level) > 0:
                    level = float(loc.min_reorder_level)
                    reorder_qty = float(loc.reorder_quantity or (level * 2))

            # 3. Check product JSON attributes in DB
            if level is None and prod.attributes and isinstance(prod.attributes, dict):
                attr_lvl = prod.attributes.get("reorder_level") or prod.attributes.get("min_stock_level")
                if attr_lvl is not None:
                    try:
                        level = float(attr_lvl)
                        reorder_qty = float(prod.attributes.get("reorder_qty") or (level * 2))
                    except (ValueError, TypeError):
                        pass

            # If no reorder threshold defined in DB, skip
            if level is None:
                continue

            # Resolve preferred supplier from DB if not already set
            if not preferred_supplier_id:
                if prod.vendor_code:
                    v_sup = next((s for s in suppliers_list if s.code == prod.vendor_code or s.id == prod.vendor_code), None)
                    if v_sup:
                        preferred_supplier_id = v_sup.id
                if not preferred_supplier_id and suppliers_list:
                    preferred_supplier_id = suppliers_list[0].id

            if supplier_id and preferred_supplier_id != supplier_id:
                continue

            current_qty = prod.stock
            if current_qty <= level:
                suggested_qty = reorder_qty - current_qty
                supplier = next((s for s in suppliers_list if s.id == preferred_supplier_id), None)

                # Fetch true purchase rate from DB sourcing history or product cost master
                last_rate = None
                rate_source = None

                # Sort confirmed orders by date desc to find last rate from DB
                sorted_orders = sorted(
                    [o for o in confirmed_orders if o.supplier_id == preferred_supplier_id],
                    key=lambda o: o.created_at,
                    reverse=True
                )
                if sorted_orders:
                    order_items_res = await self.db.execute(
                        select(PurchaseOrderItem).where(
                            PurchaseOrderItem.order_id == sorted_orders[0].id,
                            PurchaseOrderItem.product_id == prod.id
                        )
                    )
                    o_item = order_items_res.scalars().first()
                    if o_item and o_item.cost_price:
                        last_rate = float(o_item.cost_price)
                        rate_source = "Supplier Sourcing History"

                # If no order history, check Product Cost Master in DB
                if last_rate is None and prod.cost_price and Decimal(str(prod.cost_price)) > Decimal("0.00"):
                    last_rate = float(prod.cost_price)
                    rate_source = "Product Cost Master"
                elif last_rate is None and prod.buying_price and Decimal(str(prod.buying_price)) > Decimal("0.00"):
                    last_rate = float(prod.buying_price)
                    rate_source = "Product Buying Master"
                elif last_rate is None:
                    last_rate = float(prod.price) * 0.6
                    rate_source = "Estimated Margin Base"

                suggestions.append({
                    "productId": prod.id,
                    "code": prod.code,
                    "name": prod.name,
                    "color": prod.color or "",
                    "size": prod.size or "",
                    "currentStock": current_qty,
                    "reorderLevel": level,
                    "reorderQty": reorder_qty,
                    "suggestedQty": max(0.0, suggested_qty),
                    "preferredSupplierId": preferred_supplier_id,
                    "preferredSupplierName": supplier.name if supplier else "Unknown",
                    "lastPurchaseRate": last_rate,
                    "rateSource": rate_source
                })

        return suggestions

    async def convert_reorder_suggestions_to_draft(
        self, supplier_id: str, selected_product_ids: List[str]
    ) -> PurchaseOrder:
        """
        Convert selected low-stock reorder suggestions into a draft purchase order.
        """
        if not selected_product_ids:
            raise HTTPException(
                status_code=400,
                detail="Supplier and product selection are required to convert suggestions.",
            )

        await self._get_supplier(supplier_id)
        suggestions = await self.list_reorder_suggestions(supplier_id)
        selected_ids = set(selected_product_ids)
        items_data = [s for s in suggestions if s["productId"] in selected_ids]

        if len(items_data) != len(selected_ids):
            raise HTTPException(
                status_code=400,
                detail="Some selected products are not eligible for reorder conversion.",
            )

        subtotal = Decimal("0.00")
        tax_total = Decimal("0.00")
        item_rows: list[PurchaseOrderItem] = []

        order_id = IdentityEngine.generate_technical_id()

        for suggestion in items_data:
            product_res = await self.db.execute(
                select(Product).where(
                    Product.id == suggestion["productId"],
                    Product.company_id == self.tenant.company_id,
                    Product.branch_id == self.tenant.branch_id,
                    Product.is_deleted == False,
                )
            )
            product = product_res.scalars().first()
            if not product:
                raise HTTPException(
                    status_code=404,
                    detail=f"Product '{suggestion['productId']}' was not found.",
                )

            quantity = Decimal(str(suggestion["suggestedQty"]))
            cost_price = Decimal(str(suggestion["lastPurchaseRate"]))
            gst_rate = Decimal(str(product.gst_percentage or 18))
            tax_amount = (cost_price * quantity * gst_rate / Decimal("100.00")).quantize(Decimal("0.01"))
            line_total = (cost_price * quantity + tax_amount).quantize(Decimal("0.01"))

            subtotal += cost_price * quantity
            tax_total += tax_amount

            canonical_item_id = product.item_id
            canonical_variant_id = product.item_variant_id
            if not (canonical_item_id and canonical_variant_id):
                from .product_resolution_service import ProductResolutionService
                c_res = await ProductResolutionService.resolve_by_product_id(
                    session=self.db,
                    company_id=self.tenant.company_id,
                    product_id=product.id,
                )
                if c_res.success and c_res.item_id and c_res.variant_id:
                    canonical_item_id = c_res.item_id
                    canonical_variant_id = c_res.variant_id

            poi_id = IdentityEngine.generate_technical_id()
            item_rows.append(PurchaseOrderItem(
                id=poi_id,
                uuid=poi_id,
                order_id=order_id,
                product_id=product.id,
                item_id=canonical_item_id,
                variant_id=canonical_variant_id,
                code=product.code,
                name=product.name,
                quantity=quantity,
                cost_price=cost_price,
                gst_rate=gst_rate,
                tax_amount=tax_amount,
                line_total=line_total,
                company_id=self.tenant.company_id,
                branch_id=self.tenant.branch_id,
            ))

        order_no = f"PO-{int(datetime.now(timezone.utc).timestamp() * 1000)}"
        order = PurchaseOrder(
            id=order_id,
            order_no=order_no,
            supplier_id=supplier_id,
            status="DRAFT",
            notes="Auto-generated from reorder trigger suggestions",
            subtotal=subtotal.quantize(Decimal("0.01")),
            tax_total=tax_total.quantize(Decimal("0.01")),
            grand_total=(subtotal + tax_total).quantize(Decimal("0.01")),
            company_id=self.tenant.company_id,
            branch_id=self.tenant.branch_id,
        )
        self.db.add(order)
        for item in item_rows:
            item.order_id = order_id
        self.db.add_all(item_rows)

        try:
            await self.db.commit()
        except IntegrityError:
            await self.db.rollback()
            raise HTTPException(
                status_code=400,
                detail="Unable to create draft purchase order from reorder suggestions.",
            )

        await self.db.refresh(order)
        order.items = item_rows
        return order

    # ──────────────────────────────────────────────────────────────
    # Jurisdiction Configuration Helpers
    # ──────────────────────────────────────────────────────────────

    async def get_jurisdiction(self) -> str:
        """
        Fetch company state tax jurisdiction authoritatively from DB.
        Resolution order:
        1. Branch GSTIN / state_code
        2. Company GSTIN / state_code / states_ref lookup
        3. PurchaseJurisdictionConfig
        4. SystemParameterService (SMRITI.PURCHASE.DEFAULT_JURISDICTION_STATE or SMRITI.TAX.DEFAULT_STATE_CODE)
        5. Explicit failure (HTTPException 400 SMRITI-JURISDICTION-001) - NEVER silently defaults to DL or any state.
        """
        from ..models.tenant import Company, Branch
        from ..models.localization import StateRef

        # 1. Branch GSTIN / state_code
        if self.tenant.branch_id:
            b_res = await self.db.execute(
                select(Branch).where(Branch.id == self.tenant.branch_id, Branch.is_deleted == False)
            )
            branch = b_res.scalars().first()
            if branch:
                b_gst = getattr(branch, "gstin", None) or getattr(branch, "gst_number", None)
                if b_gst and len(b_gst) >= 2 and b_gst[:2].isdigit():
                    return b_gst[:2]
                if getattr(branch, "state_code", None):
                    return str(branch.state_code).strip().upper()

        # 2. Company GSTIN / state_code / states_ref
        if self.tenant.company_id:
            c_res = await self.db.execute(
                select(Company).where(Company.id == self.tenant.company_id, Company.is_deleted == False)
            )
            comp = c_res.scalars().first()
            if comp:
                if comp.gst_number and len(comp.gst_number) >= 2 and comp.gst_number[:2].isdigit():
                    return comp.gst_number[:2]
                if getattr(comp, "state_code", None):
                    return str(comp.state_code).strip().upper()
                if getattr(comp, "state", None):
                    st_res = await self.db.execute(
                        select(StateRef).where(
                            StateRef.country_code == "IN",
                            (func.lower(StateRef.name) == comp.state.strip().lower())
                            | (func.upper(StateRef.state_code) == comp.state.strip().upper()),
                            StateRef.is_active == True,
                        )
                    )
                    st_ref = st_res.scalars().first()
                    if st_ref:
                        if st_ref.gst_state_code:
                            return st_ref.gst_state_code
                        if st_ref.state_code:
                            return st_ref.state_code

        # 3. PurchaseJurisdictionConfig
        stmt = select(PurchaseJurisdictionConfig).where(
            PurchaseJurisdictionConfig.is_deleted == False
        )
        if self.tenant.company_id:
            stmt = stmt.where(
                or_(
                    PurchaseJurisdictionConfig.company_id == self.tenant.company_id,
                    PurchaseJurisdictionConfig.company_id.is_(None),
                )
            )
        if self.tenant.branch_id:
            stmt = stmt.where(self._branch_filter(PurchaseJurisdictionConfig.branch_id))

        res = await self.db.execute(stmt)
        cfg = res.scalars().first()
        if cfg and cfg.company_state:
            return cfg.company_state

        # 4. SystemParameterService
        from ..services.system_parameter import SystemParameterService
        jurisdiction_param = await SystemParameterService.resolve_parameter(
            db=self.db,
            param_code="SMRITI.PURCHASE.DEFAULT_JURISDICTION_STATE",
            company_id=self.tenant.company_id,
            branch_id=self.tenant.branch_id,
        )
        if jurisdiction_param and jurisdiction_param.effective_value:
            return str(jurisdiction_param.effective_value).strip().upper()

        tax_param = await SystemParameterService.resolve_parameter(
            db=self.db,
            param_code="SMRITI.TAX.DEFAULT_STATE_CODE",
            company_id=self.tenant.company_id,
            branch_id=self.tenant.branch_id,
        )
        if tax_param and tax_param.effective_value:
            return str(tax_param.effective_value).strip().upper()

        # 5. Fail explicitly
        raise HTTPException(
            status_code=400,
            detail="SMRITI-JURISDICTION-001: Purchase tax jurisdiction cannot be resolved. Branch/Company GSTIN, purchase jurisdiction config, or SMRITI.PURCHASE.DEFAULT_JURISDICTION_STATE must be configured.",
        )

    async def set_jurisdiction(self, state: str) -> str:
        """
        Set company state tax jurisdiction.
        """
        res = await self.db.execute(
            select(PurchaseJurisdictionConfig).where(
                PurchaseJurisdictionConfig.company_id == self.tenant.company_id,
                PurchaseJurisdictionConfig.branch_id  == self.tenant.branch_id,
                PurchaseJurisdictionConfig.is_deleted == False
            )
        )
        cfg = res.scalars().first()
        if cfg:
            cfg.company_state = state
            cfg.modified_at = datetime.now(timezone.utc)
        else:
            jur_id = IdentityEngine.generate_technical_id()
            cfg = PurchaseJurisdictionConfig(
                id=jur_id,
                uuid=jur_id,
                company_state=state,
                company_id=self.tenant.company_id,
                branch_id=self.tenant.branch_id
            )
            self.db.add(cfg)

        await self.db.commit()
        return cfg.company_state

    # ── Phase 3 ─────────────────────────────────────────────────────
    # Supplier UPDATE / DELETE
    # ─────────────────────────────────────────────────────────────────

    async def update_supplier(self, supplier_id: str, update_in: SupplierUpdate) -> Supplier:
        """
        Partial-update a supplier. Only non-None fields are applied.
        Mirrors Express PUT /api/purchase/suppliers/:id behaviour.
        """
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
        """
        Soft-delete a supplier (is_deleted=True).
        Returns a success confirmation dict.
        """
        supplier = await self._get_supplier(supplier_id)
        supplier.is_deleted = True
        supplier.deleted_at = datetime.now(timezone.utc)
        supplier.modified_at = datetime.now(timezone.utc)
        self.db.add(supplier)
        await self.db.commit()
        return {"success": True, "message": f"Supplier '{supplier.name}' has been removed successfully."}

    # ── Purchase Order CANCEL / AMEND ────────────────────────────────

    async def cancel_purchase_order(
        self,
        order_id: str,
        reason: Optional[str] = None,
        cancelled_by: Optional[str] = None,
        reason_code: Optional[str] = None,
    ) -> dict:
        """
        Cancel a purchase order: DRAFT or CONFIRMED → CANCELLED.
        RECEIVED POs cannot be cancelled (stock already ingested).
        Phase C: accepts structured reason_code from PO_CANCEL_REASON master.
        Captures cancellation_reason, cancellation_reason_code, and cancelled_by/at audit columns.
        """
        order, _ = await self.get_purchase_order(order_id)

        if order.status == "CANCELLED":
            raise HTTPException(
                status_code=400,
                detail="This purchase order is already cancelled.",
            )
        if (order.status or "").upper() in ("RECEIVED", "COMPLETED", "PARTIALLY_RECEIVED"):
            status_label = "partially received" if order.status.upper() == "PARTIALLY_RECEIVED" else "received or completed"
            raise HTTPException(
                status_code=400,
                detail=(
                    f"A {status_label} purchase order cannot be cancelled. "
                    "Use a return/debit note for received goods; closing an outstanding balance requires an approved short-close."
                ),
            )

        prev_status = order.status
        now = datetime.now(timezone.utc)
        order.status = "CANCELLED"
        order.is_deleted = False
        order.deleted_at = None
        order.modified_at = now
        order.cancelled_by = cancelled_by or (self.tenant.user_id if hasattr(self.tenant, "user_id") else cancelled_by)
        order.cancelled_at = now

        # Phase C: structured reason_code stored in cancellation_reason_code if column exists
        if reason_code and hasattr(order, "cancellation_reason_code"):
            order.cancellation_reason_code = reason_code.strip().upper()

        if reason:
            order.cancellation_reason = reason
            # Also keep notes for backward-compat with existing queries that read notes
            order.notes = f"{order.notes or ''} | Cancelled: {reason}".strip(" |")
        elif reason_code:
            # No free-text but we have a structured code — store code as fallback reason
            order.cancellation_reason = reason_code
            order.notes = f"{order.notes or ''} | Cancelled: {reason_code}".strip(" |")

        event = WorkflowEvent(
            doc_type="PurchaseOrder",
            doc_id=order.id,
            action="CANCEL",
            from_status=prev_status,
            to_status="CANCELLED",
            performed_by_name=order.cancelled_by,
            company_id=self.tenant.company_id,
            branch_id=self.tenant.branch_id or "BR-001",
            notes=reason or reason_code,
            created_at=now,
        )
        self.db.add(event)
        self.db.add(order)
        await self.db.commit()
        return {
            "success": True,
            "message": f"Purchase order '{order.order_no}' has been cancelled.",
        }

    async def amend_purchase_order(
        self, original_id: str, req: PurchaseOrderAmendRequest
    ) -> PurchaseOrder:
        """
        Amend a Confirmed PO (Phase D — full revision chain):
          1. Validate: only CONFIRMED POs may be amended.
          2. Mark original as CANCELLED + Amended & Superseded, recording amended_by/at.
          3. Compute new amend_revision = original.amend_revision + 1.
          4. Create new CONFIRMED PO with parent_order_id = original.id,
             amend_revision = N, and full item list.
        Chain: PO-001 (rev 0) → PO-001-R1 (rev 1, parent=PO-001) → …
        DO NOT convert, rewrite, or alter existing PO data beyond the audit columns.
        """
        original, _ = await self.get_purchase_order(original_id)

        if original.status != "CONFIRMED":
            raise HTTPException(
                status_code=400,
                detail="Only Confirmed purchase orders can be amended.",
            )
        warehouse_id = await self._validate_receiving_warehouse(original.warehouse_id)

        now = datetime.now(timezone.utc)
        acting_user = self.tenant.user_id if hasattr(self.tenant, "user_id") else None

        # Compute next revision number
        next_revision = (original.amend_revision or 0) + 1

        # ── Mark original as Cancelled/Superseded ─────────────────────────────
        original.status = "CANCELLED"
        original.is_deleted = False
        original.deleted_at = None
        original.modified_at = now
        original.amended_by = acting_user
        original.amended_at = now
        original.notes = (
            f"{original.notes or ''} | Amended & Superseded. "
            f"Reason: {req.reason or 'No reason given'}"
        ).strip(" |")
        self.db.add(original)

        # ── Build new PO items ─────────────────────────────────────────────────
        if not req.items:
            raise HTTPException(
                status_code=400,
                detail="An amendment must contain at least one item.",
            )

        from .cost_engine import CostManagementEngine
        cost_tax_mode = await CostManagementEngine.resolve_cost_tax_mode(
            self.db,
            tenant_id=getattr(self.tenant, "company_id", None) or "COMP-001",
            branch_id=getattr(self.tenant, "branch_id", None),
        )
        cost_excludes_gst = str(cost_tax_mode or "EXCLUSIVE").strip().upper() != "INCLUSIVE"

        subtotal = Decimal("0.00")
        tax_total = Decimal("0.00")
        item_rows: list[PurchaseOrderItem] = []

        # Use caller-supplied id or generate one
        new_po_id = req.new_order_id or IdentityEngine.generate_technical_id()

        for item in req.items:
            res = await self.db.execute(
                select(Product).where(
                    Product.id == item.product_id,
                    Product.company_id == self.tenant.company_id,
                    Product.branch_id == self.tenant.branch_id,
                    Product.is_deleted == False,
                )
            )
            product = res.scalars().first()
            if not product:
                raise HTTPException(
                    status_code=404,
                    detail=f"Product '{item.code}' not found in your inventory.",
                )

            norm_unit_cost, line_sub, tax_amt, line_tot = CostManagementEngine.compute_line_cost_totals(
                item.cost_price,
                item.quantity,
                item.gst_rate,
                cost_excludes_gst=cost_excludes_gst,
            )
            subtotal += line_sub
            tax_total += tax_amt

            canonical_item_id = getattr(item, "item_id", None) or getattr(product, "item_id", None)
            canonical_variant_id = getattr(item, "variant_id", None) or getattr(product, "item_variant_id", None)
            if not (canonical_item_id and canonical_variant_id):
                from .product_resolution_service import ProductResolutionService
                c_res = await ProductResolutionService.resolve_by_product_id(
                    session=self.db,
                    company_id=self.tenant.company_id,
                    product_id=product.id,
                )
                if c_res.success and c_res.item_id and c_res.variant_id:
                    canonical_item_id = canonical_item_id or c_res.item_id
                    canonical_variant_id = canonical_variant_id or c_res.variant_id

            amend_poi_id = IdentityEngine.generate_technical_id()
            item_rows.append(PurchaseOrderItem(
                id=amend_poi_id,
                uuid=amend_poi_id,
                order_id=new_po_id,
                product_id=item.product_id,
                item_id=canonical_item_id,
                variant_id=canonical_variant_id,
                code=item.code,
                name=item.name,
                quantity=item.quantity,
                cost_price=norm_unit_cost,
                gst_rate=item.gst_rate,
                tax_amount=tax_amt,
                line_total=line_tot,
                company_id=self.tenant.company_id,
                branch_id=self.tenant.branch_id,
            ))

        # ── Create the replacement (amended) PO ───────────────────────────────
        new_order = PurchaseOrder(
            id=new_po_id,
            order_no=req.new_order_no,
            supplier_id=original.supplier_id,
            warehouse_id=warehouse_id,
            status="CONFIRMED",
            # Phase D: link chain and set revision counter
            parent_order_id=original.id,
            amend_revision=next_revision,
            confirmed_by=acting_user,
            confirmed_at=now,
            notes=(
                f"Amendment #{next_revision} of {original.order_no}. "
                f"Reason: {req.reason or 'Not specified'}."
            ),
            subtotal=subtotal.quantize(Decimal("0.01")),
            tax_total=tax_total.quantize(Decimal("0.01")),
            grand_total=(subtotal + tax_total).quantize(Decimal("0.01")),
            company_id=self.tenant.company_id,
            branch_id=self.tenant.branch_id,
        )
        self.db.add(new_order)
        self.db.add_all(item_rows)

        try:
            await self.db.commit()
        except Exception:
            await self.db.rollback()
            raise HTTPException(
                status_code=400,
                detail="Amendment failed — duplicate order number or integrity constraint.",
            )

        await self.db.refresh(new_order)
        return new_order

    async def get_amendment_history(self, order_id: str) -> list:
        """
        Phase D: Return the full amendment chain for a PO.
        Walks parent_order_id to find root, then breadth-first collects all
        POs in the chain, sorted by amend_revision ascending.
        Returns list of dicts: {id, order_no, status, amend_revision,
        parent_order_id, amended_at, amended_by, grand_total, created_at}.
        """
        from sqlalchemy import select as _select

        # Step 1: resolve root by walking parent_order_id (max 20 hops)
        visited: set[str] = set()
        current_id = order_id
        root_id = order_id

        for _ in range(20):
            if current_id in visited:
                break
            visited.add(current_id)
            res = await self.db.execute(
                _select(PurchaseOrder).where(PurchaseOrder.id == current_id)
            )
            po = res.scalars().first()
            if not po:
                break
            if not po.parent_order_id:
                root_id = current_id
                break
            current_id = po.parent_order_id

        # Step 2: BFS from root collecting the whole chain (max 10 amendments)
        chain: list[dict] = []
        seen_ids: set[str] = set()
        queue = [root_id]

        for _ in range(10):
            if not queue:
                break
            batch_ids = queue[:]
            queue = []
            res = await self.db.execute(
                _select(PurchaseOrder).where(
                    (PurchaseOrder.id.in_(batch_ids) |
                     PurchaseOrder.parent_order_id.in_(batch_ids)),
                    PurchaseOrder.company_id == self.tenant.company_id,
                )
            )
            pos = res.scalars().all()
            for p in pos:
                if p.id not in seen_ids:
                    seen_ids.add(p.id)
                    chain.append({
                        "id":              p.id,
                        "order_no":        p.order_no,
                        "status":          p.status,
                        "amend_revision":  p.amend_revision or 0,
                        "parent_order_id": p.parent_order_id,
                        "amended_at":      p.amended_at.isoformat() if p.amended_at else None,
                        "amended_by":      p.amended_by,
                        "grand_total":     str(p.grand_total),
                        "created_at":      p.created_at.isoformat() if hasattr(p, "created_at") and p.created_at else None,
                    })
                    if p.id not in batch_ids:
                        queue.append(p.id)

        chain.sort(key=lambda x: x["amend_revision"])
        return chain


    # ─────────────────────── Phase A: Submit PO ─────────────────────────────

    async def submit_purchase_order(
        self,
        order_id: str,
        submitted_by: Optional[str] = None,
        submitted_by_role: Optional[str] = None,
    ) -> dict:
        """
        Submit a purchase order: DRAFT → SUBMITTED.
        Only DRAFT orders can be submitted. Records submitted_by and submitted_at.
        Phase A: SUBMITTED is the new intermediate state before CONFIRMED.
        """
        order, _ = await self.get_purchase_order(order_id)
        if order.status != "DRAFT":
            raise HTTPException(
                status_code=400,
                detail=f"Only DRAFT orders can be submitted. Current status: {order.status}.",
            )
        order.warehouse_id = await self._validate_receiving_warehouse(order.warehouse_id)
        now = datetime.now(timezone.utc)
        order.status = "SUBMITTED"
        order.submitted_by = submitted_by
        order.submitted_at = now
        order.modified_at = now
        self.db.add(order)

        event = WorkflowEvent(
            doc_type="PurchaseOrder",
            doc_id=order.id,
            action="SUBMIT",
            from_status="DRAFT",
            to_status="SUBMITTED",
            performed_by_name=submitted_by,
            company_id=self.tenant.company_id,
            branch_id=self.tenant.branch_id or "BR-001",
            notes=f"Submitted by {submitted_by}",
            created_at=now,
        )
        self.db.add(event)
        await self.db.commit()
        result = {
            "success": True,
            "order_id": order.id,
            "order_no": order.order_no,
            "status": "SUBMITTED",
            "submitted_by": submitted_by,
            "message": f"Purchase order '{order.order_no}' has been submitted for approval.",
        }

        enforcement = await ApprovalEngine.check_transaction_enforcement(
            session=self.db,
            company_id=self.tenant.company_id,
            req=ApprovalEnforcementCheckRequest(
                document_type="PURCHASE_ORDER",
                document_amount=Decimal(str(order.grand_total or "0")),
                caller_role=submitted_by_role or "MANAGER",
            ),
        )
        if enforcement.requires_approval:
            approval = await ApprovalEngine.submit_approval_request(
                session=self.db,
                company_id=self.tenant.company_id,
                req=ApprovalRequestCreateRequest(
                    reference_doc_type="PURCHASE_ORDER",
                    reference_doc_id=order.id,
                    document_amount=Decimal(str(order.grand_total or "0")),
                    notes=enforcement.reason,
                ),
                requested_by=submitted_by or self.tenant.user_id,
            )
            result.update({
                "approval_required": True,
                "approval_request_id": approval.id,
                "approval_request_no": approval.request_no,
                "required_role": enforcement.required_role,
                "approval_status": "PENDING",
            })
        else:
            result["approval_required"] = False

        return result

    # ─────────────────────── Phase A: Confirm PO ────────────────────────────

    async def confirm_purchase_order(
        self,
        order_id: str,
        confirmed_by: Optional[str] = None,
        notes: Optional[str] = None,
        confirmed_by_role: Optional[str] = None,
        *,
        allow_provisional_articles: bool = False,
    ) -> dict:
        """
        Confirm a purchase order: SUBMITTED → CONFIRMED.
        Only SUBMITTED orders can be confirmed. Records confirmed_by and confirmed_at.
        MANAGER or SYSADMIN role required (enforced at the API layer).
        """
        order, _ = await self.get_purchase_order(order_id)
        if order.status != "SUBMITTED":
            raise HTTPException(
                status_code=400,
                detail=f"Only SUBMITTED orders can be confirmed. Current status: {order.status}.",
            )

        enforcement = await ApprovalEngine.check_transaction_enforcement(
            session=self.db,
            company_id=self.tenant.company_id,
            req=ApprovalEnforcementCheckRequest(
                document_type="PURCHASE_ORDER",
                document_amount=Decimal(str(order.grand_total or "0")),
                caller_role=confirmed_by_role or "MANAGER",
            ),
        )
        if enforcement.requires_approval:
            stmt = (
                select(ApprovalRequest)
                .where(
                    ApprovalRequest.company_id == self.tenant.company_id,
                    ApprovalRequest.reference_doc_type == "PURCHASE_ORDER",
                    ApprovalRequest.reference_doc_id == order.id,
                    ApprovalRequest.is_deleted == False,
                )
                .order_by(ApprovalRequest.created_at.desc())
            )
            approval = (await self.db.execute(stmt)).scalars().first()
            if not approval:
                approval = await ApprovalEngine.submit_approval_request(
                    session=self.db,
                    company_id=self.tenant.company_id,
                    req=ApprovalRequestCreateRequest(
                        reference_doc_type="PURCHASE_ORDER",
                        reference_doc_id=order.id,
                        document_amount=Decimal(str(order.grand_total or "0")),
                        notes=enforcement.reason,
                    ),
                    requested_by=confirmed_by or self.tenant.user_id,
                )
            if approval.status == "PENDING":
                raise HTTPException(
                    status_code=409,
                    detail={
                        "code": "PURCHASE_ORDER_APPROVAL_PENDING",
                        "message": f"Purchase order requires approval from {approval.current_assigned_role}.",
                        "approval_request_id": approval.id,
                        "approval_request_no": approval.request_no,
                        "required_role": approval.current_assigned_role,
                    },
                )
            if approval.status == "REJECTED":
                raise HTTPException(
                    status_code=409,
                    detail={
                        "code": "PURCHASE_ORDER_APPROVAL_REJECTED",
                        "message": "Purchase order approval was rejected.",
                        "approval_request_id": approval.id,
                        "approval_request_no": approval.request_no,
                    },
                )
            if approval.status != "APPROVED":
                raise HTTPException(
                    status_code=409,
                    detail={
                        "code": "PURCHASE_ORDER_APPROVAL_REQUIRED",
                        "message": f"Purchase order approval is '{approval.status}'.",
                        "approval_request_id": approval.id,
                        "approval_request_no": approval.request_no,
                    },
                )
        now = datetime.now(timezone.utc)
        try:
            if allow_provisional_articles:
                await self._promote_provisional_po_items(order, confirmed_by, now)
            else:
                prov_lines = [it for it in getattr(order, "items", []) or [] if getattr(it, "is_new_article", False)]
                if prov_lines:
                    raise HTTPException(
                        status_code=422,
                        detail={
                            "code": "SMRITI-PO-ITEM-MASTER-ONLY",
                            "title": "Item Master Setup Required",
                            "explanation": "Provisional PO items cannot be approved under strict Item Master policy.",
                            "suggested_action": "Create the items in Item Master first and update the PO lines.",
                        },
                    )
            order.status = "CONFIRMED"
            order.confirmed_by = confirmed_by
            order.confirmed_at = now
            order.modified_at = now
            if notes:
                order.notes = f"{order.notes or ''} | Confirmed: {notes}".strip(" |")
            self.db.add(order)

            event = WorkflowEvent(
                doc_type="PurchaseOrder",
                doc_id=order.id,
                action="CONFIRM",
                from_status="SUBMITTED",
                to_status="CONFIRMED",
                performed_by_name=confirmed_by,
                company_id=self.tenant.company_id,
                branch_id=self.tenant.branch_id or "BR-001",
                notes=notes,
                created_at=now,
            )
            self.db.add(event)
            await self.db.commit()
        except IntegrityError as exc:
            await self.db.rollback()
            logger.warning(
                "PO %s finalization conflicted with an existing master SKU/article: %s",
                order.order_no,
                getattr(exc, "orig", exc),
            )
            raise HTTPException(
                status_code=409,
                detail={
                    "code": "PO_ARTICLE_PROMOTION_CONFLICT",
                    "message": "PO approval was not completed because one of its new article numbers or SKUs was added to the catalog concurrently.",
                    "order_no": order.order_no,
                },
            ) from exc
        return {
            "success": True,
            "order_id": order.id,
            "order_no": order.order_no,
            "status": "CONFIRMED",
            "confirmed_by": confirmed_by,
            "message": f"Purchase order '{order.order_no}' has been confirmed.",
        }

    async def update_purchase_order(
        self,
        order_id: str,
        req: PurchaseOrderCreate,
        *,
        strict_item_master_only: bool = True,
        cost_tax_mode: str = "EXCLUSIVE",
        allow_backdated_po: bool = False,
    ) -> PurchaseOrder:
        """
        Update an existing purchase order in DRAFT status.
        Allows updating supplier, delivery_date/notes, and line items.
        """
        order, existing_items = await self.get_purchase_order(order_id)
        if (order.status or "").upper() not in ("DRAFT", "SUBMITTED"):
            raise HTTPException(
                status_code=400,
                detail=f"Only Draft purchase orders can be edited directly. Current status is '{order.status}'. For Confirmed orders, use the Amendment workflow.",
            )

        existing_snap_date = self._coerce_iso_date((order.rule_snapshots or {}).get("order_date"))
        if existing_snap_date is None and getattr(order, "created_at", None):
            existing_snap_date = order.created_at.astimezone(ZoneInfo("Asia/Kolkata")).date()
        resolved_order_date = self._resolve_and_validate_po_order_date(
            req,
            allow_backdated_po=allow_backdated_po,
            existing_order_date=existing_snap_date,
        )

        if req.supplier_id and req.supplier_id != order.supplier_id:
            await self._get_supplier(req.supplier_id)
            order.supplier_id = req.supplier_id

        if req.warehouse_id is not None:
            order.warehouse_id = await self._validate_receiving_warehouse(req.warehouse_id)
        elif order.warehouse_id:
            order.warehouse_id = await self._validate_receiving_warehouse(order.warehouse_id)
        else:
            await self._validate_receiving_warehouse(None)

        if req.notes is not None:
            order.notes = req.notes

        snaps = dict(order.rule_snapshots or {})
        snaps.setdefault("cost_tax_mode", cost_tax_mode)
        if getattr(req, "rule_snapshots", None):
            snaps.update(req.rule_snapshots)
        snaps["order_date"] = resolved_order_date.isoformat()
        if getattr(req, "commercial_terms", None):
            snaps["commercial_terms"] = req.commercial_terms
        order.rule_snapshots = snaps

        item_rows: list[PurchaseOrderItem] = []
        if req.items:
            # Clear existing items via cascade delete-orphan
            order.items.clear()
            await self.db.flush()

            subtotal = Decimal("0.00")
            tax_total = Decimal("0.00")
            eff_branch_id = self.tenant.branch_id or "BR-001"

            from .cost_engine import CostManagementEngine
            from .product_resolution_service import ProductResolutionService
            from ..schemas.product_resolution import TransactionLineItemInput

            cost_excludes_gst = str(cost_tax_mode or "EXCLUSIVE").strip().upper() != "INCLUSIVE"

            for idx, item in enumerate(req.items):
                line_no = idx + 1
                if strict_item_master_only:
                    self._enforce_strict_item_master_line(item, line_no)
                if item.is_new_article:
                    provisional = self._build_provisional_po_item(item, order.id, eff_branch_id, line_no)
                    order.items.append(provisional)
                    item_rows.append(provisional)
                    subtotal += provisional.cost_price * provisional.quantity
                    tax_total += provisional.tax_amount
                    continue
                clean_item_code = (item.code or "").strip()
                clean_prod_id = (item.product_id or "").strip()

                clean_barcode = (getattr(item, "barcode", None) or "").strip()
                line_input = TransactionLineItemInput(
                    line_no=line_no,
                    product_id=clean_prod_id or None,
                    variant_id=getattr(item, "variant_id", None) or None,
                    code=clean_item_code or None,
                    sku=clean_item_code or None,
                    barcode=clean_barcode or None,
                    quantity=item.quantity,
                )
                res = await ProductResolutionService.validate_line(
                    session=self.db,
                    company_id=self.tenant.company_id,
                    line=line_input,
                    allow_inactive=False,
                )
                if not res.success:
                    err = res.error_detail
                    status_code = 404 if res.code == "PRODUCT_NOT_FOUND" else 400
                    ident_val = clean_item_code or clean_prod_id
                    raise HTTPException(
                        status_code=status_code,
                        detail={
                            "code": res.code or "PRODUCT_NOT_FOUND",
                            "title": err.title if err else "Product Not Found",
                            "explanation": err.explanation if err else f"Product '{ident_val}' was not found in Product List.",
                            "suggested_action": err.suggested_action if err else "Please add the product to Product List before continuing.",
                            "identifier": ident_val,
                            "line_no": line_no,
                        },
                    )

                product = await self.db.get(Product, res.product_id) if res.product_id else None
                if not product:
                    p_stmt = select(Product).where(
                        (Product.id == res.product_id) | (Product.code == res.sku) | (Product.item_id == res.item_id),
                        Product.is_deleted == False,
                    )
                    if self.tenant.company_id:
                        p_stmt = p_stmt.where((Product.company_id == self.tenant.company_id) | (Product.company_id.is_(None)))
                    product = (await self.db.execute(p_stmt)).scalars().first()

                if not product and res.item_id:
                    bc_val = (res.barcode or "").strip() or None
                    var_suffix = f"_{res.variant_id[-8:]}" if res.variant_id else f"_{res.item_id[-6:]}"
                    product = Product(
                        id=f"prd_{res.item_id[:20]}{var_suffix}",
                        item_id=res.item_id,
                        item_variant_id=res.variant_id,
                        code=res.sku or clean_item_code or f"SKU{var_suffix}",
                        name=res.name or item.name or clean_item_code or "Product",
                        category=res.category or "GENERAL",
                        barcode=bc_val,
                        hsn_code=res.hsn_code or "6109",
                        company_id=self.tenant.company_id,
                        branch_id=eff_branch_id,
                        price=res.selling_price,
                        cost_price=Decimal(str(item.cost_price or 0.00)),
                        stock=0,
                        reserved_stock=Decimal("0.0000"),
                    )
                    self.db.add(product)
                    await self.db.flush()

                if not product:
                    ident_val = clean_item_code or clean_prod_id
                    raise HTTPException(
                        status_code=404,
                        detail={
                            "code": "PRODUCT_NOT_FOUND",
                            "title": "Product Not Found",
                            "explanation": f"Product '{ident_val}' was not found in Product List.",
                            "suggested_action": "Please add the product to Product List before continuing.",
                            "identifier": ident_val,
                            "line_no": line_no,
                        },
                    )

                norm_upd_cost, line_sub, tax_amt, line_tot = CostManagementEngine.compute_line_cost_totals(
                    item.cost_price,
                    item.quantity,
                    item.gst_rate,
                    cost_excludes_gst=cost_excludes_gst,
                )
                subtotal += line_sub
                tax_total += tax_amt

                po_variant_id = (
                    getattr(item, "variant_id", None)
                    or getattr(product, "item_variant_id", None)
                    or res.variant_id
                )
                canonical_item_id = getattr(product, "item_id", None) or res.item_id
                if not po_variant_id and canonical_item_id:
                    var_q = select(ItemVariant).where(
                        ItemVariant.item_id == canonical_item_id,
                        ItemVariant.company_id == self.tenant.company_id,
                        ItemVariant.is_active == True,
                        ItemVariant.is_deleted == False,
                    )
                    active_vars = (await self.db.execute(var_q)).scalars().all()
                    matched_var = next(
                        (v for v in active_vars if v.variant_sku and (
                            v.variant_sku == clean_item_code
                            or (product and v.variant_sku == product.code)
                        )),
                        None,
                    )
                    if matched_var:
                        po_variant_id = matched_var.id
                    elif len(active_vars) == 1:
                        po_variant_id = active_vars[0].id
                    elif len(active_vars) > 1:
                        raise HTTPException(
                            status_code=400,
                            detail={
                                "code": "AMBIGUOUS_ITEM_VARIANT",
                                "title": "Ambiguous Item Variant",
                                "explanation": f"Item '{product.code or clean_item_code}' has {len(active_vars)} active variants.",
                                "suggested_action": "Select the specific variant (Size/Color) to include in this purchase order.",
                                "line_no": line_no,
                                "available_variants": [{"id": v.id, "sku": v.variant_sku} for v in active_vars],
                            },
                        )

                poi = PurchaseOrderItem(
                    id=IdentityEngine.generate_technical_id(),
                    uuid=IdentityEngine.generate_technical_id(),
                    order_id=order.id,
                    product_id=product.id,
                    item_id=getattr(product, "item_id", None),
                    variant_id=po_variant_id,
                    code=product.code or item.code,
                    name=product.name or item.name,
                    quantity=item.quantity,
                    cost_price=norm_upd_cost,
                    gst_rate=item.gst_rate,
                    tax_amount=tax_amt,
                    line_total=line_tot,
                    company_id=self.tenant.company_id,
                    branch_id=eff_branch_id,
                )
                order.items.append(poi)
                item_rows.append(poi)

            order.subtotal = subtotal
            order.tax_total = tax_total
            order.grand_total = subtotal + tax_total

        order.modified_at = datetime.now(timezone.utc)
        self.db.add(order)
        await self.db.commit()
        await self.db.refresh(order)
        order.items = item_rows if req.items else existing_items
        return order

    # ─────────────────────────── Phase 4B: Reports ──────────────────────────────

    async def get_outstanding_suppliers(self, supplier_id: Optional[str] = None) -> list[dict]:
        """
        Outstanding report and SLA Scorecard data:
        Suppliers with open POs (DRAFT/CONFIRMED), received POs, booked AP liabilities,
        and delivery/quality SLA scorecard metrics.
        """
        import re

        # Fetch all active suppliers for this tenant
        sup_stmt = select(Supplier).where(
            Supplier.company_id == self.tenant.company_id,
            Supplier.is_deleted == False,
        )
        sup_res = await self.db.execute(sup_stmt)
        suppliers = sup_res.scalars().all()
        supplier_map = {s.id: s for s in suppliers}

        # Resolve aliases if supplier_id filter was provided
        target_supplier_ids: Optional[set[str]] = None
        if supplier_id and str(supplier_id).strip():
            resolved = await self._resolve_supplier_aliases(str(supplier_id).strip())
            target_supplier_ids = set(resolved)

        # Fetch all POs for this tenant (all lifecycle statuses)
        po_stmt = select(PurchaseOrder).where(
            PurchaseOrder.company_id == self.tenant.company_id,
            PurchaseOrder.is_deleted == False,
        )
        if self.tenant.branch_id:
            po_stmt = po_stmt.where(self._branch_filter(PurchaseOrder.branch_id))

        res = await self.db.execute(po_stmt)
        orders = res.scalars().all()

        # Group POs by supplier and accumulate lifecycle & SLA metrics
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

            od_str = None
            if po.created_at:
                od_str = po.created_at.strftime("%Y-%m-%d")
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
                if expected_d and actual_d:
                    is_on_time = (str(actual_d) <= str(expected_d))
                else:
                    is_on_time = True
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

        # Include suppliers with either booked outstanding liability or PO history
        all_supplier_ids = set(po_summary.keys()) | {
            s.id for s in suppliers if Decimal(str(s.outstanding or 0.00)) > Decimal("0.00")
        }

        # If filtered by target_supplier_ids, ensure target suppliers are retained
        if target_supplier_ids:
            matching_sups = {
                s.id for s in suppliers
                if s.id in target_supplier_ids or (s.code and s.code in target_supplier_ids)
            }
            all_supplier_ids = all_supplier_ids | matching_sups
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
            })
            sup_outstanding = Decimal(str(supplier.outstanding or 0.00))
            # If supplier has recorded AP liability, that is their true ledger outstanding balance
            effective_outstanding = (
                sup_outstanding
                if sup_outstanding > Decimal("0.00")
                else (po_data["open_value"] if po_data["open_value"] > Decimal("0.00") else po_data["total_value"])
            )
            completed_n = po_data["completed_count"]
            on_time_pct = 100.0 if completed_n == 0 else round((po_data["on_time_count"] / completed_n) * 100, 1)

            # Sort supplier orders descending by order date / order number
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
        """
        Pending delivery: CONFIRMED POs that have no linked purchase receipt.
        """
        res = await self.db.execute(
            select(PurchaseOrder).where(
                PurchaseOrder.company_id == self.tenant.company_id,
                PurchaseOrder.branch_id  == self.tenant.branch_id,
                PurchaseOrder.is_deleted == False,
                PurchaseOrder.status     == "CONFIRMED",
            )
        )
        orders = res.scalars().all()

        pending = []
        for po in orders:
            receipt_res = await self.db.execute(
                select(PurchaseReceipt).where(
                    PurchaseReceipt.order_id   == po.id,
                    PurchaseReceipt.is_deleted        == False,
                )
            )
            receipt = receipt_res.scalars().first()
            if receipt is None:
                sup_res = await self.db.execute(
                    select(Supplier).where(Supplier.id == po.supplier_id)
                )
                supplier = sup_res.scalars().first()
                item_res = await self.db.execute(
                    select(PurchaseOrderItem).where(
                        PurchaseOrderItem.order_id == po.id,
                        PurchaseOrderItem.is_deleted == False,
                    )
                )
                items = item_res.scalars().all()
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

    # ─────────────────────────── Phase 4B: Supplier Default Rate ───────────────

    async def get_supplier_default_rate(
        self, supplier_id: str, product_id: str
    ) -> dict:
        """
        Return the last GRN (PurchaseReceiptItem) cost_price for supplier+product from DB.
        Falls back to last PurchaseOrderItem cost_price if no GRN exists,
        or product master cost_price/buying_price from database.
        Canonical variant supremacy is enforced with fallback to product_id.
        """
        prod = await self._get_product(product_id)
        canon_var_id = getattr(prod, "item_variant_id", None) or (str(prod.variant_id) if getattr(prod, "variant_id", None) else None)

        # Try last GRN cost from DB
        receipt_stmt = (
            select(PurchaseReceiptItem)
            .join(PurchaseReceipt, PurchaseReceipt.id == PurchaseReceiptItem.receipt_id)
            .where(
                PurchaseReceipt.is_deleted == False,
                PurchaseReceipt.supplier_id == supplier_id,
            )
        )
        if canon_var_id:
            receipt_stmt = receipt_stmt.where(
                or_(
                    PurchaseReceiptItem.variant_id == canon_var_id,
                    PurchaseReceiptItem.product_id == product_id,
                )
            )
        else:
            receipt_stmt = receipt_stmt.where(PurchaseReceiptItem.product_id == product_id)

        if self.tenant.company_id:
            receipt_stmt = receipt_stmt.where(
                or_(
                    PurchaseReceipt.company_id == self.tenant.company_id,
                    PurchaseReceipt.company_id.is_(None),
                )
            )
        if self.tenant.branch_id:
            receipt_stmt = receipt_stmt.where(self._branch_filter(PurchaseReceipt.branch_id))

        receipt_stmt = receipt_stmt.order_by(PurchaseReceipt.created_at.desc()).limit(1)
        receipt_res = await self.db.execute(receipt_stmt)
        grn_item = receipt_res.scalars().first()
        if grn_item and grn_item.cost_price:
            return {
                "supplier_id": supplier_id,
                "product_id": product_id,
                "default_rate": float(grn_item.cost_price),
                "source": "last_grn",
            }

        # Fallback 1: last PO cost from DB
        po_stmt = (
            select(PurchaseOrderItem)
            .join(PurchaseOrder, PurchaseOrder.id == PurchaseOrderItem.order_id)
            .where(
                PurchaseOrder.is_deleted == False,
                PurchaseOrder.supplier_id == supplier_id,
            )
        )
        if canon_var_id:
            po_stmt = po_stmt.where(
                or_(
                    PurchaseOrderItem.variant_id == canon_var_id,
                    PurchaseOrderItem.product_id == product_id,
                )
            )
        else:
            po_stmt = po_stmt.where(PurchaseOrderItem.product_id == product_id)

        if self.tenant.company_id:
            po_stmt = po_stmt.where(
                or_(
                    PurchaseOrder.company_id == self.tenant.company_id,
                    PurchaseOrder.company_id.is_(None),
                )
            )
        if self.tenant.branch_id:
            po_stmt = po_stmt.where(self._branch_filter(PurchaseOrder.branch_id))

        po_stmt = po_stmt.order_by(PurchaseOrder.created_at.desc()).limit(1)
        po_res = await self.db.execute(po_stmt)
        po_item = po_res.scalars().first()
        if po_item and po_item.cost_price:
            return {
                "supplier_id": supplier_id,
                "product_id": product_id,
                "default_rate": float(po_item.cost_price),
                "source": "last_purchase_order",
            }

        # Fallback 2: Check database Product Master (cost_price / buying_price)
        if prod.cost_price and Decimal(str(prod.cost_price)) > Decimal("0.00"):
            return {
                "supplier_id": supplier_id,
                "product_id": product_id,
                "default_rate": float(prod.cost_price),
                "source": "product_master_cost",
            }
        if prod.buying_price and Decimal(str(prod.buying_price)) > Decimal("0.00"):
            return {
                "supplier_id": supplier_id,
                "product_id": product_id,
                "default_rate": float(prod.buying_price),
                "source": "product_master_buying_price",
            }

        raise HTTPException(
            status_code=404,
            detail=f"No purchase history or product cost found in database for supplier '{supplier_id}' and product '{product_id}'.",
        )

    # ─── Debit Notes ────────────────────────────────────────────────────────
    async def create_debit_note(self, req: DebitNoteCreate) -> dict:
        supplier = await self._get_supplier(req.supplier_id)
        tech_id, id_code = await IdentityEngine.allocate_internal(
            session=self.db,
            entity_type="DEBIT_NOTE",
            group_code="PUR",
            company_id=self.tenant.company_id,
            branch_id=self.tenant.branch_id,
            purpose="DEBIT_NOTE_CREATION",
        )
        dn_id = tech_id
        dn_no = req.debit_note_no or id_code

        # Register external debit note reference as alias if supplied
        if req.debit_note_no and req.debit_note_no != id_code:
            await IdentityEngine.register_alias(
                session=self.db,
                entity_type="DEBIT_NOTE",
                entity_id=dn_id,
                alias_code=req.debit_note_no,
                alias_type="EXTERNAL_DEBIT_NOTE",
                source_system="SUPPLIER_PORTAL",
                canonical_identity_code=id_code,
                company_id=self.tenant.company_id,
                branch_id=self.tenant.branch_id,
                notes="External debit note reference",
            )

        supplier.outstanding = (supplier.outstanding - req.total_debit_amount).quantize(Decimal("0.01"))
        supplier.modified_at = datetime.now(timezone.utc)
        await self.db.flush()

        from .unified_ledger import UnifiedAccountingLedgerService
        voucher = await UnifiedAccountingLedgerService.post_debit_note_to_gl(
            session=self.db,
            company_id=self.tenant.company_id,
            debit_note_id=dn_id,
            supplier_id=supplier.id,
            claim_amount=req.claim_amount,
            tax_amount=req.tax_amount or Decimal("0.00"),
            total_debit_amount=req.total_debit_amount,
            debit_note_no=dn_no,
            branch_id=self.tenant.branch_id,
        )

        from .outbox_service import OutboxService
        await OutboxService.record_event(
            session=self.db,
            target_channel="PURCHASE_DEBIT_NOTES",
            event_type="PURCHASE_DEBIT_NOTE_ISSUED",
            aggregate_type="PurchaseDebitNote",
            aggregate_id=dn_id,
            company_id=self.tenant.company_id,
            branch_id=self.tenant.branch_id,
            payload={
                "debit_note_no": dn_no,
                "identity_code": id_code,
                "supplier_id": supplier.id,
                "supplier_name": supplier.name,
                "receipt_id": req.receipt_id,
                "claim_amount": str(req.claim_amount),
                "tax_amount": str(req.tax_amount or Decimal("0.00")),
                "total_debit_amount": str(req.total_debit_amount),
                "voucher_id": voucher.id if voucher else None,
                "reason": req.reason,
            },
        )
        await self.db.commit()
        return {
            "id": dn_id,
            "debit_note_no": dn_no,
            "identity_code": id_code,
            "supplier_id": supplier.id,
            "receipt_id": req.receipt_id,
            "claim_amount": req.claim_amount,
            "tax_amount": req.tax_amount or Decimal("0.00"),
            "total_debit_amount": req.total_debit_amount,
            "status": req.status or "ISSUED",
            "reason": req.reason,
            "created_at": datetime.now(timezone.utc),
            "journal_voucher_id": voucher.id if voucher else None,
        }

    async def cancel_debit_note(
        self,
        debit_note_id: str,
        supplier_id: str,
        claim_amount: Decimal,
        tax_amount: Decimal,
        total_debit_amount: Decimal,
        debit_note_no: Optional[str] = None,
        reason: Optional[str] = None,
        cancelled_by: Optional[str] = None,
    ) -> dict:
        """
        Cancels a debit note, restoring supplier outstanding liability and posting
        a compensating reversal double-entry GL voucher (DEBIT_NOTE_CANCEL).
        """
        supplier = await self._get_supplier(supplier_id)

        from .unified_ledger import UnifiedAccountingLedgerService
        reversal_voucher = await UnifiedAccountingLedgerService.reverse_debit_note_gl(
            session=self.db,
            company_id=self.tenant.company_id,
            debit_note_id=debit_note_id,
            supplier_id=supplier.id,
            claim_amount=claim_amount,
            tax_amount=tax_amount or Decimal("0.00"),
            total_debit_amount=total_debit_amount,
            debit_note_no=debit_note_no,
            branch_id=self.tenant.branch_id,
            reason=reason,
            cancelled_by=cancelled_by,
        )

        supplier.outstanding = (supplier.outstanding + total_debit_amount).quantize(Decimal("0.01"))
        supplier.modified_at = datetime.now(timezone.utc)

        from .outbox_service import OutboxService
        await OutboxService.record_event(
            session=self.db,
            target_channel="PURCHASE_DEBIT_NOTES",
            event_type="PURCHASE_DEBIT_NOTE_CANCELLED",
            aggregate_type="PurchaseDebitNote",
            aggregate_id=debit_note_id,
            company_id=self.tenant.company_id,
            branch_id=self.tenant.branch_id,
            payload={
                "debit_note_no": debit_note_no or debit_note_id,
                "supplier_id": supplier.id,
                "total_debit_amount": str(total_debit_amount),
                "reversal_voucher_id": reversal_voucher.id if reversal_voucher else None,
                "reason": reason,
            },
        )
        await self.db.commit()
        return {
            "id": debit_note_id,
            "identity_code": debit_note_no or debit_note_id,
            "debit_note_no": debit_note_no or debit_note_id,
            "supplier_id": supplier.id,
            "receipt_id": None,
            "claim_amount": claim_amount,
            "tax_amount": tax_amount or Decimal("0.00"),
            "total_debit_amount": total_debit_amount,
            "status": "CANCELLED",
            "reason": reason,
            "created_at": datetime.now(timezone.utc),
            "journal_voucher_id": reversal_voucher.id if reversal_voucher else None,
        }

    # ─── Purchase Bills ─────────────────────────────────────────────────────
    async def create_purchase_bill(self, req: PurchaseBillCreate) -> dict:
        supplier = await self._get_supplier(req.supplier_id)
        tech_id, id_code = await IdentityEngine.allocate_internal(
            session=self.db,
            entity_type="PURCHASE_BILL",
            group_code="PUR",
            company_id=self.tenant.company_id,
            branch_id=self.tenant.branch_id,
            purpose="PURCHASE_BILL_CREATION",
        )
        bill_id = tech_id
        bill_no = req.bill_no or id_code

        # Register external supplier invoice number as sovereign alias
        if req.bill_no and req.bill_no != id_code:
            await IdentityEngine.register_alias(
                session=self.db,
                entity_type="PURCHASE_BILL",
                entity_id=bill_id,
                alias_code=req.bill_no,
                alias_type="SUPPLIER_INVOICE",
                source_system="SUPPLIER",
                canonical_identity_code=id_code,
                company_id=self.tenant.company_id,
                branch_id=self.tenant.branch_id,
                notes="External supplier invoice reference",
            )

        from .outbox_service import OutboxService
        await OutboxService.record_event(
            session=self.db,
            target_channel="PURCHASE_BILLS",
            event_type="PURCHASE_BILL_POSTED",
            aggregate_type="PurchaseBill",
            aggregate_id=bill_id,
            company_id=self.tenant.company_id,
            branch_id=self.tenant.branch_id,
            payload={
                "bill_no": bill_no,
                "identity_code": id_code,
                "supplier_id": supplier.id,
                "supplier_name": supplier.name,
                "receipt_id": req.receipt_id,
                "order_id": req.order_id,
                "taxable_amount": str(req.taxable_amount),
                "tax_amount": str(req.tax_amount),
                "total_amount": str(req.total_amount),
            },
        )
        bill_entity = PurchaseBill(
            id=bill_id,
            uuid=bill_id,
            bill_no=bill_no,
            identity_code=id_code,
            supplier_id=supplier.id,
            receipt_id=req.receipt_id,
            order_id=req.order_id,
            bill_date=req.bill_date or datetime.now(timezone.utc).date(),
            due_date=req.due_date,
            taxable_amount=req.taxable_amount,
            tax_amount=req.tax_amount,
            total_amount=req.total_amount,
            paid_amount=Decimal("0.00"),
            status="POSTED",
            notes=req.notes,
            company_id=self.tenant.company_id,
            branch_id=self.tenant.branch_id,
        )
        self.db.add(bill_entity)

        # If linked to a GRN, copy line items to PurchaseBillItem for 3-way match audit
        if req.receipt_id:
            from sqlalchemy.orm import selectinload
            grn_stmt = select(PurchaseReceipt).where(
                PurchaseReceipt.id == req.receipt_id,
                PurchaseReceipt.company_id == self.tenant.company_id,
            ).options(selectinload(PurchaseReceipt.items))
            grn_res = await self.db.execute(grn_stmt)
            grn = grn_res.scalars().first()
            if grn and grn.items:
                for grn_it in grn.items:
                    bill_it_id = IdentityEngine.generate_technical_id()
                    self.db.add(PurchaseBillItem(
                        id=bill_it_id,
                        uuid=bill_it_id,
                        bill_id=bill_id,
                        product_id=grn_it.product_id,
                        item_id=grn_it.item_id,
                        variant_id=grn_it.variant_id,
                        po_item_id=grn_it.purchase_order_line_id,
                        receipt_item_id=grn_it.id,
                        code=grn_it.code,
                        name=grn_it.name,
                        quantity=grn_it.quantity_received,
                        rate=grn_it.cost_price,
                        taxable_amount=(grn_it.cost_price * grn_it.quantity_received).quantize(Decimal("0.01")),
                        tax_amount=grn_it.tax_amount,
                        total_amount=grn_it.line_total,
                        company_id=self.tenant.company_id,
                        branch_id=self.tenant.branch_id,
                    ))

        # If linked to a GRN, reconcile provisional GRN inward liability before formal AP Bill posting
        if req.receipt_id and grn:
            grn_val = Decimal(str(grn.grand_total or 0.00))
            if grn_val > 0:
                supplier.outstanding = max(Decimal("0.00"), Decimal(str(supplier.outstanding or 0.00)) - grn_val).quantize(Decimal("0.01"))

        await self.db.flush()

        from .unified_ledger import UnifiedAccountingLedgerService
        voucher = await UnifiedAccountingLedgerService.post_purchase_bill_to_gl(
            session=self.db,
            company_id=self.tenant.company_id,
            bill_id=bill_id,
            branch_id=self.tenant.branch_id,
            created_by=getattr(self.tenant, "user_id", None),
        )

        from .outbox_service import OutboxService
        await OutboxService.record_event(
            session=self.db,
            target_channel="PURCHASE_BILLS",
            event_type="PURCHASE_BILL_POSTED",
            aggregate_type="PurchaseBill",
            aggregate_id=bill_id,
            company_id=self.tenant.company_id,
            branch_id=self.tenant.branch_id,
            payload={
                "bill_no": bill_no,
                "identity_code": id_code,
                "supplier_id": supplier.id,
                "supplier_name": supplier.name,
                "receipt_id": req.receipt_id,
                "order_id": req.order_id,
                "taxable_amount": str(req.taxable_amount),
                "tax_amount": str(req.tax_amount),
                "total_amount": str(req.total_amount),
                "journal_voucher_id": voucher.id if voucher else None,
            },
        )
        # Advance PO status to COMPLETED if linked to PO
        target_po_ref = req.order_id or (grn.order_id if (req.receipt_id and 'grn' in locals() and grn) else None)
        if target_po_ref:
            try:
                po_bill_stmt = select(PurchaseOrder).where(
                    (PurchaseOrder.id == target_po_ref) | (PurchaseOrder.order_no == target_po_ref) | (PurchaseOrder.identity_code == target_po_ref),
                    PurchaseOrder.company_id == self.tenant.company_id,
                    PurchaseOrder.is_deleted == False,
                )
                po_bill_res = await self.db.execute(po_bill_stmt)
                po_obj = po_bill_res.scalars().first()
                if po_obj and po_obj.status in ("CONFIRMED", "RECEIVED", "PARTIALLY_RECEIVED"):
                    po_obj.status = "COMPLETED"
            except Exception:
                pass

        await self.db.commit()
        return {
            "id": bill_id,
            "bill_no": bill_no,
            "identity_code": id_code,
            "supplier_id": supplier.id,
            "receipt_id": req.receipt_id,
            "order_id": req.order_id,
            "bill_date": req.bill_date or datetime.now(timezone.utc).date(),
            "due_date": req.due_date,
            "taxable_amount": req.taxable_amount,
            "tax_amount": req.tax_amount,
            "total_amount": req.total_amount,
            "paid_amount": Decimal("0.00"),
            "status": "POSTED",
            "notes": req.notes,
            "journal_voucher_id": voucher.id if voucher else None,
        }

    async def cancel_purchase_bill(
        self,
        bill_id: str,
        reason: Optional[str] = None,
        cancelled_by: Optional[str] = None,
    ) -> dict:
        """
        Cancel a purchase bill, reversing GL entries and restoring supplier liability.
        """
        bill = await self.get_purchase_bill(bill_id)
        if (bill.status or "").upper() == "CANCELLED":
            raise HTTPException(status_code=400, detail="Purchase bill is already cancelled.")

        from .unified_ledger import UnifiedAccountingLedgerService
        reversal_voucher = await UnifiedAccountingLedgerService.reverse_purchase_bill_gl(
            session=self.db,
            company_id=self.tenant.company_id,
            bill_id=bill_id,
            branch_id=self.tenant.branch_id,
            reason=reason,
            cancelled_by=cancelled_by,
        )

        bill.status = "CANCELLED"
        bill.cancellation_reason = reason
        bill.modified_at = datetime.now(timezone.utc)
        self.db.add(bill)

        from .outbox_service import OutboxService
        await OutboxService.record_event(
            session=self.db,
            target_channel="PURCHASE_BILLS",
            event_type="PURCHASE_BILL_CANCELLED",
            aggregate_type="PurchaseBill",
            aggregate_id=bill_id,
            company_id=self.tenant.company_id,
            branch_id=self.tenant.branch_id,
            payload={
                "bill_no": bill.bill_no,
                "supplier_id": bill.supplier_id,
                "total_amount": str(bill.total_amount),
                "reversal_voucher_id": reversal_voucher.id if reversal_voucher else None,
                "reason": reason,
            },
        )
        await self.db.commit()
        return {
            "id": bill.id,
            "bill_no": bill.bill_no,
            "status": "CANCELLED",
            "cancellation_reason": reason,
            "reversal_voucher_id": reversal_voucher.id if reversal_voucher else None,
        }

    async def list_purchase_bills(
        self,
        supplier_id: Optional[str] = None,
        status: Optional[str] = None,
    ) -> list[PurchaseBill]:
        """
        List purchase bills for the tenant, optionally filtered by supplier and status.
        """
        stmt = select(PurchaseBill).where(
            PurchaseBill.company_id == self.tenant.company_id,
            PurchaseBill.is_deleted == False,
        )
        if supplier_id:
            supplier_ids = await self._resolve_supplier_aliases(supplier_id)
            stmt = stmt.where(PurchaseBill.supplier_id.in_(supplier_ids))
        if status:
            statuses = [s.strip().upper() for s in status.split(",") if s.strip()]
            if statuses:
                stmt = stmt.where(PurchaseBill.status.in_(statuses))
        if self.tenant.branch_id:
            stmt = stmt.where(
                or_(
                    PurchaseBill.branch_id == self.tenant.branch_id,
                    PurchaseBill.branch_id.is_(None),
                )
            )
        stmt = stmt.order_by(
            PurchaseBill.bill_date.desc().nullslast(),
            PurchaseBill.created_at.desc(),
        )
        res = await self.db.execute(stmt)
        return list(res.scalars().all())

    async def get_purchase_bill(self, bill_id: str) -> PurchaseBill:
        """
        Retrieve a specific purchase bill by ID for the tenant.
        """
        stmt = select(PurchaseBill).where(
            PurchaseBill.id == bill_id,
            PurchaseBill.company_id == self.tenant.company_id,
            PurchaseBill.is_deleted == False,
        )
        res = await self.db.execute(stmt)
        bill = res.scalars().first()
        if not bill:
            raise HTTPException(status_code=404, detail="Purchase bill not found.")
        return bill
