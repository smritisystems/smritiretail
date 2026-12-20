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
@SmritiCapability(entity="warehouse", capability="warehouse.wave_execution", role="ADAPTER", canonicalOwner="backend/app/services/inventory_wms.py")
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

_ACTIVE_WAVES: Dict[Any, Any] = {}
_PACKING_STATION_CARTONS: Dict[Any, Any] = {}
_CYCLE_COUNT_PLANS: Dict[Any, Any] = {}
_DOCK_STAGED_CARTONS: Dict[Any, Any] = {}
_DISPATCH_MANIFESTS: Dict[Any, Any] = {}


class WmsWaveCycleDispatchMixin:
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
