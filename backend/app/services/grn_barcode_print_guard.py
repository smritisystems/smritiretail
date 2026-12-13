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

from datetime import datetime, timezone
from decimal import Decimal
import hashlib
import json
from typing import Any, Dict, List, Optional, Tuple
import uuid

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..models.audit import ComplianceImmutableAuditLog
from ..models.barcode import PrintHistory
from ..models.inventory import Product
from ..models.item_master import Item, ItemBarcode, ItemVariant
from ..models.master_lookup import MasterType, MasterValue
from ..models.purchase import PurchaseOrder, PurchaseReceipt, PurchaseReceiptItem, Supplier
from .po_policy_config_service import POPolicyConfigService

_POSTED_GRN_STATUSES = {"RECEIVED", "POSTED", "COMPLETED"}
_OVERRIDE_ROLES = {"SYSADMIN", "ADMIN", "MANAGER", "STORE_MANAGER", "BRANCH_ADMIN"}
_CATEGORY_MASTER_CODES = ("PRODUCT_CATEGORY", "ITEM_CATEGORY", "CATEGORY", "CATEGORIES")


def resolve_effective_print_permission(
    *,
    classification_code: Optional[str],
    barcode_perm: Optional[bool],
    variant_perm: Optional[bool],
    style_perm: Optional[bool],
    category_perm: Optional[bool],
    policy_non_gs1_default: bool = False,
) -> Tuple[bool, str]:
    """
    Resolves tri-state barcode print permission along the catalog hierarchy:
      Barcode -> Variant (SKU/Product) -> Style/Article -> Category -> SystemParameter Default.
    Most-specific non-None boolean wins. If all levels inherit (None):
      - GS1 defaults to True ('Yes').
      - Non-GS1 defaults to policy_non_gs1_default (False / 'No' by default).
    """
    if barcode_perm is not None:
        return bool(barcode_perm), "BARCODE"
    if variant_perm is not None:
        return bool(variant_perm), "SKU"
    if style_perm is not None:
        return bool(style_perm), "STYLE"
    if category_perm is not None:
        return bool(category_perm), "CATEGORY"

    cls_upper = (classification_code or "").strip().upper() or "UNREGISTERED"
    if cls_upper == "GS1":
        return True, "GS1_DEFAULT"
    return bool(policy_non_gs1_default), "SYSTEM_DEFAULT"


async def resolve_category_print_permissions(
    db: AsyncSession,
    company_id: str,
    categories: List[str],
) -> Dict[str, Optional[bool]]:
    """Loads Category-level allow_barcode_print flags from master_values.data JSONB."""
    clean_cats = {c.strip().upper() for c in categories if c and c.strip()}
    if not clean_cats:
        return {}

    mt_ids = list(
        (
            await db.execute(
                select(MasterType.id).where(
                    func.upper(MasterType.code).in_(_CATEGORY_MASTER_CODES)
                )
            )
        )
        .scalars()
        .all()
    )
    if not mt_ids:
        return {}

    mv_rows = (
        await db.execute(
            select(MasterValue).where(
                MasterValue.master_type_id.in_(mt_ids),
                (MasterValue.company_id == company_id) | (MasterValue.company_id.is_(None)),
                MasterValue.active.is_(True),
                MasterValue.is_deleted.is_(False) | MasterValue.is_deleted.is_(None),
            )
        )
    ).scalars().all()

    out: Dict[str, Optional[bool]] = {}
    # Prefer company-specific values over global defaults when matching code or name
    ordered = sorted(mv_rows, key=lambda r: 0 if r.company_id is None else 1)
    for mv in ordered:
        data_bag = mv.data if isinstance(mv.data, dict) else {}
        if "allow_barcode_print" not in data_bag:
            continue
        raw_perm = data_bag.get("allow_barcode_print")
        if raw_perm is not None and not isinstance(raw_perm, bool):
            continue
        for key in (mv.code, mv.name):
            if key and key.strip().upper() in clean_cats:
                out[key.strip().upper()] = raw_perm
    return out


def _extract_actor(current_user: Any) -> Tuple[str, str]:
    username = (
        current_user.get("username")
        if isinstance(current_user, dict)
        else getattr(current_user, "username", None)
    ) or (
        current_user.get("email")
        if isinstance(current_user, dict)
        else getattr(current_user, "email", None)
    ) or "SYSTEM"
    raw_role = (
        current_user.get("role")
        if isinstance(current_user, dict)
        else getattr(current_user, "role", None)
    )
    role_val = raw_role.value if hasattr(raw_role, "value") else str(raw_role or "")
    return str(username), role_val.strip().upper()


def _record_print_override_audit(
    db: AsyncSession,
    company_id: str,
    *,
    actor_username: str,
    actor_role: str,
    block_type: str,
    reason: str,
    item_code: str = "",
    barcode: str = "",
    grn_id: Optional[str] = None,
    variant_id: Optional[str] = None,
    barcode_id: Optional[str] = None,
) -> None:
    snapshot = {
        "block_type": block_type,
        "item_code": item_code,
        "barcode": barcode,
        "variant_id": variant_id,
        "barcode_id": barcode_id,
        "grn_id": grn_id,
        "reason": reason,
        "actor_username": actor_username,
        "actor_role": actor_role,
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }
    raw_json = json.dumps(snapshot, sort_keys=True)
    db.add(
        ComplianceImmutableAuditLog(
            id=f"aud_{uuid.uuid4().hex[:12]}",
            company_id=company_id,
            event_type="BARCODE_PRINT_OVERRIDE",
            entity_name="item_barcodes",
            entity_id=barcode_id or variant_id or barcode or item_code or "PRINT_BATCH",
            actor_user_id=actor_username,
            actor_role=actor_role or "UNKNOWN",
            before_state_json=None,
            after_state_json=raw_json,
            action_summary=f"{block_type} print override by {actor_username} ({actor_role}) for barcode '{barcode or item_code}': {reason}",
            payload_hash=hashlib.sha256(raw_json.encode()).hexdigest(),
            worm_locked=True,
        )
    )


async def _find_item_barcode_row(
    db: AsyncSession,
    company_id: str,
    *,
    barcode_val: str = "",
    variant_id: Optional[str] = None,
    item_code: str = "",
) -> Optional[ItemBarcode]:
    clean_bc = (barcode_val or "").strip().upper()
    if clean_bc:
        row = (
            await db.execute(
                select(ItemBarcode)
                .where(
                    ItemBarcode.company_id == company_id,
                    func.upper(func.btrim(ItemBarcode.barcode)) == clean_bc,
                    ItemBarcode.is_deleted.is_(False),
                )
                .limit(1)
            )
        ).scalars().first()
        if row:
            return row

    resolved_var_id = (variant_id or "").strip() or None
    if not resolved_var_id and (item_code or "").strip():
        resolved_var_id = (
            await db.scalar(
                select(ItemVariant.id)
                .where(
                    ItemVariant.company_id == company_id,
                    ItemVariant.variant_sku == item_code.strip(),
                    ItemVariant.is_deleted.is_(False),
                )
                .limit(1)
            )
        )

    if resolved_var_id:
        rows = (
            await db.execute(
                select(ItemBarcode).where(
                    ItemBarcode.company_id == company_id,
                    ItemBarcode.variant_id == resolved_var_id,
                    ItemBarcode.is_deleted.is_(False),
                )
            )
        ).scalars().all()
        if rows:
            gs1_row = next(
                (r for r in rows if (r.classification_code or "").strip().upper() == "GS1"),
                None,
            )
            if gs1_row and not clean_bc:
                return gs1_row
            prim_row = next((r for r in rows if bool(r.is_primary)), None)
            return prim_row or rows[0]

    return None


async def _enforce_barcode_classification_print_permission(
    db: AsyncSession,
    company_id: str,
    *,
    policy: Any,
    actor_username: str,
    actor_role: str,
    override_reason: str,
    item_code: str,
    barcode_val: str,
    variant_id: Optional[str] = None,
    grn_id: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Enforces multi-level barcode print rules:
      Barcode -> SKU/Product -> Style/Article -> Category -> System Default (GS1=Yes, Non-GS1=No).
    Admin / Manager roles can override only when ALLOW_BLOCKED_BARCODE_OVERRIDE is enabled and reason is provided.
    """
    bc_row = await _find_item_barcode_row(
        db,
        company_id,
        barcode_val=barcode_val,
        variant_id=variant_id,
        item_code=item_code,
    )
    eff_variant_id = (bc_row.variant_id if bc_row and bc_row.variant_id else None) or variant_id
    var_row = (
        await db.get(ItemVariant, eff_variant_id)
        if eff_variant_id
        else None
    )
    eff_style_id = (
        (bc_row.item_id if bc_row and bc_row.item_id else None)
        or (var_row.item_id if var_row else None)
    )
    style_row = await db.get(Item, eff_style_id) if eff_style_id else None
    cat_perm = None
    if style_row and style_row.category:
        cat_map = await resolve_category_print_permissions(db, company_id, [style_row.category])
        cat_perm = cat_map.get(style_row.category.strip().upper())

    cls_code = (
        ((bc_row.classification_code or "").strip().upper() or "UNREGISTERED")
        if bc_row
        else "UNREGISTERED"
    )
    allow_print, resolved_source = resolve_effective_print_permission(
        classification_code=cls_code,
        barcode_perm=getattr(bc_row, "allow_barcode_print", None) if bc_row else None,
        variant_perm=getattr(var_row, "allow_barcode_print", None) if var_row else None,
        style_perm=getattr(style_row, "allow_barcode_print", None) if style_row else None,
        category_perm=cat_perm,
        policy_non_gs1_default=bool(getattr(policy, "allow_non_gs1_print_default", False)),
    )
    is_gs1 = cls_code == "GS1"
    is_override_role = actor_role in _OVERRIDE_ROLES
    allow_blocked_override = bool(getattr(policy, "allow_blocked_barcode_override", True))

    if allow_print:
        return {
            "classification_code": cls_code,
            "is_gs1": is_gs1,
            "allow_print": True,
            "resolved_source": resolved_source,
            "overridden": False,
        }

    if allow_blocked_override and is_override_role and override_reason:
        _record_print_override_audit(
            db,
            company_id,
            actor_username=actor_username,
            actor_role=actor_role,
            block_type="NON_GS1_BLOCK" if resolved_source == "SYSTEM_DEFAULT" else f"{resolved_source}_NO_PRINT_OVERRIDE",
            reason=override_reason,
            item_code=item_code,
            barcode=barcode_val or (bc_row.barcode if bc_row else ""),
            grn_id=grn_id,
            variant_id=eff_variant_id,
            barcode_id=bc_row.id if bc_row else None,
        )
        return {
            "classification_code": cls_code,
            "is_gs1": is_gs1,
            "allow_print": True,
            "resolved_source": resolved_source,
            "overridden": True,
        }

    bc_label = barcode_val or (bc_row.barcode if bc_row else item_code) or "unknown"
    source_desc = {
        "BARCODE": "this Barcode",
        "SKU": "this Product / SKU",
        "STYLE": "this Style / Article",
        "CATEGORY": "this Category",
        "SYSTEM_DEFAULT": "System Default (Non-GS1 blocked)",
    }.get(resolved_source, resolved_source)
    raise HTTPException(
        status_code=403,
        detail={
            "code": "SMRITI-PRINT-NON-GS1-BLOCKED" if resolved_source == "SYSTEM_DEFAULT" else "SMRITI-PRINT-BARCODE-BLOCKED",
            "title": "Barcode Printing Disabled",
            "explanation": (
                f"Barcode '{bc_label}' ({cls_code}) is set to 'No' (Do Not Print) at {source_desc}."
            ),
            "suggested_action": (
                "Assign a GS1 barcode, enable Print Permission ('Yes') at Barcode/SKU/Style/Category level, "
                "or have an Admin/Manager provide an override reason."
            ),
            "barcode": bc_label,
            "classification_code": cls_code,
            "resolved_source": resolved_source,
            "override_eligible": bool(allow_blocked_override and is_override_role),
        },
    )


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
    override_reason: Optional[str] = None,
) -> Dict[int, Dict[str, Any]]:
    """
    Authorize barcode label printing across:
    1. Posted GRN gate (configurable pre-GRN override default=False -> block by default).
    2. GS1 vs Non-GS1 SKU/barcode-level print permission (GS1 allowed by default; Non-GS1 default=No).
    3. Admin / Manager override with mandatory reason and immutable WORM audit trail.
    """
    policy = await POPolicyConfigService(db, tenant_ctx).get_policy()
    actor_username, actor_role = _extract_actor(current_user)
    is_override_role = actor_role in _OVERRIDE_ROLES
    effective_override_reason = (override_reason or reprint_reason or "").strip()
    allow_pre_grn_override = bool(getattr(policy, "allow_pre_grn_print_override", False))

    if not policy.enforce_grn_only_label_printing:
        authorized_open: Dict[int, Dict[str, Any]] = {}
        for idx, req_item in enumerate(items):
            bc_val = str(req_item.get("barcode") or "").strip()
            item_code = str(req_item.get("code") or req_item.get("itemCode") or req_item.get("item_code") or "").strip()
            var_id = str(req_item.get("variant_id") or "").strip() or None
            cls_res = await _enforce_barcode_classification_print_permission(
                db,
                tenant_ctx.company_id,
                policy=policy,
                actor_username=actor_username,
                actor_role=actor_role,
                override_reason=effective_override_reason,
                item_code=item_code,
                barcode_val=bc_val,
                variant_id=var_id,
            )
            authorized_open[idx] = {
                "barcode": bc_val,
                "classification_code": cls_res["classification_code"],
                "overridden": cls_res["overridden"],
            }
        return authorized_open

    norm_source = (source_type or "").strip().upper()
    pre_grn_override_used = False
    clean_grn_id = (grn_id or "").strip()
    if not clean_grn_id:
        cand_grns = {
            str(it.get("grn_id") or it.get("grnId") or "").strip()
            for it in items
            if (it.get("grn_id") or it.get("grnId"))
        }
        if len(cand_grns) == 1:
            clean_grn_id = next(iter(cand_grns))

    receipt: Optional[PurchaseReceipt] = None
    if norm_source and norm_source != "GRN":
        if allow_pre_grn_override and is_override_role and effective_override_reason:
            pre_grn_override_used = True
        else:
            raise HTTPException(
                status_code=403,
                detail={
                    "code": "SMRITI-PRINT-GRN-REQUIRED",
                    "title": "Pre-GRN Label Printing Prohibited",
                    "explanation": (
                        f"Please complete and post the GRN before printing barcode labels. "
                        f"Printing from '{norm_source}' is blocked by default."
                    ),
                    "suggested_action": "Open a posted GRN in Print Labels Studio and select only received items from that GRN.",
                    "override_eligible": bool(allow_pre_grn_override and is_override_role),
                },
            )
    elif not clean_grn_id:
        if allow_pre_grn_override and is_override_role and effective_override_reason:
            pre_grn_override_used = True
        else:
            raise HTTPException(
                status_code=403,
                detail={
                    "code": "SMRITI-PRINT-GRN-REQUIRED",
                    "title": "Posted GRN Required for Barcode Labels",
                    "explanation": "Please complete and post the GRN before printing barcode labels.",
                    "suggested_action": "Select a posted GRN first, then print labels for items received in that GRN.",
                    "override_eligible": bool(allow_pre_grn_override and is_override_role),
                },
            )
    else:
        receipt_stmt = select(PurchaseReceipt).where(
            (PurchaseReceipt.id == clean_grn_id) | (PurchaseReceipt.receipt_no == clean_grn_id),
            PurchaseReceipt.company_id == tenant_ctx.company_id,
            PurchaseReceipt.is_deleted.is_(False),
        )
        receipt = (await db.execute(receipt_stmt)).scalars().first()
        if not receipt:
            if allow_pre_grn_override and is_override_role and effective_override_reason:
                pre_grn_override_used = True
            else:
                raise HTTPException(
                    status_code=404,
                    detail={
                        "code": "SMRITI-PRINT-GRN-NOT-FOUND",
                        "title": "GRN Not Found",
                        "explanation": f"GRN '{clean_grn_id}' was not found. Please complete and post the GRN before printing barcode labels.",
                        "suggested_action": "Verify the GRN number and ensure it has been posted.",
                        "override_eligible": bool(allow_pre_grn_override and is_override_role),
                    },
                )
        elif (receipt.status or "").strip().upper() not in _POSTED_GRN_STATUSES:
            if allow_pre_grn_override and is_override_role and effective_override_reason:
                pre_grn_override_used = True
            else:
                raise HTTPException(
                    status_code=409,
                    detail={
                        "code": "SMRITI-PRINT-GRN-NOT-POSTED",
                        "title": "GRN Not Yet Posted",
                        "explanation": (
                            f"GRN '{receipt.receipt_no}' has status '{receipt.status}'. "
                            "Please complete and post the GRN before printing barcode labels."
                        ),
                        "suggested_action": "Post the GRN after goods inspection, then print labels for received quantities.",
                        "override_eligible": bool(allow_pre_grn_override and is_override_role),
                    },
                )

    if pre_grn_override_used:
        authorized_pre_grn: Dict[int, Dict[str, Any]] = {}
        for idx, req_item in enumerate(items):
            bc_val = str(req_item.get("barcode") or "").strip()
            item_code = str(req_item.get("code") or req_item.get("itemCode") or req_item.get("item_code") or "").strip()
            var_id = str(req_item.get("variant_id") or "").strip() or None
            _record_print_override_audit(
                db,
                tenant_ctx.company_id,
                actor_username=actor_username,
                actor_role=actor_role,
                block_type="PRE_GRN_OVERRIDE",
                reason=effective_override_reason,
                item_code=item_code,
                barcode=bc_val,
                grn_id=receipt.id if receipt else (clean_grn_id or None),
                variant_id=var_id,
            )
            cls_res = await _enforce_barcode_classification_print_permission(
                db,
                tenant_ctx.company_id,
                policy=policy,
                actor_username=actor_username,
                actor_role=actor_role,
                override_reason=effective_override_reason,
                item_code=item_code,
                barcode_val=bc_val,
                variant_id=var_id,
                grn_id=receipt.id if receipt else (clean_grn_id or None),
            )
            authorized_pre_grn[idx] = {
                "grn_id": receipt.id if receipt else None,
                "barcode": bc_val,
                "classification_code": cls_res["classification_code"],
                "reprint_reason": effective_override_reason,
                "overridden": True,
            }
        return authorized_pre_grn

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

    authorized_map: Dict[int, Dict[str, Any]] = {}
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
        req_code = str(req_item.get("code") or req_item.get("itemCode") or req_item.get("item_code") or "").strip()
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

        cls_res = await _enforce_barcode_classification_print_permission(
            db,
            tenant_ctx.company_id,
            policy=policy,
            actor_username=actor_username,
            actor_role=actor_role,
            override_reason=effective_override_reason,
            item_code=matched.code or req_code,
            barcode_val=assigned_barcode,
            variant_id=matched.variant_id or req_variant_id or None,
            grn_id=receipt.id,
        )

        qty = int(req_item.get("qty") or req_item.get("quantity") or 1)
        if qty <= 0:
            raise HTTPException(status_code=422, detail="Label print quantity must be at least 1.")

        already_printed = printed_counts.get(matched.id, 0)
        remaining = max(0, accepted_qty - already_printed)
        reprint_overridden = False
        if qty > remaining:
            reprint_authorized = (
                bool(policy.allow_grn_label_reprint_with_approval)
                and bool(effective_override_reason)
                and is_override_role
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
                            "Print within the received GRN quantity, or have an Admin/Manager "
                            "provide an authorized reprint reason."
                        ),
                        "accepted_qty": accepted_qty,
                        "already_printed": already_printed,
                        "remaining_qty": remaining,
                        "override_eligible": bool(policy.allow_grn_label_reprint_with_approval and is_override_role),
                    },
                )
            reprint_overridden = True
            _record_print_override_audit(
                db,
                tenant_ctx.company_id,
                actor_username=actor_username,
                actor_role=actor_role,
                block_type="GRN_REPRINT_OVERRIDE",
                reason=effective_override_reason,
                item_code=matched.code,
                barcode=assigned_barcode,
                grn_id=receipt.id,
                variant_id=matched.variant_id,
            )

        printed_counts[matched.id] = already_printed + qty
        authorized_map[idx] = {
            "grn_id": receipt.id,
            "grn_item_id": matched.id,
            "barcode": assigned_barcode,
            "receipt_no": receipt.receipt_no,
            "reprint_reason": effective_override_reason,
            "classification_code": cls_res["classification_code"],
            "overridden": bool(cls_res["overridden"] or reprint_overridden),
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
    policy = await POPolicyConfigService(db, type("T", (), {"company_id": company_id, "branch_id": None})()).get_policy()

    variant_ids = [gi.variant_id for gi in grn_items if gi.variant_id]
    variant_map: Dict[str, ItemVariant] = {}
    style_ids: set[str] = {gi.item_id for gi in grn_items if gi.item_id}
    if variant_ids:
        v_res = await db.execute(select(ItemVariant).where(ItemVariant.id.in_(variant_ids)))
        for v in v_res.scalars().all():
            variant_map[v.id] = v
            if v.item_id:
                style_ids.add(v.item_id)

    style_map: Dict[str, Item] = {}
    if style_ids:
        s_res = await db.execute(select(Item).where(Item.id.in_(list(style_ids))))
        for st in s_res.scalars().all():
            style_map[st.id] = st
    cat_perm_map = await resolve_category_print_permissions(
        db,
        company_id,
        [st.category for st in style_map.values() if st.category],
    )

    bc_values_upper = [b.strip().upper() for b in resolved_barcodes.values() if b and b.strip()]
    bc_meta_map: Dict[str, ItemBarcode] = {}
    if bc_values_upper:
        bc_rows = (
            await db.execute(
                select(ItemBarcode).where(
                    ItemBarcode.company_id == company_id,
                    func.upper(func.btrim(ItemBarcode.barcode)).in_(bc_values_upper),
                    ItemBarcode.is_deleted.is_(False),
                )
            )
        ).scalars().all()
        for bc_r in bc_rows:
            bc_meta_map[bc_r.barcode.strip().upper()] = bc_r

    rows: List[Dict[str, Any]] = []
    for gi in grn_items:
        prod = prod_map.get(gi.product_id)
        var = variant_map.get(gi.variant_id) if gi.variant_id else None
        st_obj = style_map.get(gi.item_id or (var.item_id if var else "") or (prod.item_id if prod else ""))
        attrs = (getattr(var, "attributes_json", None) or {}) if var else {}
        if not attrs and prod and isinstance(prod.attributes, dict):
            attrs = prod.attributes
        accepted_qty = max(0, int(Decimal(str(gi.quantity_received or 0))))
        printed_qty = printed_map.get(gi.id, 0)
        remaining_qty = max(0, accepted_qty - printed_qty)
        assigned_barcode = resolved_barcodes.get(gi.id, "")
        bc_meta = bc_meta_map.get(assigned_barcode.strip().upper()) if assigned_barcode else None
        cls_code = ((bc_meta.classification_code or "").strip().upper() or "UNREGISTERED") if bc_meta else "UNREGISTERED"
        cat_perm = cat_perm_map.get(st_obj.category.strip().upper()) if (st_obj and st_obj.category) else None
        allow_print, resolved_print_source = resolve_effective_print_permission(
            classification_code=cls_code,
            barcode_perm=getattr(bc_meta, "allow_barcode_print", None) if bc_meta else None,
            variant_perm=getattr(var, "allow_barcode_print", None) if var else None,
            style_perm=getattr(st_obj, "allow_barcode_print", None) if st_obj else None,
            category_perm=cat_perm,
            policy_non_gs1_default=bool(getattr(policy, "allow_non_gs1_print_default", False)),
        )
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
            "classification_code": cls_code,
            "is_gs1": cls_code == "GS1",
            "allow_barcode_print": getattr(bc_meta, "allow_barcode_print", None) if bc_meta else None,
            "allow_non_gs1_print": bool(allow_print) if cls_code != "GS1" else False,
            "allow_print": allow_print,
            "resolved_print_source": resolved_print_source,
            "mrp": float(gi.mrp or (var.mrp if var and var.mrp else (prod.mrp if prod else 0)) or 0),
            "costPrice": float(gi.cost_price or 0),
            "acceptedQty": accepted_qty,
            "printedQty": printed_qty,
            "remainingQty": remaining_qty,
            "printable": bool(assigned_barcode and accepted_qty > 0 and allow_print),
            "attributes": attrs,
        })

    return {
        "grn_id": receipt.id,
        "receipt_no": receipt.receipt_no,
        "status": receipt.status,
        "items": rows,
    }
