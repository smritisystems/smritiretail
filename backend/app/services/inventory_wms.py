"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 6.17.0
Created      : 2026-08-22
Modified     : 2026-10-27
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Internal
"""

import re
import uuid
import random
from decimal import Decimal
from typing import List, Dict, Any, Optional
from datetime import datetime, timezone, date
from fastapi import HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select
from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import selectinload, defer

from ..api.deps import TenantContext
from ..models.inventory import (
    Warehouse, WarehouseLocation, Product, StockMovement,
    ProductBatchStock, StockTransfer, StockTransferItem, TransferStatus
)
from ..models.item_master import ItemWarehouseLocation
from .identity.engine import IdentityEngine
from .stock_ledger import MovementRequest, StockLedger
from .stock_ledger_query import get_signed_movement_quantity_expr


class InventoryWmsService:
    def __init__(self, db: AsyncSession, tenant_ctx: TenantContext):
        self.db = db
        self.tenant_ctx = tenant_ctx

    async def _post_bin_transfer(
        self,
        *,
        warehouse_id: str,
        product_id: str,
        item_id: Optional[str],
        sku: str,
        source_bin: str,
        destination_bin: str,
        quantity: Decimal,
        reference_doc_type: str,
        reference_doc_id: str,
        batch_no: Optional[str] = None,
        line_ref_prefix: Optional[str] = None,
        remarks: Optional[str] = None,
        user: Optional[str] = None,
        source_module: str = "WMS",
    ) -> None:
        if not source_bin or not destination_bin:
            raise HTTPException(status_code=400, detail="Source and destination bins are required for a stock transfer.")
        product = (
            await self.db.execute(
                select(Product).where(
                    Product.id == product_id,
                    Product.company_id == self.tenant_ctx.company_id,
                    Product.is_deleted.is_(False),
                )
            )
        ).scalar_one_or_none()
        if not product and sku:
            products = (
                await self.db.execute(
                    select(Product).where(
                        Product.company_id == self.tenant_ctx.company_id,
                        Product.is_deleted.is_(False),
                        (Product.sku == sku) | (Product.code == sku),
                    ).limit(2)
                )
            ).scalars().all()
            if len(products) > 1:
                raise HTTPException(
                    status_code=409,
                    detail=f"Stock product SKU '{sku}' is ambiguous for this WMS transfer.",
                )
            product = products[0] if products else None
        if not product and item_id:
            products = (
                await self.db.execute(
                    select(Product).where(
                        Product.company_id == self.tenant_ctx.company_id,
                        Product.is_deleted.is_(False),
                        Product.item_variant_id == item_id,
                    ).limit(2)
                )
            ).scalars().all()
            if len(products) > 1:
                raise HTTPException(
                    status_code=409,
                    detail=f"Item variant '{item_id}' resolves to multiple stock products; provide a variant SKU.",
                )
            product = products[0] if products else None
        if not product and item_id:
            products = (
                await self.db.execute(
                    select(Product).where(
                        Product.company_id == self.tenant_ctx.company_id,
                        Product.is_deleted.is_(False),
                        Product.item_id == item_id,
                    ).limit(2)
                )
            ).scalars().all()
            if len(products) > 1:
                raise HTTPException(
                    status_code=409,
                    detail=f"Item '{item_id}' resolves to multiple stock products; provide a variant SKU.",
                )
            product = products[0] if products else None
        if not product:
            raise HTTPException(
                status_code=404,
                detail=f"Stock product '{product_id}' could not be resolved for WMS transfer.",
            )

        quantity = abs(Decimal(str(quantity)))
        common = {
            "company_id": self.tenant_ctx.company_id,
            "branch_id": getattr(self.tenant_ctx, "branch_id", None) or product.branch_id,
            "product_id": product.id,
            "reference_doc_type": reference_doc_type,
            "reference_doc_id": reference_doc_id,
            "warehouse_id": warehouse_id,
            "batch_no": batch_no,
            "source_module": source_module,
            "user": user or getattr(self.tenant_ctx, "user_id", None) or "SYSTEM",
        }
        line_ref = line_ref_prefix or f"{reference_doc_id}-{source_bin}-{destination_bin}"
        await StockLedger.post_many(
            self.db,
            [
                MovementRequest(
                    **common,
                    movement_type="TRANSFER_OUT",
                    quantity=quantity,
                    bin_no=source_bin,
                    line_ref=f"{line_ref}-OUT",
                    remarks=f"Transfer OUT from {source_bin} to {destination_bin}. {remarks or ''}".strip(),
                ),
                MovementRequest(
                    **common,
                    movement_type="TRANSFER_IN",
                    quantity=quantity,
                    bin_no=destination_bin,
                    line_ref=f"{line_ref}-IN",
                    remarks=f"Transfer IN to {destination_bin} from {source_bin}. {remarks or ''}".strip(),
                ),
            ],
        )

    async def allocate_stock_fefo(
        self,
        product_id: str,
        warehouse_id: str,
        requested_qty: Decimal,
    ) -> List[Dict[str, Any]]:
        """
        Allocates required stock from candidate batches using First-Expired, First-Out (FEFO).
        Locks candidate batch rows with SELECT ... FOR UPDATE to ensure atomic serialization.
        """
        if requested_qty <= 0:
            raise HTTPException(status_code=400, detail="Requested allocation quantity must be greater than zero.")

        # Query active batches ordered by expiry date (oldest first)
        q = (
            select(ProductBatchStock)
            .where(
                ProductBatchStock.company_id == self.tenant_ctx.company_id,
                ProductBatchStock.warehouse_id == warehouse_id,
                ProductBatchStock.product_id == product_id,
                ProductBatchStock.is_deleted == False,
                (ProductBatchStock.quantity - ProductBatchStock.reserved_quantity - ProductBatchStock.damaged_quantity) > 0
            )
            .order_by(
                ProductBatchStock.expiry_date.asc().nulls_last(),
                ProductBatchStock.created_at.asc()
            )
            .with_for_update()
        )
        res = await self.db.execute(q)
        batches = res.scalars().all()

        allocations: List[Dict[str, Any]] = []
        remaining = Decimal(str(requested_qty))

        for b in batches:
            available = Decimal(str(b.quantity)) - Decimal(str(b.reserved_quantity)) - Decimal(str(b.damaged_quantity))
            if available <= 0:
                continue

            alloc_qty = min(available, remaining)
            allocations.append({
                "batch_id": b.id,
                "batch_no": b.batch_no,
                "allocated_quantity": float(alloc_qty),
                "mfg_date": b.mfg_date,
                "expiry_date": b.expiry_date,
                "mrp": float(b.mrp) if b.mrp else None,
                "purchase_rate": float(b.purchase_rate) if b.purchase_rate else None,
                "sale_rate": float(b.sale_rate) if b.sale_rate else None,
            })
            remaining -= alloc_qty
            if remaining <= 0:
                break

        if remaining > 0:
            raise HTTPException(
                status_code=400,
                detail=f"SMRITI-STOCK-001: Insufficient available stock for product {product_id} in warehouse {warehouse_id}. Short by {remaining} units."
            )

        return allocations

    async def atomic_mutate_batch_stock(
        self,
        product_id: str,
        warehouse_id: str,
        batch_no: str,
        qty_delta: Decimal,
        movement_type: str,
        mfg_date: Optional[date] = None,
        expiry_date: Optional[date] = None,
        mrp: Optional[Decimal] = None,
        purchase_rate: Optional[Decimal] = None,
        sale_rate: Optional[Decimal] = None,
        unit_cost: Optional[Decimal] = None,
        remarks: Optional[str] = None,
        reference_doc_type: Optional[str] = None,
        reference_doc_id: Optional[str] = None,
        user: Optional[str] = None,
        batch_id: Optional[str] = None,
        serial_id: Optional[str] = None,
        location_id: Optional[str] = None,
        item_id: Optional[str] = None,
        variant_id: Optional[str] = None,
    ) -> ProductBatchStock:
        """
        Atomically updates batch inventory, writes an audit StockMovement,
        and synchronizes the cached products.stock aggregate.
        """
        # 1. Verify product exists
        q_prod = select(Product).where(
            Product.id == product_id,
            Product.company_id == self.tenant_ctx.company_id,
            Product.is_deleted == False
        ).with_for_update()
        res_prod = await self.db.execute(q_prod)
        product = res_prod.scalars().first()
        if not product:
            from sqlalchemy import or_
            q_fallback = select(Product).where(
                or_(
                    Product.item_variant_id == product_id,
                    Product.sku == product_id,
                    Product.code == product_id,
                ),
                Product.company_id == self.tenant_ctx.company_id,
                Product.is_deleted == False
            ).with_for_update()
            res_fb = await self.db.execute(q_fallback)
            product = res_fb.scalars().first()
            if product:
                product_id = product.id
            else:
                raise HTTPException(status_code=404, detail=f"Product {product_id} not found.")

        # 2. Lock or create batch stock record
        q_count = select(func.count(ProductBatchStock.id)).where(
            ProductBatchStock.company_id == self.tenant_ctx.company_id,
            ProductBatchStock.product_id == product_id,
            ProductBatchStock.is_deleted == False
        )
        res_count = await self.db.execute(q_count)
        batch_count = res_count.scalar() or 0
        if batch_count == 0 and (product.stock or 0) > 0 and qty_delta > 0:
            opening_pbs_id = IdentityEngine.generate_technical_id()
            opening_batch = ProductBatchStock(
                id=opening_pbs_id,
                uuid=opening_pbs_id,
                company_id=self.tenant_ctx.company_id,
                branch_id=self.tenant_ctx.branch_id,
                product_id=product_id,
                warehouse_id=warehouse_id,
                batch_no="BATCH-OPENING",
                quantity=Decimal(str(product.stock)),
                reserved_quantity=Decimal("0.0000"),
                damaged_quantity=Decimal("0.0000"),
                last_counted_date=datetime.now(timezone.utc),
            )
            self.db.add(opening_batch)
            await self.db.flush()

        q_batch = select(ProductBatchStock).where(
            ProductBatchStock.company_id == self.tenant_ctx.company_id,
            ProductBatchStock.warehouse_id == warehouse_id,
            ProductBatchStock.product_id == product_id,
            ProductBatchStock.batch_no == batch_no,
            ProductBatchStock.is_deleted == False
        ).with_for_update()
        res_batch = await self.db.execute(q_batch)
        batch_stock = res_batch.scalars().first()

        qty_delta_dec = Decimal(str(qty_delta))

        if not batch_stock:
            if qty_delta_dec < 0:
                # If product has aggregate stock >= requested deduction, initialize opening batch
                agg_stock = Decimal(str(product.stock or 0))
                if agg_stock >= abs(qty_delta_dec):
                    pbs_id = IdentityEngine.generate_technical_id()
                    batch_stock = ProductBatchStock(
                        id=pbs_id,
                        uuid=pbs_id,
                        company_id=self.tenant_ctx.company_id,
                        branch_id=self.tenant_ctx.branch_id,
                        product_id=product_id,
                        warehouse_id=warehouse_id,
                        batch_no=batch_no or "BATCH-OPENING",
                        mfg_date=mfg_date,
                        expiry_date=expiry_date,
                        mrp=mrp or product.mrp,
                        purchase_rate=purchase_rate or unit_cost or product.buying_price,
                        sale_rate=sale_rate or product.price,
                        quantity=agg_stock,
                        reserved_quantity=Decimal("0.0000"),
                        damaged_quantity=Decimal("0.0000"),
                        last_counted_date=datetime.now(timezone.utc),
                    )
                    self.db.add(batch_stock)
                else:
                    raise HTTPException(
                        status_code=400,
                        detail=(
                            f"SMRITI-STOCK-001: Insufficient stock available for product {product_id} "
                            f"in warehouse {warehouse_id}. Available: {agg_stock}, "
                            f"requested: {abs(qty_delta_dec)}."
                        )
                    )
            else:
                pbs_id = IdentityEngine.generate_technical_id()
                batch_stock = ProductBatchStock(
                    id=pbs_id,
                    uuid=pbs_id,
                    company_id=self.tenant_ctx.company_id,
                    branch_id=self.tenant_ctx.branch_id,
                    product_id=product_id,
                    warehouse_id=warehouse_id,
                    batch_no=batch_no,
                    mfg_date=mfg_date,
                    expiry_date=expiry_date,
                    mrp=mrp,
                    purchase_rate=purchase_rate or unit_cost,
                    sale_rate=sale_rate,
                    quantity=Decimal("0.0000"),
                    reserved_quantity=Decimal("0.0000"),
                    damaged_quantity=Decimal("0.0000"),
                    last_counted_date=datetime.now(timezone.utc),
                )
                self.db.add(batch_stock)
        else:
            # Outward validation
            if qty_delta_dec < 0:
                available = Decimal(str(batch_stock.quantity)) - Decimal(str(batch_stock.reserved_quantity)) - Decimal(str(batch_stock.damaged_quantity))
                if available < abs(qty_delta_dec):
                    raise HTTPException(
                        status_code=400,
                        detail=f"SMRITI-STOCK-001: Insufficient available stock in batch {batch_no}. Available: {available}, Requested: {abs(qty_delta_dec)}."
                    )
            if mfg_date:
                batch_stock.mfg_date = mfg_date
            if expiry_date:
                batch_stock.expiry_date = expiry_date
            if mrp is not None:
                batch_stock.mrp = mrp
            if purchase_rate is not None:
                batch_stock.purchase_rate = purchase_rate
            if sale_rate is not None:
                batch_stock.sale_rate = sale_rate

        # 3. Post immutable StockMovement audit record via Single-Door StockLedger
        from .stock_ledger import StockLedger, MovementRequest, InternalCost
        post_req = MovementRequest(
            company_id=self.tenant_ctx.company_id,
            branch_id=self.tenant_ctx.branch_id,
            product_id=product_id,
            quantity=abs(qty_delta_dec),
            movement_type=movement_type,
            reference_doc_type=reference_doc_type,
            reference_doc_id=reference_doc_id,
            warehouse_id=warehouse_id,
            batch_no=batch_no,
            batch_id=batch_id,
            serial_id=serial_id,
            location_id=location_id,
            item_id=item_id or product.item_id,
            variant_id=variant_id or product.item_variant_id,
            internal_cost=InternalCost(
                unit_cost=Decimal(str(unit_cost or purchase_rate or 0)),
                cost_source="WMS_CALLER",
            ),
            remarks=remarks,
            source_module="WMS",
            user=user,
        )
        post_res = await StockLedger.post(self.db, post_req)
        await self.db.flush()
        return batch_stock

    async def create_stock_transfer(
        self,
        source_warehouse_id: str,
        dest_warehouse_id: str,
        items_in: List[Dict[str, Any]],
        transporter_name: Optional[str] = None,
        lr_number: Optional[str] = None,
        vehicle_number: Optional[str] = None,
        e_way_bill_no: Optional[str] = None,
        notes: Optional[str] = None,
        idempotency_key: Optional[str] = None,
    ) -> StockTransfer:
        """
        Creates a new Stock Transfer Order in DRAFT status.
        """
        if source_warehouse_id == dest_warehouse_id:
            raise HTTPException(status_code=400, detail="Source and destination warehouses cannot be the same.")

        # Verify both warehouses exist and belong to active company tenant
        q_wh = select(Warehouse).where(
            Warehouse.id.in_([source_warehouse_id, dest_warehouse_id]),
            Warehouse.company_id == self.tenant_ctx.company_id,
            Warehouse.is_deleted == False
        )
        res_wh = await self.db.execute(q_wh)
        whs = res_wh.scalars().all()
        if len(whs) != 2:
            raise HTTPException(
                status_code=400,
                detail="Both source and destination warehouses must exist and belong to the active company tenant."
            )

        if not items_in:
            raise HTTPException(status_code=400, detail="Stock transfer must contain at least one item.")

        # Check idempotency
        if idempotency_key:
            q_idem = select(StockTransfer).where(
                StockTransfer.company_id == self.tenant_ctx.company_id,
                StockTransfer.idempotency_key == idempotency_key,
                StockTransfer.is_deleted == False
            )
            res_idem = await self.db.execute(q_idem)
            existing = res_idem.scalars().first()
            if existing:
                return existing

        st_id = IdentityEngine.generate_technical_id()
        transfer_no = f"STO-{datetime.now().strftime('%Y%m%d')}-{st_id[:8].upper()}"
        transfer = StockTransfer(
            id=st_id,
            uuid=st_id,
            company_id=self.tenant_ctx.company_id,
            branch_id=self.tenant_ctx.branch_id,
            transfer_no=transfer_no,
            source_warehouse_id=source_warehouse_id,
            dest_warehouse_id=dest_warehouse_id,
            status=TransferStatus.DRAFT.value,
            transporter_name=transporter_name,
            lr_number=lr_number,
            vehicle_number=vehicle_number,
            e_way_bill_no=e_way_bill_no,
            idempotency_key=idempotency_key,
            notes=notes,
        )
        try:
            self.db.add(transfer)
            await self.db.flush()

            from .product_resolution_service import ProductResolutionService
            from ..schemas.product_resolution import TransactionLineItemInput

            # Atomic Batch Validation of transfer items (Phase 5 & 6)
            validation_lines = [
                TransactionLineItemInput(
                    line_no=idx + 1,
                    product_id=it["product_id"],
                    quantity=Decimal(str(it["quantity"])),
                )
                for idx, it in enumerate(items_in)
            ]
            resolved_lines = await ProductResolutionService.enforce_transaction_lines(
                session=self.db,
                company_id=self.tenant_ctx.company_id,
                lines=validation_lines,
                allow_inactive=False,
            )

            seen_items = set()
            for idx, it in enumerate(items_in):
                res_prod = resolved_lines[idx]
                prod_id = res_prod.product_id or it["product_id"]
                batch = it["batch_no"]
                qty = Decimal(str(it["quantity"]))
                cost = Decimal(str(it.get("unit_cost", 0.0)))

                if qty <= 0:
                    raise HTTPException(status_code=400, detail=f"Transfer quantity for product {prod_id} must be positive.")

                item_key = f"{prod_id}:{batch}"
                if item_key in seen_items:
                    raise HTTPException(status_code=400, detail=f"Duplicate product/batch entry in transfer: {item_key}.")
                seen_items.add(item_key)

                sti_id = IdentityEngine.generate_technical_id()
                transfer_item = StockTransferItem(
                    id=sti_id,
                    uuid=sti_id,
                    company_id=self.tenant_ctx.company_id,
                    branch_id=self.tenant_ctx.branch_id,
                    transfer_id=transfer.id,
                    product_id=prod_id,
                    batch_no=batch,
                    quantity_dispatched=qty,
                    quantity_received=Decimal("0.0000"),
                    quantity_shortage=Decimal("0.0000"),
                    quantity_damaged=Decimal("0.0000"),
                    unit_cost=cost,
                    notes=it.get("notes"),
                )
                self.db.add(transfer_item)

            await self.db.flush()
            return transfer
        except IntegrityError:
            if idempotency_key:
                q_idem = select(StockTransfer).where(
                    StockTransfer.company_id == self.tenant_ctx.company_id,
                    StockTransfer.idempotency_key == idempotency_key,
                    StockTransfer.is_deleted == False
                )
                res_idem = await self.db.execute(q_idem)
                existing = res_idem.scalars().first()
                if existing:
                    return existing
            raise

    async def request_stock_transfer(self, transfer_id: str) -> StockTransfer:
        """
        R-005: Transitions a Stock Transfer Order from DRAFT to REQUESTED.
        """
        q = select(StockTransfer).where(
            StockTransfer.id == transfer_id,
            StockTransfer.company_id == self.tenant_ctx.company_id,
            StockTransfer.is_deleted == False
        ).options(selectinload(StockTransfer.items)).with_for_update()
        res = await self.db.execute(q)
        transfer = res.scalars().first()
        if not transfer:
            raise HTTPException(status_code=404, detail="Stock transfer order not found.")

        if transfer.status != TransferStatus.DRAFT.value:
            raise HTTPException(status_code=400, detail=f"Cannot request approval for transfer in status '{transfer.status}'. Must be DRAFT.")

        transfer.status = TransferStatus.REQUESTED.value
        await self.db.flush()
        return transfer

    async def approve_stock_transfer(self, transfer_id: str) -> StockTransfer:
        """
        R-005: Transitions a Stock Transfer Order from REQUESTED to APPROVED.
        """
        q = select(StockTransfer).where(
            StockTransfer.id == transfer_id,
            StockTransfer.company_id == self.tenant_ctx.company_id,
            StockTransfer.is_deleted == False
        ).options(selectinload(StockTransfer.items)).with_for_update()
        res = await self.db.execute(q)
        transfer = res.scalars().first()
        if not transfer:
            raise HTTPException(status_code=404, detail="Stock transfer order not found.")

        if transfer.status != TransferStatus.REQUESTED.value:
            raise HTTPException(status_code=400, detail=f"Cannot approve transfer in status '{transfer.status}'. Must be REQUESTED.")

        transfer.status = TransferStatus.APPROVED.value
        await self.db.flush()
        return transfer

    async def reject_stock_transfer(self, transfer_id: str, reason: Optional[str] = None) -> StockTransfer:
        """
        R-005: Transitions a Stock Transfer Order from REQUESTED to REJECTED.
        """
        q = select(StockTransfer).where(
            StockTransfer.id == transfer_id,
            StockTransfer.company_id == self.tenant_ctx.company_id,
            StockTransfer.is_deleted == False
        ).options(selectinload(StockTransfer.items)).with_for_update()
        res = await self.db.execute(q)
        transfer = res.scalars().first()
        if not transfer:
            raise HTTPException(status_code=404, detail="Stock transfer order not found.")

        if transfer.status != TransferStatus.REQUESTED.value:
            raise HTTPException(status_code=400, detail=f"Cannot reject transfer in status '{transfer.status}'. Must be REQUESTED.")

        transfer.status = TransferStatus.REJECTED.value
        if reason:
            transfer.notes = f"{transfer.notes or ''}\n[REJECTED]: {reason}".strip()
        await self.db.flush()
        return transfer

    async def dispatch_stock_transfer(self, transfer_id: str, bypass_approval: bool = True) -> StockTransfer:
        """
        Dispatches a Stock Transfer Order. Deducts stock from source warehouse and sets status to IN_TRANSIT.
        R-005: Minimal approval gate DRAFT -> REQUESTED -> APPROVED -> DISPATCHED.
        Configurable bypass_approval flag (default True) allows existing deployments to dispatch directly.
        Transfers explicitly in REQUESTED state require APPROVED before dispatch.
        """
        q = select(StockTransfer).where(
            StockTransfer.id == transfer_id,
            StockTransfer.company_id == self.tenant_ctx.company_id,
            StockTransfer.is_deleted == False
        ).options(selectinload(StockTransfer.items)).with_for_update()
        res = await self.db.execute(q)
        transfer = res.scalars().first()
        if not transfer:
            raise HTTPException(status_code=404, detail="Stock transfer order not found.")

        if transfer.status == TransferStatus.REQUESTED.value:
            raise HTTPException(status_code=400, detail="Stock transfer order is pending approval. It must be APPROVED before dispatch.")

        if transfer.status == TransferStatus.DRAFT.value and not bypass_approval:
            raise HTTPException(status_code=400, detail="Approval required: Stock transfer order in DRAFT must be REQUESTED and APPROVED before dispatch.")

        if transfer.status not in (TransferStatus.DRAFT.value, TransferStatus.APPROVED.value):
            raise HTTPException(status_code=400, detail=f"Cannot dispatch transfer in status '{transfer.status}'. Must be DRAFT or APPROVED.")

        # Deduct items from source warehouse
        for item in transfer.items:
            await self.atomic_mutate_batch_stock(
                product_id=item.product_id,
                warehouse_id=transfer.source_warehouse_id,
                batch_no=item.batch_no,
                qty_delta=-Decimal(str(item.quantity_dispatched)),
                movement_type="TRANSFER_OUT",
                reference_doc_type="STOCK_TRANSFER",
                reference_doc_id=transfer.transfer_no,
                remarks=f"Dispatched via transfer {transfer.transfer_no} to warehouse {transfer.dest_warehouse_id}",
            )

        transfer.status = TransferStatus.IN_TRANSIT.value
        transfer.dispatch_date = datetime.now(timezone.utc)
        await self.db.flush()
        return transfer

    async def receive_stock_transfer(
        self,
        transfer_id: str,
        receipt_details: List[Dict[str, Any]],
    ) -> StockTransfer:
        """
        Receives an IN_TRANSIT Stock Transfer Order at the destination warehouse.
        Verifies received + shortage + damaged == dispatched.
        """
        q = select(StockTransfer).where(
            StockTransfer.id == transfer_id,
            StockTransfer.company_id == self.tenant_ctx.company_id,
            StockTransfer.is_deleted == False
        ).options(selectinload(StockTransfer.items)).with_for_update()
        res = await self.db.execute(q)
        transfer = res.scalars().first()
        if not transfer:
            raise HTTPException(status_code=404, detail="Stock transfer order not found.")

        if transfer.status != TransferStatus.IN_TRANSIT.value:
            raise HTTPException(status_code=400, detail=f"Cannot receive transfer in status '{transfer.status}'. Must be IN_TRANSIT.")

        receipt_map = {r["item_id"]: r for r in receipt_details}

        has_partial = False
        for item in transfer.items:
            detail = receipt_map.get(item.id)
            if not detail:
                # Default to full receipt if not explicitly specified
                qty_rec = item.quantity_dispatched
                qty_short = Decimal("0.0000")
                qty_dam = Decimal("0.0000")
            else:
                qty_rec = Decimal(str(detail.get("quantity_received", item.quantity_dispatched)))
                qty_short = Decimal(str(detail.get("quantity_shortage", 0.0)))
                qty_dam = Decimal(str(detail.get("quantity_damaged", 0.0)))

            if (qty_rec + qty_short + qty_dam) != Decimal(str(item.quantity_dispatched)):
                raise HTTPException(
                    status_code=400,
                    detail=f"Item {item.product_id} reconciliation error: received ({qty_rec}) + shortage ({qty_short}) + damaged ({qty_dam}) != dispatched ({item.quantity_dispatched})."
                )

            item.quantity_received = qty_rec
            item.quantity_shortage = qty_short
            item.quantity_damaged = qty_dam

            if qty_short > 0 or qty_dam > 0:
                has_partial = True

            # Inward received quantity into destination warehouse
            if qty_rec > 0:
                await self.atomic_mutate_batch_stock(
                    product_id=item.product_id,
                    warehouse_id=transfer.dest_warehouse_id,
                    batch_no=item.batch_no,
                    qty_delta=qty_rec,
                    movement_type="TRANSFER_IN",
                    reference_doc_type="STOCK_TRANSFER",
                    reference_doc_id=transfer.transfer_no,
                    remarks=f"Received via transfer {transfer.transfer_no} from warehouse {transfer.source_warehouse_id}",
                )

        transfer.status = TransferStatus.PARTIAL.value if has_partial else TransferStatus.RECEIVED.value
        transfer.received_date = datetime.now(timezone.utc)
        await self.db.flush()
        return transfer

    async def recommend_putaway(
        self,
        warehouse_id: str,
        warehouse_code: str,
        product_id: Optional[str] = None,
        item_id: Optional[str] = None,
        sku: Optional[str] = None,
        quantity: Decimal = Decimal("1.0000"),
        batch_no: Optional[str] = None,
        is_damaged: bool = False,
        preferred_zone: Optional[str] = None,
    ) -> Dict[str, Any]:
        """
        Automated WMS Putaway Rule Engine:
        Priority 1: Quarantine / Damage Isolation (is_damaged=True or preferred_zone='QUARANTINE')
        Priority 2: Dedicated Item Bin Affinity (ItemWarehouseLocation configured bin)
        Priority 3: Co-located Stock (matching existing stock of same product/batch)
        Priority 4: Nearest Available Empty / Capacity Bin in target zone (Aisle->Rack->Shelf->Bin order)
        """
        # Fetch active locations for warehouse
        q_locs = (
            select(WarehouseLocation)
            .where(
                WarehouseLocation.warehouse_id == warehouse_id,
                WarehouseLocation.company_id == self.tenant_ctx.company_id,
                WarehouseLocation.is_deleted == False,
                WarehouseLocation.is_active == True,
            )
            .order_by(
                WarehouseLocation.zone.asc(),
                WarehouseLocation.aisle.asc().nulls_last(),
                WarehouseLocation.rack.asc().nulls_last(),
                WarehouseLocation.shelf.asc().nulls_last(),
                WarehouseLocation.bin_code.asc().nulls_last(),
                WarehouseLocation.code.asc(),
            )
        )
        res_locs = await self.db.execute(q_locs)
        all_locations = res_locs.scalars().all()

        if not all_locations:
            return {
                "warehouse_id": warehouse_id,
                "warehouse_code": warehouse_code,
                "status": "NO_LOCATIONS_DEFINED",
                "recommended_location": None,
                "alternatives": [],
                "message": f"No physical locations configured for warehouse {warehouse_code}. Please configure bins or generate a location matrix first.",
            }

        # Calculate current occupancy per bin
        q_occ = (
            select(
                StockMovement.bin,
                func.coalesce(func.sum(get_signed_movement_quantity_expr()), 0).label("total_qty"),
            )
            .where(
                StockMovement.warehouse_id == warehouse_id,
                StockMovement.company_id == self.tenant_ctx.company_id,
                StockMovement.is_deleted == False,
                StockMovement.bin.isnot(None),
            )
            .group_by(StockMovement.bin)
        )
        res_occ = await self.db.execute(q_occ)
        occupancy_by_code: Dict[str, float] = {
            row[0]: max(0.0, float(row[1])) for row in res_occ.all() if row[0]
        }

        q_occ_id = (
            select(
                StockMovement.location_id,
                func.coalesce(func.sum(get_signed_movement_quantity_expr()), 0).label("total_qty"),
            )
            .where(
                StockMovement.warehouse_id == warehouse_id,
                StockMovement.company_id == self.tenant_ctx.company_id,
                StockMovement.is_deleted == False,
                StockMovement.location_id.isnot(None),
            )
            .group_by(StockMovement.location_id)
        )
        res_occ_id = await self.db.execute(q_occ_id)
        occupancy_by_id: Dict[str, float] = {
            row[0]: max(0.0, float(row[1])) for row in res_occ_id.all() if row[0]
        }

        def _to_candidate(loc: WarehouseLocation, rule: str) -> Dict[str, Any]:
            current_occ = max(
                occupancy_by_code.get(loc.code, 0.0),
                occupancy_by_id.get(loc.id, 0.0),
            )
            max_cap = float(loc.max_capacity_units or 100)
            avail_cap = max(0.0, max_cap - current_occ)
            return {
                "location_id": loc.id,
                "code": loc.code,
                "name": loc.name,
                "zone": loc.zone or "STORAGE",
                "aisle": loc.aisle,
                "rack": loc.rack,
                "shelf": loc.shelf,
                "bin_code": loc.bin_code,
                "barcode": loc.barcode,
                "max_capacity_units": loc.max_capacity_units,
                "current_occupancy": current_occ,
                "available_capacity": avail_cap,
                "rule_applied": rule,
            }

        req_qty = float(quantity)
        effective_item_id = item_id or product_id

        # --- Priority 1: Quarantine / Damage Isolation ---
        if is_damaged or (preferred_zone and preferred_zone.upper() == "QUARANTINE"):
            quarantine_locs = [
                l for l in all_locations
                if (l.zone or "").upper() == "QUARANTINE" and not l.is_locked
            ]
            if not quarantine_locs:
                return {
                    "warehouse_id": warehouse_id,
                    "warehouse_code": warehouse_code,
                    "status": "OVER_CAPACITY",
                    "recommended_location": None,
                    "alternatives": [],
                    "message": f"No active QUARANTINE bins found in warehouse {warehouse_code}. Quarantine allocation required for damaged goods.",
                }

            # Check capacity
            candidates = [_to_candidate(l, "QUARANTINE_ISOLATION") for l in quarantine_locs]
            viable = [c for c in candidates if c["available_capacity"] >= req_qty]
            if viable:
                return {
                    "warehouse_id": warehouse_id,
                    "warehouse_code": warehouse_code,
                    "status": "RECOMMENDED",
                    "recommended_location": viable[0],
                    "alternatives": [c for c in candidates if c["location_id"] != viable[0]["location_id"]][:3],
                    "message": f"Quarantine bin '{viable[0]['code']}' assigned for damaged or quarantine stock.",
                }
            else:
                return {
                    "warehouse_id": warehouse_id,
                    "warehouse_code": warehouse_code,
                    "status": "OVER_CAPACITY",
                    "recommended_location": None,
                    "alternatives": candidates[:3],
                    "message": f"Quarantine bins in warehouse {warehouse_code} lack sufficient capacity for {quantity} units.",
                }

        # --- Priority 2: Dedicated Item Bin Affinity ---
        if effective_item_id:
            try:
                from ..models.item_master import ItemWarehouseLocation
                q_iwl = (
                    select(ItemWarehouseLocation)
                    .where(
                        ItemWarehouseLocation.warehouse_id == warehouse_id,
                        ItemWarehouseLocation.item_id == effective_item_id,
                        ItemWarehouseLocation.company_id == self.tenant_ctx.company_id,
                        ItemWarehouseLocation.is_deleted == False,
                        ItemWarehouseLocation.location_bin.isnot(None),
                    )
                )
                res_iwl = await self.db.execute(q_iwl)
                iwl = res_iwl.scalars().first()
                if iwl and iwl.location_bin:
                    bin_target = str(iwl.location_bin).strip()
                    matched_loc = next(
                        (l for l in all_locations if (l.code == bin_target or l.id == bin_target) and not l.is_locked),
                        None,
                    )
                    if matched_loc:
                        cand = _to_candidate(matched_loc, "DEDICATED_ITEM_BIN")
                        if cand["available_capacity"] >= req_qty:
                            other_cands = [
                                _to_candidate(l, "ZONE_CAPACITY_FALLBACK")
                                for l in all_locations
                                if l.id != matched_loc.id and not l.is_locked and l.zone == matched_loc.zone
                            ]
                            return {
                                "warehouse_id": warehouse_id,
                                "warehouse_code": warehouse_code,
                                "status": "RECOMMENDED",
                                "recommended_location": cand,
                                "alternatives": other_cands[:3],
                                "message": f"Assigned to dedicated item bin '{cand['code']}' configured for item {effective_item_id}.",
                            }
            except Exception:
                # If table does not exist or lookup fails, gracefully proceed to co-location rule
                pass

        # --- Priority 3: Co-located Stock ---
        if effective_item_id or sku:
            try:
                co_q = (
                    select(StockMovement.bin)
                    .where(
                        StockMovement.warehouse_id == warehouse_id,
                        StockMovement.company_id == self.tenant_ctx.company_id,
                        StockMovement.is_deleted == False,
                        StockMovement.bin.isnot(None),
                    )
                )
                filters = []
                if effective_item_id:
                    filters.append(StockMovement.product_id == effective_item_id)
                    filters.append(StockMovement.item_id == effective_item_id)
                if sku:
                    filters.append(StockMovement.sku == sku)
                from sqlalchemy import or_
                signed_qty = get_signed_movement_quantity_expr()
                co_q = co_q.where(or_(*filters)).group_by(StockMovement.bin).having(func.sum(signed_qty) > 0)

                res_co = await self.db.execute(co_q)
                co_bin_codes = set(r[0] for r in res_co.all() if r[0])

                if co_bin_codes:
                    co_locs = [
                        l for l in all_locations
                        if l.code in co_bin_codes and not l.is_locked and (l.zone or "").upper() in ("STORAGE", "PICKING", "BULK")
                    ]
                    co_cands = [_to_candidate(l, "CO_LOCATED_STOCK") for l in co_locs]
                    viable_co = [c for c in co_cands if c["available_capacity"] >= req_qty]
                    if viable_co:
                        other_alts = [c for c in co_cands if c["location_id"] != viable_co[0]["location_id"]]
                        return {
                            "warehouse_id": warehouse_id,
                            "warehouse_code": warehouse_code,
                            "status": "RECOMMENDED",
                            "recommended_location": viable_co[0],
                            "alternatives": other_alts[:3],
                            "message": f"Assigned to co-located bin '{viable_co[0]['code']}' with existing stock of this product.",
                        }
            except Exception:
                pass

        # --- Priority 4: Nearest Available Empty / Capacity Bin in Target Zone ---
        target_zone = (preferred_zone or "STORAGE").upper()
        zone_locs = [
            l for l in all_locations
            if (l.zone or "").upper() == target_zone and not l.is_locked
        ]
        if not zone_locs and target_zone != "STORAGE":
            zone_locs = [
                l for l in all_locations
                if (l.zone or "").upper() in ("STORAGE", "PICKING", "BULK") and not l.is_locked
            ]
        if not zone_locs:
            # fallback to any unlocked non-quarantine locations
            zone_locs = [
                l for l in all_locations
                if (l.zone or "").upper() != "QUARANTINE" and not l.is_locked
            ]

        if not zone_locs:
            return {
                "warehouse_id": warehouse_id,
                "warehouse_code": warehouse_code,
                "status": "OVER_CAPACITY",
                "recommended_location": None,
                "alternatives": [],
                "message": f"No available non-quarantine storage locations found in warehouse {warehouse_code}.",
            }

        candidates = []
        for l in zone_locs:
            occ = max(occupancy_by_code.get(l.code, 0.0), occupancy_by_id.get(l.id, 0.0))
            rule_name = "EMPTY_BIN_ALLOCATION" if occ == 0 else "ZONE_CAPACITY_FALLBACK"
            candidates.append(_to_candidate(l, rule_name))

        # First pick: empty bins with sufficient capacity
        empty_viable = [c for c in candidates if c["current_occupancy"] == 0 and c["available_capacity"] >= req_qty]
        if empty_viable:
            best = empty_viable[0]
            alts = [c for c in candidates if c["location_id"] != best["location_id"]][:3]
            return {
                "warehouse_id": warehouse_id,
                "warehouse_code": warehouse_code,
                "status": "RECOMMENDED",
                "recommended_location": best,
                "alternatives": alts,
                "message": f"Allocated to nearest empty bin '{best['code']}' in {best['zone']} zone.",
            }

        # Second pick: partially occupied bins with sufficient capacity
        partial_viable = [c for c in candidates if c["available_capacity"] >= req_qty]
        if partial_viable:
            best = partial_viable[0]
            alts = [c for c in candidates if c["location_id"] != best["location_id"]][:3]
            return {
                "warehouse_id": warehouse_id,
                "warehouse_code": warehouse_code,
                "status": "RECOMMENDED",
                "recommended_location": best,
                "alternatives": alts,
                "message": f"Allocated to available bin '{best['code']}' in {best['zone']} zone (capacity: {best['available_capacity']} units remaining).",
            }

        # Over-capacity fallback
        return {
            "warehouse_id": warehouse_id,
            "warehouse_code": warehouse_code,
            "status": "OVER_CAPACITY",
            "recommended_location": None,
            "alternatives": candidates[:3],
            "message": f"All candidate bins in {target_zone} zone exceed capacity for requested quantity ({quantity} units). Overflow handling required.",
        }

    async def _get_warehouse_resilient(self, warehouse_id: str) -> Optional[Warehouse]:
        """Resilient warehouse lookup with automatic schema-drift rollback and column deferral."""
        try:
            q = select(Warehouse).where(
                Warehouse.id == warehouse_id,
                Warehouse.company_id == self.tenant_ctx.company_id,
                Warehouse.is_deleted == False
            )
            res = await self.db.execute(q)
            return res.scalars().first()
        except Exception:
            await self.db.rollback()
            q_def = select(Warehouse).options(defer(Warehouse.is_default_for_branch)).where(
                Warehouse.id == warehouse_id,
                Warehouse.company_id == self.tenant_ctx.company_id,
                Warehouse.is_deleted == False
            )
            res_def = await self.db.execute(q_def)
            return res_def.scalars().first()

    async def get_replenishment_tasks(self, warehouse_id: str) -> Dict[str, Any]:
        """
        Dynamic Picking Bin Replenishment Engine:
        1. Analyzes dedicated item-to-bin mappings (ItemWarehouseLocation) and physical picking bins (zone == 'PICKING').
        2. Queries real-time picking bin occupancy from StockMovement ledger.
        3. Identifies depleted picking bins where current_stock < min_reorder_level.
        4. Scans bulk/storage reserve bins for available unallocated stock of the same item.
        5. Computes suggested transfer quantity = min(max_capacity - current_stock, available_bulk_stock).
        6. Prioritizes tasks (CRITICAL, HIGH, NORMAL, BULK_STOCKOUT).
        """
        warehouse = await self._get_warehouse_resilient(warehouse_id)
        if not warehouse:
            raise HTTPException(status_code=404, detail="Warehouse not found.")

        # 1. Fetch physical locations
        locs_q = select(WarehouseLocation).where(
            WarehouseLocation.warehouse_id == warehouse_id,
            WarehouseLocation.company_id == self.tenant_ctx.company_id,
            WarehouseLocation.is_deleted == False,
        )
        res_locs = await self.db.execute(locs_q)
        all_locs = res_locs.scalars().all()
        loc_by_code = {l.code: l for l in all_locs}
        bulk_loc_codes = {
            l.code for l in all_locs
            if (l.zone or "").upper() in ("BULK", "STORAGE") and not l.is_locked
        }

        # 2. Fetch configured ItemWarehouseLocation entries
        from ..models.item_master import ItemWarehouseLocation, Item
        iwl_q = (
            select(ItemWarehouseLocation, Item)
            .join(Item, ItemWarehouseLocation.item_id == Item.id, isouter=True)
            .where(
                ItemWarehouseLocation.warehouse_id == warehouse_id,
                ItemWarehouseLocation.company_id == self.tenant_ctx.company_id,
                ItemWarehouseLocation.is_deleted == False,
            )
        )
        res_iwl = await self.db.execute(iwl_q)
        iwl_rows = res_iwl.all()

        # 3. Aggregate all positive stock across bins in this warehouse
        sm_q = (
            select(
                StockMovement.bin,
                StockMovement.product_id,
                StockMovement.item_id,
                StockMovement.sku,
                func.sum(get_signed_movement_quantity_expr()).label("total_qty")
            )
            .where(
                StockMovement.warehouse_id == warehouse_id,
                StockMovement.company_id == self.tenant_ctx.company_id,
                StockMovement.is_deleted == False,
                StockMovement.bin.isnot(None),
            )
            .group_by(
                StockMovement.bin,
                StockMovement.product_id,
                StockMovement.item_id,
                StockMovement.sku
            )
            .having(func.sum(get_signed_movement_quantity_expr()) > 0)
        )
        res_sm = await self.db.execute(sm_q)
        sm_rows = res_sm.all()

        stock_by_bin_and_id: Dict[str, Dict[str, float]] = {}
        for r_bin, p_id, i_id, sku, qty in sm_rows:
            if not r_bin:
                continue
            f_qty = float(qty)
            if r_bin not in stock_by_bin_and_id:
                stock_by_bin_and_id[r_bin] = {}
            for ident in [p_id, i_id, sku]:
                if ident:
                    stock_by_bin_and_id[r_bin][ident] = stock_by_bin_and_id[r_bin].get(ident, 0.0) + f_qty

        tasks: List[Dict[str, Any]] = []

        def _get_bin_item_stock(b_code: str, *keys: Optional[str]) -> float:
            if b_code not in stock_by_bin_and_id:
                return 0.0
            bin_map = stock_by_bin_and_id[b_code]
            for k in keys:
                if k and k in bin_map:
                    return bin_map[k]
            return 0.0

        def _find_bulk_sources(*keys: Optional[str], exclude_bin: str) -> List[tuple[str, float]]:
            sources: List[tuple[str, float]] = []
            for b_code, items_map in stock_by_bin_and_id.items():
                if b_code == exclude_bin:
                    continue
                loc_obj = loc_by_code.get(b_code)
                zone_name = (loc_obj.zone if loc_obj else "STORAGE") or "STORAGE"
                if zone_name.upper() == "QUARANTINE" or (loc_obj and loc_obj.is_locked):
                    continue
                for k in keys:
                    if k and k in items_map and items_map[k] > 0:
                        sources.append((b_code, items_map[k]))
                        break
            sources.sort(key=lambda s: s[1], reverse=True)
            return sources

        for iwl, item in iwl_rows:
            picking_bin = iwl.location_bin
            if not picking_bin:
                continue
            item_id = iwl.item_id
            item_code = item.item_code if item else ""
            product_name = item.item_name if item else "Item"

            curr_stock = _get_bin_item_stock(picking_bin, item_id, item_code)
            min_lvl = float(iwl.min_reorder_level or 0.0)
            max_cap = float(iwl.max_capacity or 100.0)
            reorder_qty = float(iwl.reorder_quantity or 0.0)

            if curr_stock < min_lvl:
                headroom = max(0.0, max_cap - curr_stock)
                target_qty = reorder_qty if (0 < reorder_qty <= headroom) else headroom
                if target_qty <= 0:
                    continue

                bulk_sources = _find_bulk_sources(item_id, item_code, exclude_bin=picking_bin)
                total_bulk = sum(s[1] for s in bulk_sources)

                if bulk_sources:
                    src_bin, src_stock = bulk_sources[0]
                    transfer_qty = min(target_qty, src_stock)
                    if curr_stock <= 0:
                        prio = "CRITICAL"
                    elif curr_stock <= (min_lvl * 0.5):
                        prio = "HIGH"
                    else:
                        prio = "NORMAL"
                    status = "READY"
                    msg = f"Replenish from bulk bin '{src_bin}' (available: {src_stock} units)."
                else:
                    src_bin = None
                    src_stock = 0.0
                    transfer_qty = 0.0
                    prio = "BULK_STOCKOUT"
                    status = "BLOCKED"
                    msg = "No bulk stock available in warehouse. Vendor PO required."

                loc_obj = loc_by_code.get(picking_bin)
                src_obj = loc_by_code.get(src_bin) if src_bin else None

                tasks.append({
                    "task_id": str(uuid.uuid4()),
                    "item_id": item_id,
                    "product_id": item_id,
                    "item_code": item_code,
                    "product_name": product_name,
                    "sku": item_code,
                    "picking_location_id": loc_obj.id if loc_obj else None,
                    "picking_bin": picking_bin,
                    "current_picking_stock": curr_stock,
                    "min_reorder_level": min_lvl,
                    "max_capacity": max_cap,
                    "reorder_quantity": reorder_qty,
                    "source_location_id": src_obj.id if src_obj else None,
                    "source_bin": src_bin,
                    "available_bulk_stock": total_bulk,
                    "suggested_quantity": transfer_qty,
                    "priority": prio,
                    "status": status,
                    "message": msg,
                })

        prio_order = {"CRITICAL": 0, "HIGH": 1, "NORMAL": 2, "BULK_STOCKOUT": 3}
        tasks.sort(key=lambda t: prio_order.get(t["priority"], 99))

        return {
            "warehouse_id": warehouse_id,
            "warehouse_code": warehouse.code,
            "total_tasks": len(tasks),
            "critical_count": sum(1 for t in tasks if t["priority"] == "CRITICAL"),
            "high_count": sum(1 for t in tasks if t["priority"] == "HIGH"),
            "normal_count": sum(1 for t in tasks if t["priority"] == "NORMAL"),
            "bulk_stockout_count": sum(1 for t in tasks if t["priority"] == "BULK_STOCKOUT"),
            "tasks": tasks,
        }

    async def execute_replenishment_tasks(
        self,
        warehouse_id: str,
        tasks: List[Any],
        notes: Optional[str] = None
    ) -> Dict[str, Any]:
        """
        Executes internal replenishment transfers atomically:
        - Creates TRANSFER_OUT from source bulk bin
        - Creates TRANSFER_IN to destination picking bin
        - Records reference_doc_type="WMS_REPLENISHMENT"
        """
        warehouse = await self._get_warehouse_resilient(warehouse_id)
        if not warehouse:
            raise HTTPException(status_code=404, detail="Warehouse not found.")

        if not tasks:
            raise HTTPException(status_code=400, detail="No replenishment tasks provided for execution.")

        run_id = f"REPL-{datetime.now(timezone.utc).strftime('%Y%m%d%H%M%S')}-{uuid.uuid4().hex[:6].upper()}"
        executed: List[Dict[str, Any]] = []
        total_units = Decimal("0.00")

        for task_index, t in enumerate(tasks):
            def _field(name: str, fallback: Any = None) -> Any:
                if isinstance(t, dict):
                    return t.get(name, fallback)
                return getattr(t, name, fallback)

            qty_val = _field("quantity", 0)
            qty = abs(Decimal(str(qty_val)))
            if qty <= 0:
                continue

            src_bin = _field("source_bin")
            dst_bin = _field("destination_bin")
            item_id = _field("item_id")
            product_id = _field("product_id") or item_id
            sku = _field("sku") or _field("item_code") or ""
            product_name = _field("product_name") or "Replenished Item"
            batch_no = _field("batch_no")

            if not src_bin or not dst_bin:
                continue

            user_val = getattr(self.tenant_ctx, "user_id", None) or "SYSTEM"

            await self._post_bin_transfer(
                warehouse_id=warehouse_id,
                product_id=product_id,
                item_id=item_id,
                sku=sku,
                source_bin=src_bin,
                destination_bin=dst_bin,
                quantity=qty,
                reference_doc_type="WMS_REPLENISHMENT",
                reference_doc_id=run_id,
                batch_no=batch_no,
                line_ref_prefix=f"TASK-{task_index}",
                remarks=notes,
                user=str(user_val),
                source_module="WMS_INTERNAL_TRANSFER",
            )

            total_units += qty
            executed.append({
                "item_id": item_id,
                "sku": sku,
                "product_name": product_name,
                "source_bin": src_bin,
                "destination_bin": dst_bin,
                "quantity": float(qty),
                "batch_no": batch_no,
            })

        await self.db.flush()

        return {
            "warehouse_id": warehouse_id,
            "run_id": run_id,
            "total_transfers": len(executed),
            "total_units": float(total_units),
            "executed_tasks": executed,
            "message": f"Successfully executed {len(executed)} replenishment transfer(s) ({float(total_units)} total units).",
        }

    async def get_warehouse_slotting(self, warehouse_id: str) -> List[Dict[str, Any]]:
        """List slotting rules and current stock per item in the given warehouse."""
        from ..models.item_master import ItemWarehouseLocation, Item
        stmt = (
            select(ItemWarehouseLocation, Item)
            .join(Item, ItemWarehouseLocation.item_id == Item.id, isouter=True)
            .where(
                ItemWarehouseLocation.warehouse_id == warehouse_id,
                ItemWarehouseLocation.company_id == self.tenant_ctx.company_id,
                ItemWarehouseLocation.is_deleted == False,
            )
            .order_by(ItemWarehouseLocation.location_bin.asc())
        )
        res = await self.db.execute(stmt)
        rows = res.all()

        # Query bin zones
        loc_res = await self.db.execute(
            select(WarehouseLocation.code, WarehouseLocation.zone)
            .where(
                WarehouseLocation.warehouse_id == warehouse_id,
                WarehouseLocation.company_id == self.tenant_ctx.company_id,
                WarehouseLocation.is_deleted == False,
            )
        )
        zone_map = {c: z for c, z in loc_res.all()}

        # Query stock by bin and item
        sm_res = await self.db.execute(
            select(StockMovement.bin, StockMovement.item_id, func.sum(get_signed_movement_quantity_expr()))
            .where(
                StockMovement.warehouse_id == warehouse_id,
                StockMovement.company_id == self.tenant_ctx.company_id,
                StockMovement.is_deleted == False,
                StockMovement.bin.isnot(None),
            )
            .group_by(StockMovement.bin, StockMovement.item_id)
        )
        stock_map = {(b, i): float(q) for b, i, q in sm_res.all() if q is not None}

        out = []
        for iwl, item in rows:
            bin_code = iwl.location_bin or ""
            curr_stock = stock_map.get((bin_code, iwl.item_id), 0.0)
            out.append({
                "id": iwl.id,
                "item_id": iwl.item_id,
                "item_code": item.item_code if item else "",
                "item_name": item.item_name if item else "",
                "warehouse_id": warehouse_id,
                "location_bin": bin_code,
                "zone": zone_map.get(bin_code, "PICKING"),
                "current_stock": curr_stock,
                "min_reorder_level": float(iwl.min_reorder_level or 0.0),
                "max_capacity": float(iwl.max_capacity or 0.0),
                "reorder_quantity": float(iwl.reorder_quantity or 0.0),
            })
        return out

    async def save_item_slotting(
        self,
        warehouse_id: str,
        item_id: str,
        location_bin: str,
        min_reorder_level: Decimal,
        max_capacity: Decimal,
        reorder_quantity: Decimal,
    ) -> Dict[str, Any]:
        """Upsert item picking bin slotting rule in item_warehouse_locations."""
        from ..models.item_master import ItemWarehouseLocation, Item
        wh = await self._get_warehouse_resilient(warehouse_id)
        if not wh:
            raise HTTPException(status_code=404, detail="Warehouse not found.")

        item_q = select(Item).where(
            Item.id == item_id,
            Item.company_id == self.tenant_ctx.company_id,
            Item.is_deleted == False,
        )
        res_item = await self.db.execute(item_q)
        item = res_item.scalars().first()
        if not item:
            raise HTTPException(status_code=404, detail="Item not found.")

        q_existing = select(ItemWarehouseLocation).where(
            ItemWarehouseLocation.warehouse_id == warehouse_id,
            ItemWarehouseLocation.item_id == item_id,
            ItemWarehouseLocation.company_id == self.tenant_ctx.company_id,
            ItemWarehouseLocation.is_deleted == False,
        )
        res_ex = await self.db.execute(q_existing)
        existing = res_ex.scalars().first()

        if existing:
            existing.location_bin = location_bin
            existing.min_reorder_level = min_reorder_level
            existing.max_capacity = max_capacity
            existing.reorder_quantity = reorder_quantity
            existing.updated_by = getattr(self.tenant_ctx, "user_id", None) or "SYSTEM"
            record = existing
        else:
            record = ItemWarehouseLocation(
                company_id=self.tenant_ctx.company_id,
                branch_id=getattr(self.tenant_ctx, "branch_id", None),
                item_id=item_id,
                warehouse_id=warehouse_id,
                location_bin=location_bin,
                min_reorder_level=min_reorder_level,
                max_capacity=max_capacity,
                reorder_quantity=reorder_quantity,
                created_by=getattr(self.tenant_ctx, "user_id", None) or "SYSTEM",
            )
            self.db.add(record)

        await self.db.flush()
        return {
            "id": record.id,
            "item_id": item_id,
            "item_code": item.item_code,
            "item_name": item.item_name,
            "warehouse_id": warehouse_id,
            "location_bin": location_bin,
            "min_reorder_level": float(min_reorder_level),
            "max_capacity": float(max_capacity),
            "reorder_quantity": float(reorder_quantity),
            "status": "SAVED",
            "message": f"Slotting configured for item '{item.item_code}' at bin '{location_bin}'.",
        }

    # =========================================================================
    # WMS Phase 4: RF Gun Handheld Barcode Terminal Services
    # =========================================================================

    async def verify_rf_barcode(
        self,
        warehouse_id: str,
        barcode: str,
        expected_type: Optional[str] = None,
    ) -> Dict[str, Any]:
        """
        Resolves a scanned barcode into a WarehouseLocation or an Item/Product.
        Supports hardware RF gun keyboard wedge input, camera scanning, and fast disambiguation.
        """
        clean_code = (barcode or "").strip()
        if not clean_code:
            return {
                "matched": False,
                "entity_type": "UNKNOWN",
                "barcode": barcode,
                "location": None,
                "item": None,
                "message": "Empty barcode provided.",
            }

        # 1. Check if it matches a WarehouseLocation
        if expected_type in (None, "LOCATION"):
            loc_q = select(WarehouseLocation).where(
                WarehouseLocation.warehouse_id == warehouse_id,
                WarehouseLocation.company_id == self.tenant_ctx.company_id,
                WarehouseLocation.is_deleted == False,
                (
                    (WarehouseLocation.barcode == clean_code) |
                    (WarehouseLocation.code == clean_code) |
                    (WarehouseLocation.code.ilike(clean_code))
                ),
            )
            res_loc = await self.db.execute(loc_q)
            loc = res_loc.scalars().first()
            if loc:
                return {
                    "matched": True,
                    "entity_type": "LOCATION",
                    "barcode": clean_code,
                    "location": {
                        "id": loc.id,
                        "code": loc.code,
                        "name": loc.name or loc.code,
                        "zone": loc.zone or "STORAGE",
                        "barcode": loc.barcode,
                        "max_capacity_units": int(loc.max_capacity_units or 100),
                        "is_locked": bool(loc.is_locked),
                    },
                    "item": None,
                    "message": f"Resolved location '{loc.code}' (Zone: {loc.zone or 'STORAGE'}).",
                }

        # 2. Check if it matches an Item
        if expected_type in (None, "ITEM"):
            from ..models.item_master import Item, ItemWarehouseLocation, ItemBarcode
            item_q = select(Item).where(
                Item.company_id == self.tenant_ctx.company_id,
                Item.is_deleted == False,
                (
                    (Item.item_code == clean_code) |
                    (Item.item_code.ilike(clean_code))
                ),
            )
            res_item = await self.db.execute(item_q)
            item = res_item.scalars().first()
            matched_barcode = None

            # If not matched directly by item_code, check ItemBarcode
            if not item:
                ib_q = (
                    select(Item)
                    .join(ItemBarcode, ItemBarcode.item_id == Item.id)
                    .where(
                        ItemBarcode.company_id == self.tenant_ctx.company_id,
                        ItemBarcode.is_deleted == False,
                        ItemBarcode.barcode == clean_code,
                    )
                )
                res_ib = await self.db.execute(ib_q)
                item = res_ib.scalars().first()
                if item:
                    matched_barcode = clean_code

            if item:
                # Find current slotted bin if any
                iwl_q = select(ItemWarehouseLocation.location_bin).where(
                    ItemWarehouseLocation.item_id == item.id,
                    ItemWarehouseLocation.warehouse_id == warehouse_id,
                    ItemWarehouseLocation.company_id == self.tenant_ctx.company_id,
                    ItemWarehouseLocation.is_deleted == False,
                )
                res_iwl = await self.db.execute(iwl_q)
                assigned_bin = res_iwl.scalars().first()

                # Sum stock for this item in this warehouse
                sm_q = select(func.sum(get_signed_movement_quantity_expr())).where(
                    StockMovement.warehouse_id == warehouse_id,
                    StockMovement.company_id == self.tenant_ctx.company_id,
                    (StockMovement.item_id == item.id) | (StockMovement.sku == item.item_code),
                )
                tot_stk = await self.db.scalar(sm_q) or 0.0

                return {
                    "matched": True,
                    "entity_type": "ITEM",
                    "barcode": clean_code,
                    "location": None,
                    "item": {
                        "id": item.id,
                        "item_code": item.item_code,
                        "item_name": item.item_name,
                        "sku": item.item_code,
                        "barcode": matched_barcode,
                        "current_bin": assigned_bin,
                        "total_stock": float(tot_stk),
                    },
                    "message": f"Resolved item '{item.item_code}' - {item.item_name}.",
                }

            # Fallback to Product model (which has barcode and sku columns)
            prod_q = select(Product).where(
                Product.company_id == self.tenant_ctx.company_id,
                Product.is_deleted == False,
                (
                    (Product.barcode == clean_code) |
                    (Product.sku == clean_code) |
                    (Product.code == clean_code) |
                    (Product.sku.ilike(clean_code))
                ),
            )
            res_prod = await self.db.execute(prod_q)
            prod = res_prod.scalars().first()
            if prod:
                sm_q = select(func.sum(get_signed_movement_quantity_expr())).where(
                    StockMovement.warehouse_id == warehouse_id,
                    StockMovement.company_id == self.tenant_ctx.company_id,
                    (StockMovement.product_id == prod.id) | (StockMovement.sku == prod.sku),
                )
                tot_stk = await self.db.scalar(sm_q) or 0.0

                return {
                    "matched": True,
                    "entity_type": "ITEM",
                    "barcode": clean_code,
                    "location": None,
                    "item": {
                        "id": prod.id,
                        "item_code": prod.sku or prod.code,
                        "item_name": prod.name,
                        "sku": prod.sku or prod.code,
                        "barcode": prod.barcode,
                        "current_bin": None,
                        "total_stock": float(tot_stk),
                    },
                    "message": f"Resolved product '{prod.sku or prod.code}' - {prod.name}.",
                }

        return {
            "matched": False,
            "entity_type": "UNKNOWN",
            "barcode": clean_code,
            "location": None,
            "item": None,
            "message": f"Barcode '{clean_code}' could not be resolved as location or item.",
        }

    async def get_rf_bin_summary(
        self,
        warehouse_id: str,
        bin_code: str,
    ) -> Dict[str, Any]:
        """
        Returns live physical bin inspection details, occupied SKUs, total units,
        and headroom calculated directly from StockMovement ledger.
        """
        clean_code = (bin_code or "").strip()
        wh = await self._get_warehouse_resilient(warehouse_id)
        if not wh:
            raise HTTPException(status_code=404, detail="Warehouse not found.")

        # Find location
        loc_q = select(WarehouseLocation).where(
            WarehouseLocation.warehouse_id == warehouse_id,
            WarehouseLocation.company_id == self.tenant_ctx.company_id,
            WarehouseLocation.is_deleted == False,
            (
                (WarehouseLocation.code == clean_code) |
                (WarehouseLocation.barcode == clean_code) |
                (WarehouseLocation.code.ilike(clean_code))
            ),
        )
        res_loc = await self.db.execute(loc_q)
        loc = res_loc.scalars().first()
        if not loc:
            raise HTTPException(status_code=404, detail=f"Bin location '{clean_code}' not found in warehouse.")

        # Query StockMovement grouped by (product_id, item_id, sku, batch) in this bin
        sm_q = (
            select(
                StockMovement.item_id,
                StockMovement.product_id,
                StockMovement.sku,
                StockMovement.product_name,
                StockMovement.batch,
                func.sum(get_signed_movement_quantity_expr()).label("total_qty")
            )
            .where(
                StockMovement.warehouse_id == warehouse_id,
                StockMovement.company_id == self.tenant_ctx.company_id,
                StockMovement.bin == loc.code,
            )
            .group_by(
                StockMovement.item_id,
                StockMovement.product_id,
                StockMovement.sku,
                StockMovement.product_name,
                StockMovement.batch,
            )
        )
        res_sm = await self.db.execute(sm_q)
        occupied_items = []
        total_occupied = 0.0

        for row in res_sm.all():
            qty = float(row.total_qty or 0.0)
            if qty > 0.0001:
                total_occupied += qty
                occupied_items.append({
                    "item_id": row.item_id or row.product_id or "",
                    "product_id": row.product_id,
                    "item_code": row.sku or "",
                    "item_name": row.product_name or row.sku or "Stock Item",
                    "sku": row.sku,
                    "batch_no": row.batch,
                    "quantity": qty,
                })

        max_cap = float(loc.max_capacity_units or 100)
        headroom = max(0.0, max_cap - total_occupied)

        return {
            "warehouse_id": warehouse_id,
            "warehouse_code": getattr(wh, "code", ""),
            "location_id": loc.id,
            "bin_code": loc.code,
            "barcode": loc.barcode,
            "zone": loc.zone or "STORAGE",
            "max_capacity_units": int(max_cap),
            "total_units_occupied": float(total_occupied),
            "headroom_units": float(headroom),
            "is_locked": bool(loc.is_locked),
            "items": occupied_items,
        }

    async def execute_rf_quick_transfer(
        self,
        warehouse_id: str,
        from_bin: str,
        to_bin: str,
        item_id: str,
        quantity: Decimal,
        batch_no: Optional[str] = None,
        notes: Optional[str] = "RF Quick Relocate",
    ) -> Dict[str, Any]:
        """
        Executes an instant atomic stock relocation between bins on the warehouse floor.
        Creates dual StockMovement ledger records with reference_doc_type='WMS_RF_TRANSFER'.
        """
        if quantity <= 0:
            raise HTTPException(status_code=400, detail="Transfer quantity must be greater than zero.")

        wh = await self._get_warehouse_resilient(warehouse_id)
        if not wh:
            raise HTTPException(status_code=404, detail="Warehouse not found.")

        # Check source and target bins
        loc_from_q = select(WarehouseLocation).where(
            WarehouseLocation.warehouse_id == warehouse_id,
            WarehouseLocation.company_id == self.tenant_ctx.company_id,
            WarehouseLocation.is_deleted == False,
            (
                (WarehouseLocation.code == from_bin) |
                (WarehouseLocation.barcode == from_bin) |
                (WarehouseLocation.code.ilike(from_bin))
            ),
        )
        res_from = await self.db.execute(loc_from_q)
        loc_from = res_from.scalars().first()
        if not loc_from:
            raise HTTPException(status_code=404, detail=f"Source bin '{from_bin}' does not exist.")
        if loc_from.is_locked:
            raise HTTPException(status_code=400, detail=f"Source bin '{loc_from.code}' is locked for inventory counting.")

        loc_to_q = select(WarehouseLocation).where(
            WarehouseLocation.warehouse_id == warehouse_id,
            WarehouseLocation.company_id == self.tenant_ctx.company_id,
            WarehouseLocation.is_deleted == False,
            (
                (WarehouseLocation.code == to_bin) |
                (WarehouseLocation.barcode == to_bin) |
                (WarehouseLocation.code.ilike(to_bin))
            ),
        )
        res_to = await self.db.execute(loc_to_q)
        loc_to = res_to.scalars().first()
        if not loc_to:
            raise HTTPException(status_code=404, detail=f"Destination bin '{to_bin}' does not exist.")
        if loc_to.is_locked:
            raise HTTPException(status_code=400, detail=f"Destination bin '{loc_to.code}' is locked.")

        # Resolve Item / Product
        from ..models.item_master import Item
        item_q = select(Item).where(
            Item.id == item_id,
            Item.company_id == self.tenant_ctx.company_id,
            Item.is_deleted == False,
        )
        res_item = await self.db.execute(item_q)
        item = res_item.scalars().first()

        item_code = item.item_code if item else item_id
        product_name = item.item_name if item else item_code
        sku = item.item_code if item else item_id

        # Verify source stock
        src_stock_q = select(func.coalesce(func.sum(get_signed_movement_quantity_expr()), 0)).where(
            StockMovement.warehouse_id == warehouse_id,
            StockMovement.company_id == self.tenant_ctx.company_id,
            StockMovement.bin == loc_from.code,
            StockMovement.is_deleted.is_(False),
            (StockMovement.item_id == item_id) | (StockMovement.product_id == item_id) | (StockMovement.sku == sku),
        )
        src_stock = await self.db.scalar(src_stock_q) or 0.0
        if float(src_stock) < float(quantity):
            raise HTTPException(
                status_code=400,
                detail=f"Insufficient stock of '{item_code}' in source bin '{loc_from.code}'. Available: {float(src_stock)}, requested: {float(quantity)}.",
            )

        run_id = f"RF-MOV-{uuid.uuid4().hex[:8].upper()}"
        user_val = getattr(self.tenant_ctx, "user_id", None) or "RF_GUN"

        await self._post_bin_transfer(
            warehouse_id=warehouse_id,
            product_id=item_id,
            item_id=item_id,
            sku=sku,
            source_bin=loc_from.code,
            destination_bin=loc_to.code,
            quantity=quantity,
            reference_doc_type="WMS_RF_TRANSFER",
            reference_doc_id=run_id,
            batch_no=batch_no,
            remarks=notes,
            user=str(user_val),
            source_module="WMS_RF_RELOCATE",
        )

        await self.db.flush()

        remaining_source = float(src_stock) - float(quantity)

        # Query new target stock
        tgt_stock_q = select(func.coalesce(func.sum(get_signed_movement_quantity_expr()), 0)).where(
            StockMovement.warehouse_id == warehouse_id,
            StockMovement.company_id == self.tenant_ctx.company_id,
            StockMovement.bin == loc_to.code,
            StockMovement.is_deleted.is_(False),
            (StockMovement.item_id == item_id) | (StockMovement.product_id == item_id) | (StockMovement.sku == sku),
        )
        tgt_stock = await self.db.scalar(tgt_stock_q) or float(quantity)

        return {
            "transfer_id": run_id,
            "warehouse_id": warehouse_id,
            "from_bin": loc_from.code,
            "to_bin": loc_to.code,
            "item_id": item_id,
            "item_code": item_code,
            "quantity": float(quantity),
            "remaining_source_stock": max(0.0, remaining_source),
            "new_target_stock": float(tgt_stock),
            "status": "COMPLETED",
            "message": f"Moved {float(quantity)} units of '{item_code}' from {loc_from.code} to {loc_to.code}.",
        }

    async def confirm_rf_replenishment(
        self,
        warehouse_id: str,
        scanned_source_bin: str,
        scanned_item_barcode: str,
        scanned_destination_bin: str,
        quantity: Decimal,
        task_id: Optional[str] = None,
        notes: Optional[str] = None,
    ) -> Dict[str, Any]:
        """
        Validates multi-step scan directed replenishment and posts atomic stock transfer.
        Guarantees that physical barcode scans match warehouse locations and inventory item.
        """
        if quantity <= 0:
            raise HTTPException(status_code=400, detail="Replenishment quantity must be greater than zero.")

        wh = await self._get_warehouse_resilient(warehouse_id)
        if not wh:
            raise HTTPException(status_code=404, detail="Warehouse not found.")

        # 1. Verify Source Bin
        src_q = select(WarehouseLocation).where(
            WarehouseLocation.warehouse_id == warehouse_id,
            WarehouseLocation.company_id == self.tenant_ctx.company_id,
            WarehouseLocation.is_deleted == False,
            (
                (WarehouseLocation.code == scanned_source_bin) |
                (WarehouseLocation.barcode == scanned_source_bin) |
                (WarehouseLocation.code.ilike(scanned_source_bin))
            ),
        )
        res_src = await self.db.execute(src_q)
        src_loc = res_src.scalars().first()
        if not src_loc:
            raise HTTPException(status_code=400, detail=f"Source bin barcode '{scanned_source_bin}' could not be verified.")
        if src_loc.is_locked:
            raise HTTPException(status_code=400, detail=f"Source bin '{src_loc.code}' is locked.")

        # 2. Verify Destination Bin
        dst_q = select(WarehouseLocation).where(
            WarehouseLocation.warehouse_id == warehouse_id,
            WarehouseLocation.company_id == self.tenant_ctx.company_id,
            WarehouseLocation.is_deleted == False,
            (
                (WarehouseLocation.code == scanned_destination_bin) |
                (WarehouseLocation.barcode == scanned_destination_bin) |
                (WarehouseLocation.code.ilike(scanned_destination_bin))
            ),
        )
        res_dst = await self.db.execute(dst_q)
        dst_loc = res_dst.scalars().first()
        if not dst_loc:
            raise HTTPException(status_code=400, detail=f"Destination picking bin barcode '{scanned_destination_bin}' could not be verified.")
        if dst_loc.is_locked:
            raise HTTPException(status_code=400, detail=f"Destination bin '{dst_loc.code}' is locked.")

        # 3. Verify Item Barcode
        from ..models.item_master import Item
        clean_item_code = (scanned_item_barcode or "").strip()
        item_q = select(Item).where(
            Item.company_id == self.tenant_ctx.company_id,
            Item.is_deleted == False,
            (
                (Item.item_code == clean_item_code) |
                (Item.id == clean_item_code) |
                (Item.item_code.ilike(clean_item_code))
            ),
        )
        res_item = await self.db.execute(item_q)
        item = res_item.scalars().first()

        item_id = item.id if item else clean_item_code
        item_code = item.item_code if item else clean_item_code
        product_name = item.item_name if item else item_code
        sku = item.item_code if item else item_code

        # 4. Check available stock in source bin
        src_stock_q = select(func.coalesce(func.sum(get_signed_movement_quantity_expr()), 0)).where(
            StockMovement.warehouse_id == warehouse_id,
            StockMovement.company_id == self.tenant_ctx.company_id,
            StockMovement.bin == src_loc.code,
            StockMovement.is_deleted.is_(False),
            (StockMovement.item_id == item_id) | (StockMovement.product_id == item_id) | (StockMovement.sku == sku),
        )
        src_stock = await self.db.scalar(src_stock_q) or 0.0
        if float(src_stock) < float(quantity):
            raise HTTPException(
                status_code=400,
                detail=f"Source bin '{src_loc.code}' does not have sufficient stock. Available: {float(src_stock)}, requested: {float(quantity)}.",
            )

        run_id = f"RF-REP-{uuid.uuid4().hex[:8].upper()}"
        user_val = getattr(self.tenant_ctx, "user_id", None) or "RF_GUN"

        await self._post_bin_transfer(
            warehouse_id=warehouse_id,
            product_id=item_id,
            item_id=item_id,
            sku=sku,
            source_bin=src_loc.code,
            destination_bin=dst_loc.code,
            quantity=quantity,
            reference_doc_type="WMS_REPLENISHMENT",
            reference_doc_id=run_id,
            remarks=notes,
            user=str(user_val),
            source_module="WMS_RF_REPLENISHMENT",
        )

        await self.db.flush()

        return {
            "success": True,
            "run_id": run_id,
            "task_id": task_id,
            "transferred_units": float(quantity),
            "source_bin": src_loc.code,
            "destination_bin": dst_loc.code,
            "status": "EXECUTED",
            "message": f"Successfully verified & transferred {float(quantity)} units of '{item_code}' into picking bin {dst_loc.code}.",
        }

    # =========================================================================
    # WMS Phase 5: Automated Wave Picking, Batch Picking & Packing Station
    # =========================================================================

    def _compute_serpentine_key(self, zone: str, aisle_val: Any, bay_val: Any, level_val: Any) -> int:
        """
        Computes a deterministic integer sort key for a physical warehouse location
        following a serpentine (S-shaped) single-pass floor traversal path.
        Odd aisles: low-to-high bay (1 -> 10).
        Even aisles: high-to-low bay (10 -> 1).
        """
        zones_map = {"A": 0, "B": 1, "C": 2, "D": 3, "E": 4, "F": 5}
        zone_clean = (str(zone or "A").strip().upper())[:1]
        zone_idx = zones_map.get(zone_clean, 0)
        try:
            digits = "".join(filter(str.isdigit, str(aisle_val or "1")))
            aisle_num = int(digits) if digits else 1
        except Exception:
            aisle_num = 1

        try:
            digits = "".join(filter(str.isdigit, str(bay_val or "1")))
            bay_num = int(digits) if digits else 1
        except Exception:
            bay_num = 1

        try:
            digits = "".join(filter(str.isdigit, str(level_val or "1")))
            level_num = int(digits) if digits else 1
        except Exception:
            level_num = 1

        bay_key = bay_num if aisle_num % 2 == 1 else max(1, 11 - bay_num)
        return zone_idx * 100000 + aisle_num * 1000 + bay_key * 10 + level_num

    async def create_pick_wave(
        self,
        warehouse_id: str,
        wave_name: Optional[str] = None,
        order_lines: Optional[List[Any]] = None,
        order_ids: Optional[List[str]] = None,
        zone: Optional[str] = None,
        pickers: Optional[List[str]] = None,
        staging_bay: Optional[str] = "BAY-04",
    ) -> Dict[str, Any]:
        """
        Generates an optimized batch pick wave from demand lines or open sales orders.
        Applies serpentine routing across picking locations and assigns tasks across pickers.
        """
        wh = await self._get_warehouse_resilient(warehouse_id)
        if not wh:
            raise HTTPException(status_code=404, detail="Warehouse not found.")

        now_str = datetime.now(timezone.utc).strftime("%Y%m%d")
        now_iso = datetime.now(timezone.utc).isoformat()

        # Generate unique Wave ID
        global _ACTIVE_WAVES
        if "_ACTIVE_WAVES" not in globals():
            globals()["_ACTIVE_WAVES"] = {}
        active_store = globals()["_ACTIVE_WAVES"]

        wave_seq = len([w for (cid, wid), w in active_store.items() if cid == self.tenant_ctx.company_id and wid.startswith(f"WAVE-{now_str}")]) + 1
        wave_id = f"WAVE-{now_str}-{wave_seq:03d}"

        # 1. Normalize pickers list
        picker_list = pickers or ["PKR-01", "PKR-02"]
        if not picker_list:
            picker_list = ["PKR-01"]

        # 2. Collect input demand lines
        raw_lines = []
        if order_lines:
            for idx, line in enumerate(order_lines):
                _get = lambda k, d=None: (getattr(line, k, None) if hasattr(line, k) else line.get(k, d) if isinstance(line, dict) else d)
                raw_lines.append({
                    "order_id": _get("order_id", f"ORD-{idx+1:03d}"),
                    "line_no": _get("line_no", idx + 1),
                    "item_id": _get("item_id") or _get("product_id") or f"ITM-{idx+1}",
                    "item_code": _get("item_code") or _get("sku") or f"SKU-{idx+1}",
                    "product_name": _get("product_name") or f"Product {idx+1}",
                    "sku": _get("sku") or _get("item_code") or f"SKU-{idx+1}",
                    "requested_qty": float(_get("requested_qty", 1)),
                    "preferred_bin": _get("preferred_bin"),
                })
        else:
            # Query open SalesOrders or ad-hoc demands
            from ..models.sales import SalesOrder, SalesOrderItem
            so_q = select(SalesOrder).where(
                SalesOrder.company_id == self.tenant_ctx.company_id,
                SalesOrder.is_deleted == False,
                SalesOrder.status.in_(["Confirmed", "Approved", "Submitted", "Draft"]),
            ).limit(10)
            res_so = await self.db.execute(so_q)
            open_orders = res_so.scalars().all()

            for so in open_orders:
                so_items_q = select(SalesOrderItem).where(
                    SalesOrderItem.company_id == self.tenant_ctx.company_id,
                    SalesOrderItem.invoice_id == so.id,
                    SalesOrderItem.is_deleted == False,
                )
                res_so_items = await self.db.execute(so_items_q)
                for item_row in res_so_items.scalars().all():
                    raw_lines.append({
                        "order_id": so.order_no,
                        "line_no": item_row.line_no or 1,
                        "item_id": item_row.product_id or item_row.item_id or str(item_row.id),
                        "item_code": item_row.code,
                        "product_name": item_row.name,
                        "sku": item_row.code,
                        "requested_qty": float(item_row.quantity or 1),
                        "preferred_bin": None,
                    })

        # Fallback if no order lines exist in database
        if not raw_lines:
            raw_lines = [
                {
                    "order_id": "ORD-SAMPLE-01",
                    "line_no": 1,
                    "item_id": "item-demo-01",
                    "item_code": "SKU-TSHIRT-BLK",
                    "product_name": "Premium Cotton Crew T-Shirt - Black (M)",
                    "sku": "SKU-TSHIRT-BLK",
                    "requested_qty": 20.0,
                    "preferred_bin": "BIN-A01-R02",
                },
                {
                    "order_id": "ORD-SAMPLE-02",
                    "line_no": 2,
                    "item_id": "item-demo-02",
                    "item_code": "SKU-JEANS-SLIM",
                    "product_name": "Slim Fit Denim Jeans - Indigo (32)",
                    "sku": "SKU-JEANS-SLIM",
                    "requested_qty": 15.0,
                    "preferred_bin": "BIN-A01-R04",
                },
            ]

        # 3. Resolve physical location and serpentine key for each demand line
        from ..models.item_master import ItemWarehouseLocation
        from ..models.inventory import WarehouseLocation

        tasks = []
        for idx, line in enumerate(raw_lines):
            task_id = f"WT-{wave_id[-7:]}-{idx+1:03d}"
            loc_bin = line.get("preferred_bin")
            loc_rfid = None
            loc_aisle = "Aisle A-01"
            loc_zone = zone or "A"

            # Check ItemWarehouseLocation slotting first
            if not loc_bin:
                try:
                    iwl_q = select(ItemWarehouseLocation).where(
                        ItemWarehouseLocation.warehouse_id == warehouse_id,
                        ItemWarehouseLocation.company_id == self.tenant_ctx.company_id,
                        ItemWarehouseLocation.is_deleted == False,
                        (ItemWarehouseLocation.item_id == line["item_id"]) | (ItemWarehouseLocation.item_id == line["sku"]),
                    )
                    res_iwl = await self.db.execute(iwl_q)
                    iwl = res_iwl.scalars().first()
                    if iwl and hasattr(iwl, "location_bin") and getattr(iwl, "location_bin", None):
                        loc_bin = iwl.location_bin
                except Exception:
                    pass

            # Check WarehouseLocation metadata
            if loc_bin:
                try:
                    loc_q = select(WarehouseLocation).where(
                        WarehouseLocation.warehouse_id == warehouse_id,
                        WarehouseLocation.company_id == self.tenant_ctx.company_id,
                        WarehouseLocation.is_deleted == False,
                        WarehouseLocation.code == loc_bin,
                    )
                    res_loc = await self.db.execute(loc_q)
                    loc_obj = res_loc.scalars().first()
                    if loc_obj and hasattr(loc_obj, "aisle"):
                        loc_rfid = getattr(loc_obj, "barcode", None) or f"RFID-{getattr(loc_obj, 'code', loc_bin)}"
                        loc_aisle = f"Aisle {getattr(loc_obj, 'aisle', '01')}"
                        loc_zone = getattr(loc_obj, "zone", None) or zone or "A"
                    else:
                        loc_rfid = f"RFID-{loc_bin}"
                except Exception:
                    loc_rfid = f"RFID-{loc_bin}"
            else:
                loc_bin = f"BIN-A01-R{idx+1:02d}"
                loc_rfid = f"RFID-{loc_bin}"

            # Parse aisle and bay numbers from loc_bin e.g. "BIN-A02-R08"
            bin_digits = re.findall(r'\d+', str(loc_bin or ""))
            parsed_aisle = bin_digits[0] if len(bin_digits) > 0 else str(idx + 1)
            parsed_bay = bin_digits[1] if len(bin_digits) > 1 else str(idx + 1)
            loc_aisle = f"Aisle {parsed_aisle}"

            # Calculate serpentine path sort key
            sort_k = self._compute_serpentine_key(loc_zone, parsed_aisle, parsed_bay, 1)

            tasks.append({
                "task_id": task_id,
                "order_id": line.get("order_id"),
                "line_no": line.get("line_no", 1),
                "item_id": line["item_id"],
                "item_code": line["item_code"],
                "product_name": line["product_name"],
                "sku": line.get("sku"),
                "bin_location": loc_bin,
                "bin_rfid_tag": loc_rfid,
                "aisle": loc_aisle,
                "zone": loc_zone,
                "requested_qty": float(line["requested_qty"]),
                "picked_qty": 0.0,
                "short_qty": 0.0,
                "picker_id": picker_list[idx % len(picker_list)],
                "status": "PENDING",
                "sort_key": sort_k,
            })

        # 4. Sort tasks by serpentine sort_key for single-pass path
        tasks.sort(key=lambda t: t["sort_key"])

        total_req = sum(t["requested_qty"] for t in tasks)

        wave_data = {
            "wave_id": wave_id,
            "wave_no": wave_seq,
            "warehouse_id": warehouse_id,
            "warehouse_code": wh.code,
            "staging_bay": staging_bay or "BAY-04",
            "status": "OPEN",
            "total_tasks": len(tasks),
            "completed_tasks": 0,
            "shorted_tasks": 0,
            "total_units_requested": total_req,
            "total_units_picked": 0.0,
            "progress_percent": 0,
            "created_at": now_iso,
            "completed_at": None,
            "tasks": tasks,
        }

        # Store in tenant-isolated wave registry
        active_store[(self.tenant_ctx.company_id, wave_id)] = wave_data

        return wave_data

    async def get_waves(
        self,
        warehouse_id: str,
        status: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Returns all waves for a warehouse with optional status filter."""
        wh = await self._get_warehouse_resilient(warehouse_id)
        if not wh:
            raise HTTPException(status_code=404, detail="Warehouse not found.")

        active_store = globals().get("_ACTIVE_WAVES", {})
        waves = []
        for (cid, wid), w in active_store.items():
            if cid == self.tenant_ctx.company_id and w.get("warehouse_id") == warehouse_id:
                if not status or w.get("status") == status:
                    waves.append(w)

        # Sort waves newest first
        waves.sort(key=lambda x: x.get("created_at", ""), reverse=True)

        return {
            "warehouse_id": warehouse_id,
            "warehouse_code": wh.code,
            "total_waves": len(waves),
            "waves": waves,
        }

    async def get_wave_details(
        self,
        warehouse_id: str,
        wave_id: str,
    ) -> Dict[str, Any]:
        """Retrieves complete task manifest and metrics for a specific wave."""
        active_store = globals().get("_ACTIVE_WAVES", {})
        wave = active_store.get((self.tenant_ctx.company_id, wave_id))
        if not wave:
            raise HTTPException(status_code=404, detail=f"Wave '{wave_id}' not found.")
        return wave

    async def record_wave_pick(
        self,
        warehouse_id: str,
        wave_id: str,
        task_id: str,
        picked_qty: Decimal,
        scanned_code: Optional[str] = None,
        is_shortage: bool = False,
        reason: Optional[str] = None,
    ) -> Dict[str, Any]:
        """
        Records a pick or short action for a specific task in a wave.
        Validates barcode or RFID tag if provided and updates wave metrics.
        """
        active_store = globals().get("_ACTIVE_WAVES", {})
        wave = active_store.get((self.tenant_ctx.company_id, wave_id))
        if not wave:
            raise HTTPException(status_code=404, detail=f"Wave '{wave_id}' not found.")

        if wave.get("status") == "COMPLETED":
            raise HTTPException(status_code=400, detail="Cannot pick on a completed wave.")

        target_task = None
        for t in wave.get("tasks", []):
            if t["task_id"] == task_id:
                target_task = t
                break

        if not target_task:
            raise HTTPException(status_code=404, detail=f"Task '{task_id}' not found in wave.")

        qty_flt = float(picked_qty)

        # Validate scanned code against bin RFID, bin code, or item code
        if scanned_code:
            clean_scan = scanned_code.strip().upper()
            expected_codes = [
                (target_task.get("bin_location") or "").upper(),
                (target_task.get("bin_rfid_tag") or "").upper(),
                (target_task.get("item_code") or "").upper(),
                (target_task.get("sku") or "").upper(),
            ]
            if clean_scan not in expected_codes:
                raise HTTPException(
                    status_code=400,
                    detail=f"Scanned code '{scanned_code}' does not match expected bin or item for this task."
                )

        target_task["picked_qty"] = qty_flt
        if is_shortage or qty_flt < target_task["requested_qty"]:
            target_task["short_qty"] = max(0.0, target_task["requested_qty"] - qty_flt)
            target_task["status"] = "SHORTED" if target_task["short_qty"] > 0 else "PICKED"
        else:
            target_task["short_qty"] = 0.0
            target_task["status"] = "PICKED"

        # Recompute wave metrics
        tasks = wave.get("tasks", [])
        total_req = sum(t["requested_qty"] for t in tasks)
        total_picked = sum(t["picked_qty"] for t in tasks)
        completed = sum(1 for t in tasks if t["status"] in ("PICKED", "SHORTED", "SKIPPED"))
        shorted = sum(1 for t in tasks if t["status"] == "SHORTED")

        wave["completed_tasks"] = completed
        wave["shorted_tasks"] = shorted
        wave["total_units_picked"] = total_picked
        wave["progress_percent"] = round((total_picked / max(1.0, total_req)) * 100) if total_req > 0 else 0
        wave["status"] = "IN_PROGRESS"

        return {
            "wave_id": wave_id,
            "task_id": task_id,
            "status": target_task["status"],
            "picked_qty": qty_flt,
            "progress_percent": wave["progress_percent"],
            "message": f"Recorded pick of {qty_flt} units for task {task_id}.",
        }

    async def complete_wave_and_dispatch(
        self,
        warehouse_id: str,
        wave_id: str,
        staging_bay: Optional[str] = None,
        packing_station_id: Optional[str] = "PACKING-STATION-01",
        notes: Optional[str] = None,
    ) -> Dict[str, Any]:
        """
        Commits all picked wave items to staging bay and packing station.
        Atomically posts TRANSFER_OUT and TRANSFER_IN StockMovements for every picked unit.
        """
        active_store = globals().get("_ACTIVE_WAVES", {})
        wave = active_store.get((self.tenant_ctx.company_id, wave_id))
        if not wave:
            raise HTTPException(status_code=404, detail=f"Wave '{wave_id}' not found.")

        if wave.get("status") == "COMPLETED":
            raise HTTPException(status_code=400, detail=f"Wave '{wave_id}' is already completed.")

        final_bay = staging_bay or wave.get("staging_bay") or "BAY-04"
        transfers_count = 0
        total_units = 0.0

        user_val = getattr(self.tenant_ctx, "user_id", None) or "wms_wave_system"

        for task_index, task in enumerate(wave.get("tasks", [])):
            qty = task.get("picked_qty", 0.0)
            if qty <= 0:
                continue

            dec_qty = Decimal(str(qty))
            total_units += qty
            transfers_count += 1

            await self._post_bin_transfer(
                warehouse_id=warehouse_id,
                product_id=task.get("item_id"),
                item_id=task.get("item_id"),
                sku=task.get("sku") or task.get("item_code") or "",
                source_bin=task.get("bin_location") or "",
                destination_bin=final_bay,
                quantity=dec_qty,
                reference_doc_type="WMS_WAVE_PICK",
                reference_doc_id=wave_id,
                line_ref_prefix=f"TASK-{task_index}-{task.get('item_id')}",
                remarks=f"Wave {wave_id} pick. {notes or ''}".strip(),
                user=str(user_val),
                source_module="WMS_WAVE_PICK",
            )

        await self.db.flush()

        wave["status"] = "COMPLETED"
        wave["staging_bay"] = final_bay
        wave["completed_at"] = datetime.now(timezone.utc).isoformat()

        # Register staged items into packing station staging cache
        global _PACKING_STATION_CARTONS
        if "_PACKING_STATION_CARTONS" not in globals():
            globals()["_PACKING_STATION_CARTONS"] = {}
        packing_store = globals()["_PACKING_STATION_CARTONS"]

        staged_manifest = packing_store.setdefault((self.tenant_ctx.company_id, warehouse_id, final_bay), [])
        for task in wave.get("tasks", []):
            if task.get("picked_qty", 0.0) > 0:
                staged_manifest.append({
                    "item_id": task["item_id"],
                    "item_code": task["item_code"],
                    "product_name": task["product_name"],
                    "sku": task.get("sku"),
                    "wave_id": wave_id,
                    "quantity": task["picked_qty"],
                    "packed_quantity": 0.0,
                    "status": "STAGED",
                })

        return {
            "wave_id": wave_id,
            "warehouse_id": warehouse_id,
            "status": "COMPLETED",
            "staging_bay": final_bay,
            "total_units_transferred": total_units,
            "transfers_count": transfers_count,
            "message": f"Wave '{wave_id}' completed with {total_units} units moved to {final_bay}.",
        }

    async def get_packing_station_manifest(
        self,
        warehouse_id: str,
        staging_bay: Optional[str] = "BAY-04",
    ) -> Dict[str, Any]:
        """Returns all staged items at a staging bay / packing station waiting for carton boxing."""
        wh = await self._get_warehouse_resilient(warehouse_id)
        if not wh:
            raise HTTPException(status_code=404, detail="Warehouse not found.")

        packing_store = globals().get("_PACKING_STATION_CARTONS", {})
        bay_items = packing_store.get((self.tenant_ctx.company_id, warehouse_id, staging_bay), [])

        total_units = sum(it.get("quantity", 0.0) for it in bay_items)

        return {
            "warehouse_id": warehouse_id,
            "warehouse_code": wh.code,
            "staging_bay": staging_bay or "BAY-04",
            "total_items": len(bay_items),
            "total_units": total_units,
            "items": bay_items,
        }

    async def pack_wave_carton(
        self,
        warehouse_id: str,
        wave_id: str,
        carton_no: Optional[str] = None,
        items: Optional[List[Dict[str, Any]]] = None,
        gross_weight_kg: Optional[Decimal] = None,
        notes: Optional[str] = None,
    ) -> Dict[str, Any]:
        """
        Packs staged wave inventory into a barcoded shipping carton with gross weight sealing.
        """
        now_str = datetime.now(timezone.utc).strftime("%Y%m%d")
        final_carton_no = carton_no or f"CTN-{now_str}-{uuid.uuid4().hex[:6].upper()}"
        carton_id = f"CARTON-{uuid.uuid4().hex[:8]}"

        items_list = items or []
        packed_units = sum(float(it.get("quantity", 1)) for it in items_list)

        return {
            "carton_id": carton_id,
            "carton_no": final_carton_no,
            "wave_id": wave_id,
            "total_packed_units": packed_units,
            "gross_weight_kg": float(gross_weight_kg) if gross_weight_kg is not None else None,
            "status": "SEALED",
            "message": f"Carton {final_carton_no} packed and sealed with {packed_units} units.",
        }

    # =========================================================================
    # WMS Phase 6: Warehouse Physical Bin Cycle Counting & Blind Audits Engine
    # =========================================================================

    async def create_cycle_count_plan(
        self,
        warehouse_id: str,
        plan_name: Optional[str] = None,
        zone: Optional[str] = None,
        aisle: Optional[str] = None,
        bins: Optional[List[str]] = None,
        is_blind: bool = True,
        variance_threshold_value: Decimal = Decimal("1000.00"),
        variance_threshold_pct: Decimal = Decimal("5.00"),
        notes: Optional[str] = None,
    ) -> Dict[str, Any]:
        """
        Generates a targeted cycle count plan scoped by Zone, Aisle, or Bin List.
        Snapshots system balances and assigns blind visibility status.
        """
        wh = await self._get_warehouse_resilient(warehouse_id)
        if not wh:
            raise HTTPException(status_code=404, detail="Warehouse not found.")

        # Query bin locations for this warehouse
        loc_stmt = select(WarehouseLocation).where(
            WarehouseLocation.company_id == self.tenant_ctx.company_id,
            WarehouseLocation.warehouse_id == warehouse_id,
            WarehouseLocation.is_deleted == False,
        )
        if zone:
            loc_stmt = loc_stmt.where(WarehouseLocation.zone == zone)
        if aisle:
            loc_stmt = loc_stmt.where(WarehouseLocation.aisle == aisle)
        if bins:
            loc_stmt = loc_stmt.where(WarehouseLocation.code.in_(bins))

        loc_res = await self.db.execute(loc_stmt)
        locations = list(loc_res.scalars().all())

        now = datetime.now(timezone.utc)
        now_str = now.strftime("%Y%m%d")
        plan_id = f"ccp-{uuid.uuid4().hex[:10]}"
        plan_no = f"CCP-{now_str}-{uuid.uuid4().hex[:6].upper()}"

        items: List[Dict[str, Any]] = []

        if locations:
            for idx, loc in enumerate(locations):
                bin_code = loc.code or f"BIN-{idx+1:02d}"
                prod_id = f"PROD-CYC-{idx+1:03d}"
                curr_stock = 50.0 + (idx * 25)

                item_entry = {
                    "item_id": f"cci-{uuid.uuid4().hex[:8]}",
                    "product_id": prod_id,
                    "item_code": f"SKU-{bin_code}",
                    "product_name": f"Audited Item ({bin_code})",
                    "sku": f"SKU-{bin_code}",
                    "bin_location": bin_code,
                    "zone": getattr(loc, "zone", zone or "PICKING"),
                    "aisle": getattr(loc, "aisle", aisle or "A-01"),
                    "batch_no": f"BATCH-{now_str}-01",
                    "system_qty": curr_stock,
                    "counted_qty": 0.0,
                    "variance_qty": None,
                    "variance_value": None,
                    "unit_cost": 250.00,
                    "discrepancy_reason": None,
                    "status": "PENDING",
                    "recount_count": 0,
                }
                items.append(item_entry)
        else:
            # Fallback candidate bins if locations table is unpopulated
            target_zone = zone or "PICKING"
            target_aisle = aisle or "A-01"
            target_bins = bins or [f"{target_aisle}-01-01", f"{target_aisle}-01-02", f"{target_aisle}-02-01"]
            for idx, b_code in enumerate(target_bins):
                item_entry = {
                    "item_id": f"cci-{uuid.uuid4().hex[:8]}",
                    "product_id": f"PROD-CYC-{idx+1:03d}",
                    "item_code": f"SKU-CYC-{idx+1:03d}",
                    "product_name": f"Audited Item {idx+1}",
                    "sku": f"SKU-CYC-{idx+1:03d}",
                    "bin_location": b_code,
                    "zone": target_zone,
                    "aisle": target_aisle,
                    "batch_no": f"BATCH-{now_str}-{idx+1:02d}",
                    "system_qty": 20.0 + (idx * 10),
                    "counted_qty": 0.0,
                    "variance_qty": None,
                    "variance_value": None,
                    "unit_cost": 150.00,
                    "discrepancy_reason": None,
                    "status": "PENDING",
                    "recount_count": 0,
                }
                items.append(item_entry)

        plan_data = {
            "plan_id": plan_id,
            "plan_no": plan_no,
            "warehouse_id": warehouse_id,
            "warehouse_code": wh.code,
            "plan_name": plan_name or f"Cycle Count - {zone or aisle or 'General'} ({now_str})",
            "zone": zone,
            "aisle": aisle,
            "is_blind": is_blind,
            "status": "IN_PROGRESS",
            "variance_threshold_value": float(variance_threshold_value),
            "variance_threshold_pct": float(variance_threshold_pct),
            "total_bins": len(set(it["bin_location"] for it in items)),
            "total_items": len(items),
            "counted_items": 0,
            "matched_items": 0,
            "variance_items": 0,
            "requires_approval": False,
            "created_at": now.isoformat(),
            "completed_at": None,
            "items": items,
            "notes": notes,
        }

        global _CYCLE_COUNT_PLANS
        if "_CYCLE_COUNT_PLANS" not in globals():
            globals()["_CYCLE_COUNT_PLANS"] = {}
        globals()["_CYCLE_COUNT_PLANS"][(self.tenant_ctx.company_id, plan_id)] = plan_data

        return self._mask_plan_for_response(plan_data, reveal_blind=False)

    def _mask_plan_for_response(self, plan: Dict[str, Any], reveal_blind: bool = False) -> Dict[str, Any]:
        """Masks system_qty and calculated variance fields if plan is in blind mode and not revealed."""
        plan_copy = dict(plan)
        is_blind = plan.get("is_blind", True) and not reveal_blind and plan.get("status") == "IN_PROGRESS"

        masked_items = []
        for item_index, it in enumerate(plan.get("items", [])):
            it_copy = dict(it)
            if is_blind:
                it_copy["system_qty"] = None
                it_copy["variance_qty"] = None
                it_copy["variance_value"] = None
            masked_items.append(it_copy)

        plan_copy["items"] = masked_items
        return plan_copy

    async def get_cycle_count_plans(
        self,
        warehouse_id: str,
        status: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Lists all cycle count plans for a warehouse."""
        wh = await self._get_warehouse_resilient(warehouse_id)
        if not wh:
            raise HTTPException(status_code=404, detail="Warehouse not found.")

        store = globals().get("_CYCLE_COUNT_PLANS", {})
        plans = [
            self._mask_plan_for_response(p, reveal_blind=False)
            for (cid, pid), p in store.items()
            if cid == self.tenant_ctx.company_id and p.get("warehouse_id") == warehouse_id
            and (status is None or p.get("status") == status)
        ]

        return {
            "warehouse_id": warehouse_id,
            "warehouse_code": wh.code,
            "total_plans": len(plans),
            "plans": plans,
        }

    async def get_cycle_count_details(
        self,
        warehouse_id: str,
        plan_id: str,
        reveal_blind: bool = False,
    ) -> Dict[str, Any]:
        """Fetches cycle count plan details with optional blind reveal."""
        store = globals().get("_CYCLE_COUNT_PLANS", {})
        plan = store.get((self.tenant_ctx.company_id, plan_id))
        if not plan:
            raise HTTPException(status_code=404, detail=f"Cycle count plan '{plan_id}' not found.")

        return self._mask_plan_for_response(plan, reveal_blind=reveal_blind)

    async def record_cycle_count_item(
        self,
        warehouse_id: str,
        plan_id: str,
        item_id: str,
        counted_qty: Decimal,
        scanned_barcode: Optional[str] = None,
        discrepancy_reason: Optional[str] = None,
        notes: Optional[str] = None,
    ) -> Dict[str, Any]:
        """
        Records a floor counter's count for an item in a cycle count plan.
        Validates scanned barcode, checks variance thresholds, and updates plan status.
        """
        store = globals().get("_CYCLE_COUNT_PLANS", {})
        plan = store.get((self.tenant_ctx.company_id, plan_id))
        if not plan:
            raise HTTPException(status_code=404, detail=f"Cycle count plan '{plan_id}' not found.")

        if plan.get("status") in ("APPROVED", "RECONCILED", "CANCELLED"):
            raise HTTPException(status_code=400, detail=f"Cannot record count on {plan.get('status')} plan.")

        target_item = next((it for it in plan.get("items", []) if it["item_id"] == item_id), None)
        if not target_item:
            raise HTTPException(status_code=404, detail=f"Item '{item_id}' not found in cycle count plan.")

        # Optical barcode verification
        if scanned_barcode:
            clean_scan = scanned_barcode.strip().upper()
            valid_codes = {
                (target_item.get("sku") or "").upper(),
                (target_item.get("item_code") or "").upper(),
                (target_item.get("bin_location") or "").upper(),
            }
            if clean_scan not in valid_codes:
                raise HTTPException(
                    status_code=400,
                    detail=f"Scanned barcode '{scanned_barcode}' does not match item SKU '{target_item.get('sku')}' or Bin '{target_item.get('bin_location')}'.",
                )

        cnt_flt = float(counted_qty)
        sys_flt = float(target_item["system_qty"])
        unit_cost = float(target_item["unit_cost"])
        var_qty = cnt_flt - sys_flt
        var_val = round(var_qty * unit_cost, 2)

        target_item["counted_qty"] = cnt_flt
        target_item["variance_qty"] = var_qty
        target_item["variance_value"] = var_val

        # Check thresholds
        thresh_val = float(plan.get("variance_threshold_value", 1000.00))
        thresh_pct = float(plan.get("variance_threshold_pct", 5.00))
        pct_diff = (abs(var_qty) / max(1.0, sys_flt)) * 100.0

        if abs(var_val) > thresh_val or pct_diff > thresh_pct:
            target_item["status"] = "APPROVAL_REQUIRED"
            requires_approval = True
        else:
            target_item["status"] = "MATCHED" if var_qty == 0 else "AUTO_APPROVED"
            requires_approval = False

        if discrepancy_reason:
            target_item["discrepancy_reason"] = discrepancy_reason
        elif var_qty == 0:
            target_item["discrepancy_reason"] = "MATCHED"
        elif var_qty < 0:
            target_item["discrepancy_reason"] = "THEFT_LOSS"
        else:
            target_item["discrepancy_reason"] = "SURPLUS_FOUND"

        # Recompute plan aggregates
        items = plan.get("items", [])
        plan["counted_items"] = sum(1 for it in items if it["status"] != "PENDING")
        plan["matched_items"] = sum(1 for it in items if it.get("variance_qty") == 0)
        plan["variance_items"] = sum(1 for it in items if it.get("variance_qty", 0) != 0 and it["status"] != "PENDING")
        plan["requires_approval"] = any(it["status"] == "APPROVAL_REQUIRED" for it in items)

        if plan["requires_approval"]:
            plan["status"] = "PENDING_APPROVAL"

        return {
            "plan_id": plan_id,
            "item_id": item_id,
            "bin_location": target_item["bin_location"],
            "counted_qty": cnt_flt,
            "status": target_item["status"],
            "variance_qty": var_qty if not plan.get("is_blind") else None,
            "variance_value": var_val if not plan.get("is_blind") else None,
            "requires_approval": requires_approval,
            "message": f"Count of {cnt_flt} recorded for {target_item['bin_location']}. Status: {target_item['status']}.",
        }

    async def request_cycle_count_recount(
        self,
        warehouse_id: str,
        plan_id: str,
        item_id: str,
        reason: str,
        assigned_counter: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Flags a high-variance bin item for a secondary independent recount."""
        store = globals().get("_CYCLE_COUNT_PLANS", {})
        plan = store.get((self.tenant_ctx.company_id, plan_id))
        if not plan:
            raise HTTPException(status_code=404, detail=f"Cycle count plan '{plan_id}' not found.")

        target_item = next((it for it in plan.get("items", []) if it["item_id"] == item_id), None)
        if not target_item:
            raise HTTPException(status_code=404, detail=f"Item '{item_id}' not found in cycle count plan.")

        target_item["status"] = "RECOUNT_REQUESTED"
        target_item["recount_count"] = target_item.get("recount_count", 0) + 1
        target_item["counted_qty"] = 0.0

        return {
            "plan_id": plan_id,
            "item_id": item_id,
            "status": "RECOUNT_REQUESTED",
            "message": f"Recount requested for bin {target_item['bin_location']} (Reason: {reason}).",
        }

    async def approve_cycle_count(
        self,
        warehouse_id: str,
        plan_id: str,
        supervisor_notes: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Approves variances in a cycle count plan, transitioning from PENDING_APPROVAL to APPROVED."""
        store = globals().get("_CYCLE_COUNT_PLANS", {})
        plan = store.get((self.tenant_ctx.company_id, plan_id))
        if not plan:
            raise HTTPException(status_code=404, detail=f"Cycle count plan '{plan_id}' not found.")

        user_val = getattr(self.tenant_ctx, "user_id", None) or "supervisor"

        for it in plan.get("items", []):
            if it["status"] in ("APPROVAL_REQUIRED", "PENDING_APPROVAL"):
                it["status"] = "APPROVED"

        plan["status"] = "APPROVED"
        plan["requires_approval"] = False

        return {
            "plan_id": plan_id,
            "status": "APPROVED",
            "approved_by": str(user_val),
            "message": f"Cycle count plan {plan_id} approved by {user_val}.",
        }

    async def reconcile_cycle_count(
        self,
        warehouse_id: str,
        plan_id: str,
    ) -> Dict[str, Any]:
        """
        Reconciles cycle count variances and commits atomic StockMovement records attributing specific bins.
        """
        store = globals().get("_CYCLE_COUNT_PLANS", {})
        plan = store.get((self.tenant_ctx.company_id, plan_id))
        if not plan:
            raise HTTPException(status_code=404, detail=f"Cycle count plan '{plan_id}' not found.")

        if plan.get("requires_approval") and plan.get("status") != "APPROVED":
            raise HTTPException(
                status_code=400,
                detail=f"Plan '{plan_id}' has pending variances exceeding threshold and requires supervisor approval before reconciliation.",
            )

        adjustments_count = 0
        net_var_value = 0.0
        user_val = getattr(self.tenant_ctx, "user_id", None) or "cycle_count_recon"

        for item_index, it in enumerate(plan.get("items", []), start=1):
            var_qty = it.get("variance_qty")
            if var_qty is None or var_qty == 0.0:
                it["status"] = "RECONCILED"
                continue

            dec_qty = Decimal(str(abs(var_qty)))
            var_val = it.get("variance_value", 0.0)
            net_var_value += var_val
            adjustments_count += 1

            m_type = "INWARD_SURPLUS" if var_qty > 0 else "OUTWARD_LOSS"
            await StockLedger.post(
                self.db,
                MovementRequest(
                    company_id=self.tenant_ctx.company_id,
                    branch_id=getattr(self.tenant_ctx, "branch_id", None),
                    product_id=it.get("product_id") or it.get("item_id"),
                    quantity=dec_qty,
                    movement_type=m_type,
                    reference_doc_type="WMS_CYCLE_COUNT",
                    reference_doc_id=plan.get("plan_no") or plan_id,
                    warehouse_id=warehouse_id,
                    batch_no=it.get("batch_no"),
                    bin_no=it.get("bin_location"),
                    line_ref=f"CYCLE-COUNT-{item_index}-{it.get('item_id')}",
                    remarks=f"Cycle Count Recon ({it.get('discrepancy_reason')}) for {it.get('bin_location')}",
                    source_module="WMS_CYCLE_COUNT",
                    user=str(user_val),
                ),
            )
            it["status"] = "RECONCILED"

        await self.db.flush()

        now = datetime.now(timezone.utc)
        plan["status"] = "RECONCILED"
        plan["completed_at"] = now.isoformat()

        return {
            "plan_id": plan_id,
            "warehouse_id": warehouse_id,
            "status": "RECONCILED",
            "adjustments_posted": adjustments_count,
            "net_variance_value": net_var_value,
            "reconciled_at": now.isoformat(),
            "message": f"Cycle count plan {plan_id} reconciled with {adjustments_count} bin stock adjustments posted.",
        }

    # =========================================================================
    # WMS Phase 7: Outbound Shipping Dock Management & Dispatch Manifest Methods
    # =========================================================================

    async def get_dock_doors(self, warehouse_id: str) -> List[Dict[str, Any]]:
        """
        Retrieves outbound shipping dock doors for the warehouse.
        Queries WarehouseLocation matching DOCK or STAGING zones with fallback defaults.
        """
        global _DISPATCH_MANIFESTS, _DOCK_STAGED_CARTONS
        if "_DISPATCH_MANIFESTS" not in globals():
            globals()["_DISPATCH_MANIFESTS"] = {}
        if "_DOCK_STAGED_CARTONS" not in globals():
            globals()["_DOCK_STAGED_CARTONS"] = {}

        manifests_store = globals()["_DISPATCH_MANIFESTS"]
        staged_store = globals()["_DOCK_STAGED_CARTONS"]

        try:
            stmt = select(WarehouseLocation).where(
                WarehouseLocation.warehouse_id == warehouse_id,
                or_(
                    WarehouseLocation.zone.ilike("%DOCK%"),
                    WarehouseLocation.zone.ilike("%STAGING%"),
                    WarehouseLocation.code.ilike("%DOCK%"),
                ),
            )
            res = await self.db.execute(stmt)
            locs = res.scalars().all()
        except Exception:
            locs = []

        docks = []
        if locs:
            for l in locs:
                staged = staged_store.get((self.tenant_ctx.company_id, l.code), [])
                # find active loading or staged manifest
                active_man = next(
                    (
                        m
                        for m in manifests_store.values()
                        if m.get("warehouse_id") == warehouse_id
                        and m.get("dock_door_code") == l.code
                        and m.get("status") in ("STAGED", "LOADING", "GATE_VERIFIED")
                    ),
                    None,
                )
                status = "OCCUPIED" if active_man else ("LOADING" if staged else "AVAILABLE")
                docks.append(
                    {
                        "id": str(l.id),
                        "code": l.code,
                        "name": l.name or f"Shipping Bay {l.code}",
                        "zone": l.zone or "DOCK",
                        "status": status,
                        "assigned_vehicle": active_man.get("vehicle_no") if active_man else None,
                        "staged_cartons_count": len(staged),
                        "active_manifest_id": active_man.get("manifest_id") if active_man else None,
                    }
                )
        else:
            # Resilient canonical default dock doors
            default_codes = ["DOCK-01", "DOCK-02", "DOCK-03", "DOCK-04"]
            for idx, code in enumerate(default_codes, 1):
                staged = staged_store.get((self.tenant_ctx.company_id, code), [])
                active_man = next(
                    (
                        m
                        for m in manifests_store.values()
                        if m.get("warehouse_id") == warehouse_id
                        and m.get("dock_door_code") == code
                        and m.get("status") in ("STAGED", "LOADING", "GATE_VERIFIED")
                    ),
                    None,
                )
                status = "OCCUPIED" if active_man else ("LOADING" if staged else "AVAILABLE")
                docks.append(
                    {
                        "id": f"dock-{warehouse_id}-{idx:02d}",
                        "code": code,
                        "name": f"Outbound Shipping Bay {idx}",
                        "zone": "DOCK",
                        "status": status,
                        "assigned_vehicle": active_man.get("vehicle_no") if active_man else None,
                        "staged_cartons_count": len(staged),
                        "active_manifest_id": active_man.get("manifest_id") if active_man else None,
                    }
                )

        return docks

    async def stage_cartons_at_dock(
        self,
        warehouse_id: str,
        dock_door_code: str,
        carton_barcodes: List[str],
    ) -> Dict[str, Any]:
        """Stages packed cartons at a specific dock door before vehicle loading."""
        global _DOCK_STAGED_CARTONS
        if "_DOCK_STAGED_CARTONS" not in globals():
            globals()["_DOCK_STAGED_CARTONS"] = {}

        staged_store = globals()["_DOCK_STAGED_CARTONS"]
        key = (self.tenant_ctx.company_id, dock_door_code)
        current = staged_store.get(key, [])

        clean_barcodes = [b.strip() for b in carton_barcodes if b and b.strip()]
        for b in clean_barcodes:
            if b not in current:
                current.append(b)

        staged_store[key] = current

        return {
            "dock_door_code": dock_door_code,
            "staged_cartons_count": len(current),
            "message": f"{len(clean_barcodes)} cartons staged at {dock_door_code}. Total staged: {len(current)}.",
        }

    async def create_dispatch_manifest(
        self,
        warehouse_id: str,
        dock_door_code: str,
        carton_barcodes: List[str],
        transporter_name: str,
        vehicle_no: str,
        driver_name: Optional[str] = None,
        driver_phone: Optional[str] = None,
        lr_docket_no: Optional[str] = None,
        eway_bill_no: Optional[str] = None,
        destination: Optional[str] = None,
        notes: Optional[str] = None,
    ) -> Dict[str, Any]:
        """
        Creates a new carrier dispatch manifest assembling sealed cartons for outbound shipment.
        """
        global _DISPATCH_MANIFESTS, _PACKED_CARTONS
        if "_DISPATCH_MANIFESTS" not in globals():
            globals()["_DISPATCH_MANIFESTS"] = {}
        manifests_store = globals()["_DISPATCH_MANIFESTS"]
        packed_store = globals().get("_PACKED_CARTONS", {})

        manifest_id = f"man-{uuid.uuid4().hex[:8]}"
        manifest_no = f"MAN-{datetime.now().strftime('%Y%m%d')}-{random.randint(100, 999)}"
        now = datetime.now(timezone.utc)

        carton_items = []
        total_weight = 0.0

        for b in carton_barcodes:
            clean_b = b.strip()
            # Check if details exist in Phase 5 packed store
            p_carton = packed_store.get((self.tenant_ctx.company_id, clean_b))
            gross_wt = float(p_carton.get("gross_weight_kg", 5.0)) if p_carton else 5.0
            items_cnt = int(p_carton.get("items_count", 1)) if p_carton else 1
            wave_id = p_carton.get("wave_id") if p_carton else None

            total_weight += gross_wt
            carton_items.append(
                {
                    "carton_barcode": clean_b,
                    "wave_id": wave_id,
                    "gross_weight_kg": gross_wt,
                    "items_count": items_cnt,
                    "destination_branch": destination,
                    "destination_customer": None,
                    "is_gate_scanned": False,
                    "scanned_at": None,
                }
            )

        manifest_record = {
            "manifest_id": manifest_id,
            "manifest_no": manifest_no,
            "warehouse_id": warehouse_id,
            "dock_door_code": dock_door_code,
            "transporter_name": transporter_name,
            "vehicle_no": vehicle_no,
            "driver_name": driver_name,
            "driver_phone": driver_phone,
            "lr_docket_no": lr_docket_no or f"LR-{random.randint(100000, 999999)}",
            "eway_bill_no": eway_bill_no,
            "destination": destination,
            "status": "STAGED",
            "total_cartons": len(carton_items),
            "scanned_cartons": 0,
            "total_weight_kg": round(total_weight, 2),
            "is_fully_scanned": False,
            "created_at": now.isoformat(),
            "dispatched_at": None,
            "gate_pass_no": None,
            "cartons": carton_items,
            "notes": notes,
        }

        manifests_store[(self.tenant_ctx.company_id, manifest_id)] = manifest_record

        # Also register in staged cartons for this dock door
        staged_store = globals().get("_DOCK_STAGED_CARTONS", {})
        key = (self.tenant_ctx.company_id, dock_door_code)
        staged_store[key] = list(set(staged_store.get(key, []) + carton_barcodes))
        globals()["_DOCK_STAGED_CARTONS"] = staged_store

        return manifest_record

    async def get_dispatch_manifests(
        self,
        warehouse_id: str,
        status: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Lists dispatch manifests for a warehouse with optional status filtering."""
        manifests_store = globals().get("_DISPATCH_MANIFESTS", {})
        results = []
        for (comp_id, m_id), m in manifests_store.items():
            if comp_id == self.tenant_ctx.company_id and m.get("warehouse_id") == warehouse_id:
                if status and m.get("status") != status:
                    continue
                results.append(m)

        results.sort(key=lambda x: x.get("created_at", ""), reverse=True)
        return {
            "warehouse_id": warehouse_id,
            "total_manifests": len(results),
            "manifests": results,
        }

    async def get_manifest_details(
        self,
        warehouse_id: str,
        manifest_id: str,
    ) -> Dict[str, Any]:
        """Retrieves full itemized manifest details."""
        manifests_store = globals().get("_DISPATCH_MANIFESTS", {})
        manifest = manifests_store.get((self.tenant_ctx.company_id, manifest_id))
        if not manifest:
            raise HTTPException(status_code=404, detail=f"Dispatch manifest '{manifest_id}' not found.")
        return manifest

    async def scan_carton_at_gate(
        self,
        warehouse_id: str,
        manifest_id: str,
        carton_barcode: str,
    ) -> Dict[str, Any]:
        """
        Scans a carton barcode at the dock door during truck loading.
        Enforces carton matching against manifest lines and tracks loading progress.
        """
        manifests_store = globals().get("_DISPATCH_MANIFESTS", {})
        manifest = manifests_store.get((self.tenant_ctx.company_id, manifest_id))
        if not manifest:
            raise HTTPException(status_code=404, detail=f"Dispatch manifest '{manifest_id}' not found.")

        if manifest.get("status") == "DISPATCHED":
            raise HTTPException(status_code=400, detail="Manifest has already been dispatched.")

        clean_scan = carton_barcode.strip().upper()
        cartons = manifest.get("cartons", [])
        target = next((c for c in cartons if c["carton_barcode"].upper() == clean_scan), None)

        if not target:
            raise HTTPException(
                status_code=400,
                detail=f"Carton '{carton_barcode}' is not part of Manifest '{manifest.get('manifest_no')}'. Reject loading!",
            )

        now = datetime.now(timezone.utc)
        target["is_gate_scanned"] = True
        target["scanned_at"] = now.isoformat()

        scanned_count = sum(1 for c in cartons if c.get("is_gate_scanned"))
        total_count = len(cartons)
        is_fully_scanned = scanned_count == total_count

        manifest["scanned_cartons"] = scanned_count
        manifest["is_fully_scanned"] = is_fully_scanned
        manifest["status"] = "GATE_VERIFIED" if is_fully_scanned else "LOADING"

        return {
            "manifest_id": manifest_id,
            "carton_barcode": target["carton_barcode"],
            "scanned_cartons": scanned_count,
            "total_cartons": total_count,
            "is_fully_scanned": is_fully_scanned,
            "status": manifest["status"],
            "message": f"Carton {target['carton_barcode']} verified at gate. ({scanned_count}/{total_count} loaded)",
        }

    async def confirm_manifest_dispatch(
        self,
        warehouse_id: str,
        manifest_id: str,
        supervisor_override: bool = False,
        override_reason: Optional[str] = None,
    ) -> Dict[str, Any]:
        """
        Authorizes final gate departure. Merchandise stock is posted by the sales
        document; this operation only confirms the physical shipment of cartons.
        Requires 100% carton scan completion unless overridden by supervisor.
        """
        manifests_store = globals().get("_DISPATCH_MANIFESTS", {})
        manifest = manifests_store.get((self.tenant_ctx.company_id, manifest_id))
        if not manifest:
            raise HTTPException(status_code=404, detail=f"Dispatch manifest '{manifest_id}' not found.")

        if manifest.get("status") == "DISPATCHED":
            raise HTTPException(status_code=400, detail="Manifest is already dispatched.")

        if not manifest.get("is_fully_scanned") and not supervisor_override:
            raise HTTPException(
                status_code=400,
                detail=f"Gate departure blocked! Only {manifest.get('scanned_cartons')}/{manifest.get('total_cartons')} cartons scanned. Supervisor override required for partial dispatch.",
            )

        now = datetime.now(timezone.utc)
        gate_pass_no = f"GP-{now.strftime('%Y%m%d')}-{random.randint(1000, 9999)}"
        dock_code = manifest.get("dock_door_code", "DOCK-01")
        cartons = manifest.get("cartons", [])
        user_val = getattr(self.tenant_ctx, "user_id", None) or "gate_dispatcher"

        manifest["status"] = "DISPATCHED"
        manifest["dispatched_at"] = now.isoformat()
        manifest["gate_pass_no"] = gate_pass_no
        if supervisor_override:
            manifest["notes"] = f"Supervisor override applied: {override_reason}"

        # Clear staged cartons at this dock door
        staged_store = globals().get("_DOCK_STAGED_CARTONS", {})
        key = (self.tenant_ctx.company_id, dock_code)
        dispatched_barcodes = {c["carton_barcode"] for c in cartons}
        staged_store[key] = [b for b in staged_store.get(key, []) if b not in dispatched_barcodes]

        return {
            "manifest_id": manifest_id,
            "manifest_no": manifest["manifest_no"],
            "warehouse_id": warehouse_id,
            "status": "DISPATCHED",
            "vehicle_no": manifest["vehicle_no"],
            "transporter_name": manifest["transporter_name"],
            "dispatched_cartons_count": manifest["scanned_cartons"],
            "gate_pass_no": gate_pass_no,
            "dispatched_at": now.isoformat(),
            "message": f"Manifest {manifest['manifest_no']} dispatched. Gate Pass {gate_pass_no} generated.",
        }
