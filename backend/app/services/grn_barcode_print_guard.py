"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 6.99.34
Created      : 2026-12-08
Modified     : 2026-12-08
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Internal

GRN-Gated Barcode Label Print Authorization & Scoped Data Service.
Enforces:
  1. Zero barcode label printing before a GRN is posted (RECEIVED / POSTED).
  2. Post-GRN label printing scoped strictly to items and quantities received in that GRN.
  3. Audited reprint control when requested quantity exceeds remaining unprinted GRN units.
"""

from __future__ import annotations

from decimal import Decimal
from typing import Any, Dict, List, Optional, Tuple

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..models.barcode import PrintHistory
from ..models.inventory import Product
from ..models.item_master import ItemBarcode, ItemVariant
from ..models.purchase import PurchaseOrder, PurchaseReceipt, PurchaseReceiptItem, Supplier
from .po_policy_config_service import POPolicyConfigService

_POSTED_GRN_STATUSES = {"RECEIVED", "POSTED", "COMPLETED"}


async def _resolve_item_barcode_map(
    db: AsyncSession,
    company_id: str,
    receipt_items: List[PurchaseReceiptItem],
) -> Tuple[Dict[str, str], Dict[str, Product]]:
    """Resolve real assigned barcodes and product metadata for each GRN line item."""
    prod_ids = [it.product_id for it in receipt_items if it.product_id]
    variant_ids = [it.variant_id for it in receipt_items if it.variant_id]

    prod_map: Dict[str, Product] = {}
    if prod_ids:
        p_res = await db.execute(
            select(Product).where(Product.id.in_(prod_ids), Product.company_id == company_id)
        )
        for p in p_res.scalars().all():
            prod_map[p.id] = p
            if p.item_variant_id and p.item_variant_id not in variant_ids:
                variant_ids.append(p.item_variant_id)

    variant_bc_map: Dict[str, str] = {}
    if variant_ids:
        bc_res = await db.execute(
            select(ItemBarcode).where(
                ItemBarcode.company_id == company_id,
                ItemBarcode.variant_id.in_(variant_ids),
                ItemBarcode.is_deleted.is_(False),
            )
        )
        for bc in bc_res.scalars().all():
            if bc.status == "ASSIGNED" or bc.is_primary:
                if bc.is_primary or bc.variant_id not in variant_bc_map:
                    variant_bc_map[bc.variant_id] = bc.barcode

    resolved_barcodes: Dict[str, str] = {}
    for it in receipt_items:
        prod = prod_map.get(it.product_id)
        vid = it.variant_id or (prod.item_variant_id if prod else None)
        snap_bc = (getattr(it, "barcode", None) or "").strip()
        var_bc = (variant_bc_map.get(vid, "") if vid else "").strip()
        prod_bc = (prod.barcode or "").strip() if prod and prod.barcode and prod.barcode != prod.code else ""
        resolved = snap_bc or var_bc or prod_bc
        if resolved:
            resolved_barcodes[it.id] = resolved

    return resolved_barcodes, prod_map


async def _already_printed_by_grn_item(
    db: AsyncSession,
    company_id: str,
    grn_id: str,
) -> Dict[str, int]:
    """Return cumulative non-failed label quantities printed per GRN line item."""
    stmt = (
        select(PrintHistory.grn_item_id, func.coalesce(func.sum(PrintHistory.quantity), 0))
        .where(
            PrintHistory.company_id == company_id,
            PrintHistory.grn_id == grn_id,
            PrintHistory.grn_item_id.isnot(None),
            PrintHistory.status != "Failed",
            PrintHistory.is_deleted.is_(False),
        )
        .group_by(PrintHistory.grn_item_id)
    )
    rows = (await db.execute(stmt)).all()
    return {str(row[0]): int(row[1] or 0) for row in rows if row[0]}


async def enforce_grn_print_authorization(
    db: AsyncSession,
    tenant_ctx: Any,
    current_user: Any,
    *,
    source_type: Optional[str],
    grn_id: Optional[str],
    reprint_reason: Optional[str],
    items: List[Dict[str, Any]],
) -> Dict[int, Dict[str, str]]:
    """
    Authorize label printing strictly against a posted GRN when policy is enabled.
    Returns per-item mapping: {index: {"grn_id": ..., "grn_item_id": ..., "barcode": ..., "receipt_no": ...}}.
    """
    policy = await POPolicyConfigService(db, tenant_ctx).get_policy()
    if not policy.enforce_grn_only_label_printing:
        return {}

    norm_source = (source_type or "").strip().upper()
    if norm_source and norm_source != "GRN":
        raise HTTPException(
            status_code=403,
            detail={
                "code": "SMRITI-PRINT-GRN-REQUIRED",
                "title": "Pre-GRN Label Printing Prohibited",
                "explanation": (
                    f"Printing barcode labels from '{norm_source}' is blocked. "
                    "Labels can only be printed after goods arrive and the GRN is posted."
                ),
                "suggested_action": "Open a posted GRN in Print Labels Studio and select only received items from that GRN.",
            },
        )

    clean_grn_id = (grn_id or "").strip()
    if not clean_grn_id:
        # Support GRN reference supplied on item payload if uniform across items
        cand_grns = {
            str(it.get("grn_id") or it.get("grnId") or "").strip()
            for it in items
            if (it.get("grn_id") or it.get("grnId"))
        }
        if len(cand_grns) == 1:
            clean_grn_id = next(iter(cand_grns))

    if not clean_grn_id:
        raise HTTPException(
            status_code=403,
            detail={
                "code": "SMRITI-PRINT-GRN-REQUIRED",
                "title": "Posted GRN Required for Barcode Labels",
                "explanation": "No posted GRN was specified. Barcode labels cannot be printed before the GRN is posted.",
                "suggested_action": "Select a posted GRN first, then print labels for items received in that GRN.",
            },
        )

    receipt_stmt = select(PurchaseReceipt).where(
        (PurchaseReceipt.id == clean_grn_id) | (PurchaseReceipt.receipt_no == clean_grn_id),
        PurchaseReceipt.company_id == tenant_ctx.company_id,
        PurchaseReceipt.is_deleted.is_(False),
    )
    receipt = (await db.execute(receipt_stmt)).scalars().first()
    if not receipt:
        raise HTTPException(
            status_code=404,
            detail={
                "code": "SMRITI-PRINT-GRN-NOT-FOUND",
                "title": "GRN Not Found",
                "explanation": f"GRN '{clean_grn_id}' was not found.",
                "suggested_action": "Verify the GRN number and ensure it has been posted.",
            },
        )

    if (receipt.status or "").strip().upper() not in _POSTED_GRN_STATUSES:
        raise HTTPException(
            status_code=409,
            detail={
                "code": "SMRITI-PRINT-GRN-NOT-POSTED",
                "title": "GRN Not Yet Posted",
                "explanation": f"GRN '{receipt.receipt_no}' has status '{receipt.status}'. Barcode labels are locked until the GRN is posted.",
                "suggested_action": "Post the GRN after goods inspection, then print labels for received quantities.",
            },
        )

    grn_items_stmt = select(PurchaseReceiptItem).where(
        PurchaseReceiptItem.receipt_id == receipt.id,
        PurchaseReceiptItem.company_id == tenant_ctx.company_id,
        PurchaseReceiptItem.is_deleted.is_(False),
    )
    grn_items = list((await db.execute(grn_items_stmt)).scalars().all())
    if not grn_items:
        raise HTTPException(
            status_code=409,
            detail={
                "code": "SMRITI-PRINT-GRN-EMPTY",
                "title": "No Items in Posted GRN",
                "explanation": f"Posted GRN '{receipt.receipt_no}' has no active line items.",
                "suggested_action": "Select a posted GRN that contains received items.",
            },
        )

    resolved_barcodes, prod_map = await _resolve_item_barcode_map(db, tenant_ctx.company_id, grn_items)
    printed_counts = await _already_printed_by_grn_item(db, tenant_ctx.company_id, receipt.id)

    user_role = getattr(current_user, "role", None)
    role_str = str(user_role.value if hasattr(user_role, "value") else (user_role or "")).upper()
    clean_reprint_reason = (reprint_reason or "").strip()

    authorized_map: Dict[int, Dict[str, str]] = {}
    for idx, req_item in enumerate(items):
        item_grn = str(req_item.get("grn_id") or req_item.get("grnId") or clean_grn_id).strip()
        if item_grn not in (receipt.id, receipt.receipt_no):
            raise HTTPException(
                status_code=403,
                detail={
                    "code": "SMRITI-PRINT-CROSS-GRN-MIX",
                    "title": "Cross-GRN Print Batch Blocked",
                    "explanation": "Every label in a print request must belong to the same posted GRN.",
                    "suggested_action": "Print labels one posted GRN at a time.",
                },
            )

        req_grn_item_id = str(req_item.get("grn_item_id") or req_item.get("grnItemId") or "").strip()
        req_variant_id = str(req_item.get("variant_id") or "").strip()
        req_prod_id = str(req_item.get("product_id") or "").strip()
        req_code = str(req_item.get("code") or req_item.get("itemCode") or "").strip()
        req_barcode = str(req_item.get("barcode") or "").strip()

        matched: Optional[PurchaseReceiptItem] = None
        if req_grn_item_id:
            matched = next((gi for gi in grn_items if gi.id == req_grn_item_id), None)
        if not matched and req_variant_id:
            matched = next((gi for gi in grn_items if gi.variant_id == req_variant_id), None)
        if not matched and req_prod_id:
            matched = next((gi for gi in grn_items if gi.product_id == req_prod_id), None)
        if not matched and req_barcode:
            matched = next((gi for gi in grn_items if resolved_barcodes.get(gi.id) == req_barcode), None)
        if not matched and req_code:
            matched = next((gi for gi in grn_items if gi.code == req_code), None)

        if not matched:
            raise HTTPException(
                status_code=403,
                detail={
                    "code": "SMRITI-PRINT-ITEM-NOT-IN-GRN",
                    "title": "Item Not Received in This GRN",
                    "explanation": f"Item '{req_code or req_barcode or req_grn_item_id}' was not received in posted GRN '{receipt.receipt_no}'.",
                    "suggested_action": "Remove items not included in this posted GRN before printing.",
                },
            )

        accepted_qty = max(0, int(Decimal(str(matched.quantity_received or 0))))
        if accepted_qty <= 0:
            raise HTTPException(
                status_code=409,
                detail={
                    "code": "SMRITI-PRINT-ZERO-QTY",
                    "title": "Zero Received Quantity",
                    "explanation": f"Item '{matched.code}' has 0 received quantity in GRN '{receipt.receipt_no}'.",
                    "suggested_action": "Only received quantities can have barcode labels printed.",
                },
            )

        assigned_barcode = resolved_barcodes.get(matched.id, "").strip()
        if not assigned_barcode:
            raise HTTPException(
                status_code=409,
                detail={
                    "code": "SMRITI-PRINT-NO-BARCODE",
                    "title": "Barcode Not Yet Assigned",
                    "explanation": f"Item '{matched.code}' in GRN '{receipt.receipt_no}' does not have an assigned primary barcode.",
                    "suggested_action": "Ensure barcode assignment completed during GRN posting before printing.",
                },
            )

        qty = int(req_item.get("qty") or 1)
        if qty <= 0:
            raise HTTPException(status_code=422, detail="Label print quantity must be at least 1.")

        already_printed = printed_counts.get(matched.id, 0)
        remaining = max(0, accepted_qty - already_printed)
        if qty > remaining:
            reprint_authorized = (
                bool(policy.allow_grn_label_reprint_with_approval)
                and bool(clean_reprint_reason)
                and role_str in {"MANAGER", "SYSADMIN"}
            )
            if not reprint_authorized:
                raise HTTPException(
                    status_code=409,
                    detail={
                        "code": "SMRITI-PRINT-QTY-EXCEEDED",
                        "title": "Print Quantity Exceeds GRN Received Quantity",
                        "explanation": (
                            f"Requested {qty} labels for '{matched.code}', which exceeds the remaining "
                            f"allowable quantity ({remaining} of {accepted_qty} received in '{receipt.receipt_no}')."
                        ),
                        "suggested_action": (
                            "Print within the received GRN quantity, or have a Manager/SysAdmin "
                            "provide an authorized reprint reason."
                        ),
                        "accepted_qty": accepted_qty,
                        "already_printed": already_printed,
                        "remaining_qty": remaining,
                    },
                )

        printed_counts[matched.id] = already_printed + qty
        authorized_map[idx] = {
            "grn_id": receipt.id,
            "grn_item_id": matched.id,
            "barcode": assigned_barcode,
            "receipt_no": receipt.receipt_no,
            "reprint_reason": clean_reprint_reason,
        }

    return authorized_map


async def list_posted_grns_for_label_printing(
    db: AsyncSession,
    company_id: str,
    limit: int = 50,
) -> List[Dict[str, Any]]:
    """List posted GRNs with received pair totals and printed/remaining label counts."""
    grn_stmt = (
        select(PurchaseReceipt)
        .where(
            PurchaseReceipt.company_id == company_id,
            PurchaseReceipt.is_deleted.is_(False),
            PurchaseReceipt.status.in_(list(_POSTED_GRN_STATUSES)),
        )
        .order_by(PurchaseReceipt.created_at.desc())
        .limit(limit)
    )
    receipts = list((await db.execute(grn_stmt)).scalars().all())
    if not receipts:
        return []

    rec_ids = [r.id for r in receipts]
    sup_ids = list({r.supplier_id for r in receipts if r.supplier_id})
    po_ids = list({r.order_id for r in receipts if r.order_id})

    sup_map: Dict[str, str] = {}
    if sup_ids:
        for s in (await db.execute(select(Supplier).where(Supplier.id.in_(sup_ids)))).scalars().all():
            sup_map[s.id] = s.name

    po_map: Dict[str, str] = {}
    if po_ids:
        for po in (await db.execute(select(PurchaseOrder).where(PurchaseOrder.id.in_(po_ids)))).scalars().all():
            po_map[po.id] = po.order_no

    item_totals_rows = (
        await db.execute(
            select(
                PurchaseReceiptItem.receipt_id,
                func.count(PurchaseReceiptItem.id),
                func.coalesce(func.sum(PurchaseReceiptItem.quantity_received), 0),
            )
            .where(
                PurchaseReceiptItem.receipt_id.in_(rec_ids),
                PurchaseReceiptItem.company_id == company_id,
                PurchaseReceiptItem.is_deleted.is_(False),
            )
            .group_by(PurchaseReceiptItem.receipt_id)
        )
    ).all()
    item_stats = {str(r[0]): (int(r[1] or 0), int(Decimal(str(r[2] or 0)))) for r in item_totals_rows}

    printed_rows = (
        await db.execute(
            select(
                PrintHistory.grn_id,
                func.coalesce(func.sum(PrintHistory.quantity), 0),
            )
            .where(
                PrintHistory.company_id == company_id,
                PrintHistory.grn_id.in_(rec_ids),
                PrintHistory.status != "Failed",
                PrintHistory.is_deleted.is_(False),
            )
            .group_by(PrintHistory.grn_id)
        )
    ).all()
    printed_by_grn = {str(r[0]): int(r[1] or 0) for r in printed_rows if r[0]}

    out: List[Dict[str, Any]] = []
    for r in receipts:
        line_count, received_units = item_stats.get(r.id, (0, 0))
        printed_labels = printed_by_grn.get(r.id, 0)
        out.append({
            "id": r.id,
            "receipt_no": r.receipt_no,
            "order_id": r.order_id,
            "order_no": po_map.get(r.order_id, "") if r.order_id else "",
            "supplier_id": r.supplier_id,
            "supplier_name": sup_map.get(r.supplier_id, r.supplier_id),
            "status": r.status,
            "line_count": line_count,
            "received_units": received_units,
            "printed_labels": printed_labels,
            "remaining_labels": max(0, received_units - printed_labels),
            "created_at": r.created_at.isoformat() if r.created_at else None,
        })
    return out


async def list_posted_grn_printable_items(
    db: AsyncSession,
    company_id: str,
    grn_id: str,
) -> Dict[str, Any]:
    """Return ONLY items received in the specified posted GRN with remaining printable qty."""
    receipt = (
        await db.execute(
            select(PurchaseReceipt).where(
                (PurchaseReceipt.id == grn_id) | (PurchaseReceipt.receipt_no == grn_id),
                PurchaseReceipt.company_id == company_id,
                PurchaseReceipt.is_deleted.is_(False),
            )
        )
    ).scalars().first()
    if not receipt:
        raise HTTPException(status_code=404, detail=f"GRN '{grn_id}' was not found.")
    if (receipt.status or "").strip().upper() not in _POSTED_GRN_STATUSES:
        raise HTTPException(status_code=409, detail=f"GRN '{receipt.receipt_no}' is '{receipt.status}', not posted.")

    grn_items = list(
        (
            await db.execute(
                select(PurchaseReceiptItem).where(
                    PurchaseReceiptItem.receipt_id == receipt.id,
                    PurchaseReceiptItem.company_id == company_id,
                    PurchaseReceiptItem.is_deleted.is_(False),
                )
            )
        )
        .scalars()
        .all()
    )
    resolved_barcodes, prod_map = await _resolve_item_barcode_map(db, company_id, grn_items)
    printed_map = await _already_printed_by_grn_item(db, company_id, receipt.id)

    variant_ids = [gi.variant_id for gi in grn_items if gi.variant_id]
    variant_map: Dict[str, ItemVariant] = {}
    if variant_ids:
        v_res = await db.execute(select(ItemVariant).where(ItemVariant.id.in_(variant_ids)))
        for v in v_res.scalars().all():
            variant_map[v.id] = v

    rows: List[Dict[str, Any]] = []
    for gi in grn_items:
        prod = prod_map.get(gi.product_id)
        var = variant_map.get(gi.variant_id) if gi.variant_id else None
        attrs = (getattr(var, "attributes_json", None) or {}) if var else {}
        if not attrs and prod and isinstance(prod.attributes, dict):
            attrs = prod.attributes
        accepted_qty = max(0, int(Decimal(str(gi.quantity_received or 0))))
        printed_qty = printed_map.get(gi.id, 0)
        remaining_qty = max(0, accepted_qty - printed_qty)
        assigned_barcode = resolved_barcodes.get(gi.id, "")
        rows.append({
            "grn_id": receipt.id,
            "receipt_no": receipt.receipt_no,
            "grn_item_id": gi.id,
            "product_id": gi.product_id,
            "item_id": gi.item_id or (prod.item_id if prod else None),
            "variant_id": gi.variant_id or (prod.item_variant_id if prod else None),
            "itemCode": gi.code,
            "product": gi.name,
            "brand": (prod.brand if prod else None) or attrs.get("brand") or "",
            "style": (prod.style_code if prod else None) or attrs.get("style_code") or attrs.get("style") or gi.code,
            "shade": (var.color if var else None) or (prod.color if prod else None) or attrs.get("color") or "",
            "size": (var.size if var else None) or (prod.size if prod else None) or attrs.get("size") or "",
            "barcode": assigned_barcode,
            "mrp": float(gi.mrp or (var.mrp if var and var.mrp else (prod.mrp if prod else 0)) or 0),
            "costPrice": float(gi.cost_price or 0),
            "acceptedQty": accepted_qty,
            "printedQty": printed_qty,
            "remainingQty": remaining_qty,
            "printable": bool(assigned_barcode and accepted_qty > 0),
            "attributes": attrs,
        })

    return {
        "grn_id": receipt.id,
        "receipt_no": receipt.receipt_no,
        "status": receipt.status,
        "items": rows,
    }
