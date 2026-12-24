"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 7.2.0
Created      : 2026-08-22
Modified     : 2026-12-20
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Internal
@SmritiCapability(entity="stock_transfer", capability="inventory.stock_transfer", role="ADAPTER", canonicalOwner="backend/app/services/inventory_wms.py")
"""

from decimal import Decimal
from typing import List, Dict, Any, Optional
from datetime import datetime, timezone, date
from fastapi import HTTPException
from sqlalchemy.future import select
from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import selectinload

from ..models.inventory import (
    Warehouse, Product, ProductBatchStock, StockTransfer, StockTransferItem, TransferStatus
)
from .identity.engine import IdentityEngine
from .stock_ledger import MovementRequest, StockLedger


class WmsStockTransferMixin:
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
                ProductBatchStock.is_deleted.is_(False),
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
        allow_negative_stock: bool = False,
    ) -> ProductBatchStock:
        """
        Atomically updates batch inventory, writes an audit StockMovement,
        and synchronizes the cached products.stock aggregate.
        """
        # 1. Verify product exists
        q_prod = select(Product).where(
            Product.id == product_id,
            Product.company_id == self.tenant_ctx.company_id,
            Product.is_deleted.is_(False)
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
                Product.is_deleted.is_(False)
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
            ProductBatchStock.is_deleted.is_(False)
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
            ProductBatchStock.is_deleted.is_(False)
        ).with_for_update()
        res_batch = await self.db.execute(q_batch)
        batch_stock = res_batch.scalars().first()

        qty_delta_dec = Decimal(str(qty_delta))

        if not batch_stock:
            if qty_delta_dec < 0:
                # If product has aggregate stock >= requested deduction, initialize opening batch
                agg_stock = Decimal(str(product.stock or 0))
                if agg_stock >= abs(qty_delta_dec) or allow_negative_stock:
                    # DB check constraint chk_batch_stock_positive permits negative balance only on batch 'DEFAULT'
                    if allow_negative_stock and agg_stock < abs(qty_delta_dec) and batch_no != "DEFAULT":
                        batch_no = "DEFAULT"
                        res_def = await self.db.execute(
                            select(ProductBatchStock).where(
                                ProductBatchStock.company_id == self.tenant_ctx.company_id,
                                ProductBatchStock.warehouse_id == warehouse_id,
                                ProductBatchStock.product_id == product_id,
                                ProductBatchStock.batch_no == "DEFAULT",
                                ProductBatchStock.is_deleted.is_(False),
                            ).with_for_update()
                        )
                        batch_stock = res_def.scalars().first()
                    if not batch_stock:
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
                            f"SMRITI-STOCK-001: Insufficient stock available for {product.name or product.sku or product_id} "
                            f"(Available: {agg_stock}, Requested: {abs(qty_delta_dec)})."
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
                    if not allow_negative_stock:
                        raise HTTPException(
                            status_code=400,
                            detail=f"SMRITI-STOCK-001: Insufficient available stock in batch {batch_no}. Available: {available}, Requested: {abs(qty_delta_dec)}."
                        )
                    # Route negative-stock deduction through DEFAULT batch so chk_batch_stock_positive holds
                    if batch_no != "DEFAULT":
                        batch_no = "DEFAULT"
                        res_def = await self.db.execute(
                            select(ProductBatchStock).where(
                                ProductBatchStock.company_id == self.tenant_ctx.company_id,
                                ProductBatchStock.warehouse_id == warehouse_id,
                                ProductBatchStock.product_id == product_id,
                                ProductBatchStock.batch_no == "DEFAULT",
                                ProductBatchStock.is_deleted.is_(False),
                            ).with_for_update()
                        )
                        def_batch = res_def.scalars().first()
                        if not def_batch:
                            pbs_id = IdentityEngine.generate_technical_id()
                            def_batch = ProductBatchStock(
                                id=pbs_id,
                                uuid=pbs_id,
                                company_id=self.tenant_ctx.company_id,
                                branch_id=self.tenant_ctx.branch_id,
                                product_id=product_id,
                                warehouse_id=warehouse_id,
                                batch_no="DEFAULT",
                                mfg_date=mfg_date,
                                expiry_date=expiry_date,
                                mrp=mrp or product.mrp,
                                purchase_rate=purchase_rate or unit_cost or product.buying_price,
                                sale_rate=sale_rate or product.price,
                                quantity=Decimal("0.0000"),
                                reserved_quantity=Decimal("0.0000"),
                                damaged_quantity=Decimal("0.0000"),
                                last_counted_date=datetime.now(timezone.utc),
                            )
                            self.db.add(def_batch)
                        batch_stock = def_batch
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
            allow_negative_stock=allow_negative_stock,
        )
        await StockLedger.post(self.db, post_req)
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
            Warehouse.is_deleted.is_(False)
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
                StockTransfer.is_deleted.is_(False)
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
                    StockTransfer.is_deleted.is_(False)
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
            StockTransfer.is_deleted.is_(False)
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
            StockTransfer.is_deleted.is_(False)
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
            StockTransfer.is_deleted.is_(False)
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
            StockTransfer.is_deleted.is_(False)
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
            StockTransfer.is_deleted.is_(False)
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

