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
Classification: Core Domain Service — Multi-Attribute & Price Bulk Update Engine
@SmritiCapability(entity="item", capability="item.catalog", role="ADAPTER", canonicalOwner="backend/app/services/item_domain_svc.py")
"""

import hashlib
import json
import uuid
from decimal import Decimal
from typing import Any, Dict, List, Optional, Tuple

from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..models.audit import ComplianceImmutableAuditLog
from ..models.inventory import Product
from ..models.item_master import (
    Item,
    ItemBarcode,
    ItemPrice,
    ItemSalesSetting,
    ItemVariant,
)
from ..models.pricing import PriceBookEntry
from .gst_governance import parse_non_blank_gst_rate, sync_variant_tax_to_linked_records


def _pick_text(row: Dict[str, Any], *keys: str) -> Optional[str]:
    for key in keys:
        val = row.get(key)
        if val is not None and str(val).strip() != "":
            return str(val).strip()
    return None


def _pick_decimal(row: Dict[str, Any], *keys: str) -> Optional[Decimal]:
    for key in keys:
        if key not in row:
            continue
        raw = row.get(key)
        if raw is None:
            continue
        s = (
            str(raw)
            .strip()
            .replace(",", "")
            .replace("$", "")
            .replace("₹", "")
            .replace("Rs.", "")
            .replace("Rs", "")
            .replace("%", "")
            .strip()
        )
        if not s or s.lower() in ("null", "none", "nan", "n/a", "-"):
            continue
        try:
            return Decimal(s)
        except Exception:
            continue
    return None


def _fmt_num(val: Optional[Decimal | float]) -> Optional[float]:
    if val is None:
        return None
    return round(float(val), 2)


async def resolve_existing_variant_barcode_first(
    db: AsyncSession,
    *,
    company_id: str,
    barcodes: List[str],
    sku: Optional[str],
) -> Tuple[Optional[ItemVariant], Optional[Item], Optional[str], Optional[str]]:
    """
    Resolves an existing SKU for bulk updates using strict precedence:
      1) Active company-scoped ItemBarcode -> variant_id
      2) ItemVariant.variant_sku (fallback when barcode is absent/unmatched)
    Never creates phantom variants.
    """
    for raw_bc in barcodes:
        clean_bc = str(raw_bc or "").strip()
        if not clean_bc:
            continue
        bc_row = (
            await db.execute(
                select(ItemBarcode).where(
                    ItemBarcode.company_id == company_id,
                    func.upper(func.btrim(ItemBarcode.barcode)) == clean_bc.upper(),
                    ItemBarcode.is_deleted.is_(False),
                )
            )
        ).scalars().first()
        if bc_row and bc_row.variant_id:
            var = await db.scalar(
                select(ItemVariant).where(
                    ItemVariant.company_id == company_id,
                    ItemVariant.id == bc_row.variant_id,
                    ItemVariant.is_deleted.is_(False),
                )
            )
            if var:
                item = await db.scalar(
                    select(Item).where(
                        Item.company_id == company_id,
                        Item.id == var.item_id,
                        Item.is_deleted.is_(False),
                    )
                )
                return var, item, bc_row.barcode, "BARCODE"

    if sku and sku.strip():
        clean_sku = sku.strip().upper()
        var = await db.scalar(
            select(ItemVariant).where(
                ItemVariant.company_id == company_id,
                func.upper(func.btrim(ItemVariant.variant_sku)) == clean_sku,
                ItemVariant.is_deleted.is_(False),
            )
        )
        if var:
            item = await db.scalar(
                select(Item).where(
                    Item.company_id == company_id,
                    Item.id == var.item_id,
                    Item.is_deleted.is_(False),
                )
            )
            prim_bc = await db.scalar(
                select(ItemBarcode.barcode).where(
                    ItemBarcode.company_id == company_id,
                    ItemBarcode.variant_id == var.id,
                    ItemBarcode.is_deleted.is_(False),
                ).order_by(ItemBarcode.is_primary.desc(), ItemBarcode.created_at.asc())
            )
            return var, item, prim_bc, "SKU"

    return None, None, None, None


async def snapshot_variant_state(
    db: AsyncSession,
    *,
    company_id: str,
    variant: ItemVariant,
    item: Optional[Item],
) -> Dict[str, Any]:
    """Captures the current effective pricing, attributes, and stock before bulk mutation."""
    ip = await db.scalar(
        select(ItemPrice).where(ItemPrice.item_variant_id == variant.id)
    )
    iss = await db.scalar(
        select(ItemSalesSetting).where(ItemSalesSetting.item_variant_id == variant.id)
    )
    linked_products = (
        await db.execute(
            select(Product).where(
                Product.company_id == company_id,
                or_(
                    Product.item_variant_id == variant.id,
                    Product.sku == variant.variant_sku,
                    Product.code == variant.variant_sku,
                ),
                Product.is_deleted.is_(False),
            )
        )
    ).scalars().all()

    stock_qty = sum(float(p.stock or 0) for p in linked_products)
    eff_mrp = (
        (ip.mrp if ip and ip.mrp and float(ip.mrp) > 0 else None)
        or (iss.mrp if iss and iss.mrp and float(iss.mrp) > 0 else None)
        or variant.mrp
        or (item.mrp if item else None)
        or Decimal("0.00")
    )
    eff_selling = (
        (ip.selling_price if ip and ip.selling_price and float(ip.selling_price) > 0 else None)
        or (iss.selling_price if iss and iss.selling_price and float(iss.selling_price) > 0 else None)
        or variant.selling_price
        or (item.selling_price if item else None)
        or Decimal("0.00")
    )
    eff_cost = (
        (ip.cost_price if ip and ip.cost_price and float(ip.cost_price) > 0 else None)
        or variant.cost_price
        or (item.cost_price if item else None)
        or Decimal("0.00")
    )

    return {
        "variant_id": variant.id,
        "variant_sku": variant.variant_sku,
        "item_id": variant.item_id,
        "item_code": item.item_code if item else None,
        "item_name": item.item_name if item else variant.variant_name,
        "mrp": _fmt_num(eff_mrp),
        "selling_price": _fmt_num(eff_selling),
        "cost_price": _fmt_num(eff_cost),
        "color": variant.color,
        "size": variant.size,
        "hsn_code": variant.hsn_code or (item.hsn_code if item else None),
        "tax_rate": _fmt_num(variant.tax_rate if variant.tax_rate is not None else (item.tax_rate if item else None)),
        "brand": item.brand if item else None,
        "category": item.category if item else None,
        "department": item.department if item else None,
        "gender": item.gender if item else None,
        "stock_qty": stock_qty,
    }


async def evaluate_sku_attribute_update(
    db: AsyncSession,
    *,
    company_id: str,
    row: Dict[str, Any],
    row_num: int,
    variant: ItemVariant,
    item: Optional[Item],
    matched_barcode: Optional[str],
    matched_by: Optional[str],
    batch_color_size_targets: Dict[Tuple[str, str, str], Tuple[int, str]],
) -> Dict[str, Any]:
    """
    Validates a candidate multi-attribute SKU update row and constructs:
      - Old vs New field diff (`changes`)
      - Price invariant (`MRP >= Selling Price`) & below-cost warning
      - Sibling Color/Size uniqueness guard (both DB siblings & intra-batch)
      - Live stock > 0 warning when physical identity (`color`/`size`) changes
    """
    snap = await snapshot_variant_state(
        db, company_id=company_id, variant=variant, item=item
    )

    new_mrp_dec = _pick_decimal(row, "mrp", "MRP", "planned_mrp", "PLANNED_MRP")
    new_selling_dec = _pick_decimal(row, "sellingPrice", "selling_price", "price", "SELLING_PRICE", "sale_price", "Sale Price")
    new_cost_dec = _pick_decimal(row, "costPrice", "cost_price", "cost", "COST_PRICE", "LANDED_COST_PRICE", "buying_price", "buyingPrice")
    new_color = _pick_text(row, "color", "colour", "COLOR", "Color", "shade")
    new_size = _pick_text(row, "size", "SIZE", "Size")
    new_hsn = _pick_text(row, "hsnCode", "hsn", "hsn_code", "HSN_CODE", "HSN", "hsn_sac")
    new_name = _pick_text(row, "name", "itemName", "item_name", "itemDescription", "item_description", "ITEM_DESCRIPTION", "product_name", "product", "description")
    new_brand = _pick_text(row, "brand", "Brand", "BRAND_NAME", "brand_name")
    new_category = _pick_text(row, "category", "Category", "product_category")
    new_dept = _pick_text(row, "department", "Department", "MERCHANDISE_DEPARTMENT", "dept")
    new_gender = _pick_text(row, "gender", "Gender", "GENDER", "Gndr")

    raw_tax = (
        row.get("gstPercentage")
        if row.get("gstPercentage") not in (None, "")
        else row.get("gst_percentage")
        if row.get("gst_percentage") not in (None, "")
        else row.get("tax_rate")
        if row.get("tax_rate") not in (None, "")
        else row.get("taxRate")
        if row.get("taxRate") not in (None, "")
        else row.get("gst")
        if row.get("gst") not in (None, "")
        else row.get("GST %")
        if row.get("GST %") not in (None, "")
        else row.get("GST_RATE_PERCENT")
        if row.get("GST_RATE_PERCENT") not in (None, "")
        else row.get("product_tax", row.get("PRODUCT_TAX"))
    )

    errors: List[str] = []
    structured_errors: List[Dict[str, Any]] = []
    warnings: List[str] = []

    new_tax_dec: Optional[Decimal] = None
    if raw_tax is not None and str(raw_tax).strip() != "":
        try:
            parsed_tax, _ = parse_non_blank_gst_rate(raw_tax, default_when_blank=False)
            new_tax_dec = parsed_tax
        except ValueError as exc:
            msg = str(exc)
            errors.append(msg)
            structured_errors.append({
                "row_number": row_num,
                "field": "gst_percentage",
                "code": "INVALID_GST_RATE",
                "message": msg,
                "original_value": str(raw_tax),
                "suggested_action": "Enter a valid GST % (0, 5, 18, or 40).",
            })

    if new_mrp_dec is not None and new_mrp_dec < 0:
        msg = f"MRP ({new_mrp_dec}) cannot be negative."
        errors.append(msg)
        structured_errors.append({
            "row_number": row_num,
            "field": "mrp",
            "code": "INVALID_MRP",
            "message": msg,
            "original_value": str(new_mrp_dec),
            "suggested_action": "Enter a non-negative MRP.",
        })

    if new_selling_dec is not None and new_selling_dec < 0:
        msg = f"Selling price ({new_selling_dec}) cannot be negative."
        errors.append(msg)
        structured_errors.append({
            "row_number": row_num,
            "field": "selling_price",
            "code": "INVALID_SELLING_PRICE",
            "message": msg,
            "original_value": str(new_selling_dec),
            "suggested_action": "Enter a non-negative selling price.",
        })

    eff_mrp = float(new_mrp_dec) if new_mrp_dec is not None else float(snap["mrp"] or 0.0)
    eff_selling = float(new_selling_dec) if new_selling_dec is not None else float(snap["selling_price"] or 0.0)
    eff_cost = float(new_cost_dec) if new_cost_dec is not None else float(snap["cost_price"] or 0.0)

    if eff_mrp > 0 and eff_selling > eff_mrp:
        msg = f"MRP ({eff_mrp:g}) must be >= Selling Price ({eff_selling:g})."
        errors.append(msg)
        structured_errors.append({
            "row_number": row_num,
            "field": "selling_price",
            "code": "SELLING_PRICE_EXCEEDS_MRP",
            "message": msg,
            "original_value": str(eff_selling),
            "suggested_action": f"Lower Selling Price to <= {eff_mrp:g} or raise MRP.",
        })

    if eff_cost > 0 and eff_selling > 0 and eff_selling < eff_cost:
        warnings.append(
            f"Margin warning: Selling Price ({eff_selling:g}) is below Cost Price ({eff_cost:g}) on SKU '{variant.variant_sku}'."
        )

    eff_color = new_color.strip() if new_color is not None else (variant.color or "")
    eff_size = new_size.strip() if new_size is not None else (variant.size or "")
    color_changed = new_color is not None and new_color.strip().upper() != (variant.color or "").strip().upper()
    size_changed = new_size is not None and new_size.strip().upper() != (variant.size or "").strip().upper()

    if color_changed or size_changed:
        # Variant uniqueness guard within parent item/style
        target_c_upper = eff_color.strip().upper()
        target_s_upper = eff_size.strip().upper()
        if variant.item_id and (target_c_upper or target_s_upper):
            sibling = await db.scalar(
                select(ItemVariant).where(
                    ItemVariant.company_id == company_id,
                    ItemVariant.item_id == variant.item_id,
                    func.upper(func.coalesce(func.btrim(ItemVariant.color), "")) == target_c_upper,
                    func.upper(func.coalesce(func.btrim(ItemVariant.size), "")) == target_s_upper,
                    ItemVariant.id != variant.id,
                    ItemVariant.is_deleted.is_(False),
                )
            )
            if sibling:
                msg = (
                    f"Color/Size '{eff_color or '-'} / {eff_size or '-'}' collides with existing sibling "
                    f"variant '{sibling.variant_sku}' on this product."
                )
                errors.append(msg)
                structured_errors.append({
                    "row_number": row_num,
                    "field": "color" if color_changed else "size",
                    "code": "VARIANT_COLOR_SIZE_COLLISION",
                    "message": msg,
                    "original_value": f"{eff_color} / {eff_size}",
                    "suggested_action": "Choose a distinct Color/Size combination or edit the sibling variant separately.",
                })

            batch_key = (variant.item_id, target_c_upper, target_s_upper)
            if batch_key in batch_color_size_targets:
                prev_row_num, prev_var_id = batch_color_size_targets[batch_key]
                if prev_var_id != variant.id:
                    msg = (
                        f"Color/Size '{eff_color or '-'} / {eff_size or '-'}' collides with row {prev_row_num} "
                        f"targeting the same parent product in this batch."
                    )
                    errors.append(msg)
                    structured_errors.append({
                        "row_number": row_num,
                        "field": "color" if color_changed else "size",
                        "code": "VARIANT_COLOR_SIZE_COLLISION",
                        "message": msg,
                        "original_value": f"{eff_color} / {eff_size}",
                        "suggested_action": f"Resolve duplicate Color/Size target with Row {prev_row_num}.",
                    })
            else:
                batch_color_size_targets[batch_key] = (row_num, variant.id)

        if snap["stock_qty"] > 0:
            warnings.append(
                f"Stock warning: SKU '{variant.variant_sku}' currently holds {snap['stock_qty']:g} unit(s) in stock; "
                f"modifying Color/Size updates active inventory identity."
            )

    # Record before/after diff entries for every explicitly provided change
    changes: List[Dict[str, Any]] = []

    def _add_diff(field: str, label: str, old_val: Any, new_val: Any, is_numeric: bool = False):
        if new_val is None:
            return
        if is_numeric:
            old_cmp = round(float(old_val or 0.0), 2)
            new_cmp = round(float(new_val), 2)
            if old_cmp != new_cmp:
                changes.append({"field": field, "label": label, "old_value": old_cmp, "new_value": new_cmp})
        else:
            old_str = str(old_val or "").strip()
            new_str = str(new_val or "").strip()
            if old_str.upper() != new_str.upper() or (old_str != new_str and field == "item_name"):
                changes.append({"field": field, "label": label, "old_value": old_val, "new_value": new_str})

    _add_diff("mrp", "MRP", snap["mrp"], new_mrp_dec, is_numeric=True)
    _add_diff("selling_price", "Sale Price", snap["selling_price"], new_selling_dec, is_numeric=True)
    _add_diff("cost_price", "Cost Price", snap["cost_price"], new_cost_dec, is_numeric=True)
    _add_diff("color", "Color", snap["color"], new_color)
    _add_diff("size", "Size", snap["size"], new_size)
    _add_diff("hsn_code", "HSN Code", snap["hsn_code"], new_hsn)
    _add_diff("tax_rate", "GST %", snap["tax_rate"], new_tax_dec, is_numeric=True)
    _add_diff("item_name", "Item Name", snap["item_name"], new_name)
    _add_diff("brand", "Brand", snap["brand"], new_brand)
    _add_diff("category", "Category", snap["category"], new_category)
    _add_diff("department", "Department", snap["department"], new_dept)
    _add_diff("gender", "Gender", snap["gender"], new_gender)

    return {
        "snapshot": snap,
        "matched_barcode": matched_barcode,
        "matched_by": matched_by,
        "changes": changes,
        "errors": errors,
        "structured_errors": structured_errors,
        "warnings": warnings,
        "parsed": {
            "mrp": new_mrp_dec,
            "selling_price": new_selling_dec,
            "cost_price": new_cost_dec,
            "color": new_color,
            "size": new_size,
            "hsn_code": new_hsn,
            "tax_rate": new_tax_dec,
            "item_name": new_name,
            "brand": new_brand,
            "category": new_category,
            "department": new_dept,
            "gender": new_gender,
        },
        "eff_mrp": eff_mrp,
        "eff_selling": eff_selling,
    }


async def apply_sku_attribute_and_price_update(
    db: AsyncSession,
    *,
    company_id: str,
    branch_id: Optional[str],
    variant: ItemVariant,
    item: Optional[Item],
    row: Dict[str, Any],
    eval_res: Dict[str, Any],
    user_id: str,
) -> Dict[str, Any]:
    """
    Applies validated multi-attribute & price updates across all 4 authoritative stores:
      1) ItemVariant (plus variant_name, color, size, attributes_json)
      2) ItemPrice
      3) ItemSalesSetting
      4) Product (legacy table used by billing/search/reporting)
    Plus existing PriceBookEntry records and separate WORM ComplianceImmutableAuditLog.
    Never modifies barcode classifications (`ItemBarcode.classification_code`).
    """
    parsed = eval_res["parsed"]
    before_snap = eval_res["snapshot"]

    # 1. ItemVariant mutations
    if parsed["mrp"] is not None:
        variant.mrp = parsed["mrp"]
    if parsed["selling_price"] is not None:
        variant.selling_price = parsed["selling_price"]
    if parsed["cost_price"] is not None:
        variant.cost_price = parsed["cost_price"]
    if parsed["color"] is not None:
        variant.color = parsed["color"]
    if parsed["size"] is not None:
        variant.size = parsed["size"]
    if parsed["color"] is not None or parsed["size"] is not None:
        attrs = dict(variant.attributes_json or {})
        if variant.color:
            attrs["color"] = variant.color
        if variant.size:
            attrs["size"] = variant.size
        variant.attributes_json = attrs
        if item and item.item_code:
            variant.variant_name = " ".join(
                p for p in (item.item_code, variant.color or "", variant.size or "") if p
            ).strip()
    if parsed["hsn_code"] is not None:
        variant.hsn_code = parsed["hsn_code"]

    # Item-level metadata if explicitly provided
    if item:
        if parsed["item_name"] is not None:
            item.item_name = parsed["item_name"]
        if parsed["brand"] is not None:
            item.brand = parsed["brand"]
        if parsed["category"] is not None:
            item.category = parsed["category"]
        if parsed["department"] is not None:
            item.department = parsed["department"]
        if parsed["gender"] is not None:
            item.gender = parsed["gender"]

    # Optional v2.2 promoted fields when present on the sheet
    for col_attr, keys in (
        ("purchase_class", ("purchase_class", "purchaseClass", "PURCHASE_CLASS", "purchase_classification")),
        ("product_type", ("product_type", "productType", "PRODUCT_TYPE", "Product_Type")),
        ("design_attribute", ("design_attribute", "designAttribute", "DESIGN_ATTRIBUTE")),
        ("heel_type", ("heel_type", "heelType", "HEEL_TYPE")),
        ("upper_material", ("upper_material", "upperMaterial", "UPPER_MATERIAL")),
        ("outsole_material", ("outsole_material", "outsole", "outsoleMaterial", "OUTSOLE_MATERIAL")),
        ("collection_type", ("collection_type", "collectionType", "COLLECTION_TYPE")),
    ):
        if item:
            val = _pick_text(row, *keys)
            if val is not None:
                setattr(item, col_attr, val)

    # 2. ItemPrice sync
    eff_mrp_dec = Decimal(str(eval_res["eff_mrp"]))
    eff_selling_dec = Decimal(str(eval_res["eff_selling"]))
    if parsed["mrp"] is not None or parsed["selling_price"] is not None or parsed["cost_price"] is not None:
        ip = await db.scalar(
            select(ItemPrice).where(ItemPrice.item_variant_id == variant.id)
        )
        if not ip:
            ip = ItemPrice(
                item_variant_id=variant.id,
                company_id=company_id,
                branch_id=branch_id,
                mrp=eff_mrp_dec,
                selling_price=eff_selling_dec,
                cost_price=parsed["cost_price"] if parsed["cost_price"] is not None else (variant.cost_price or Decimal("0.00")),
            )
            db.add(ip)
        else:
            if parsed["mrp"] is not None:
                ip.mrp = parsed["mrp"]
            if parsed["selling_price"] is not None:
                ip.selling_price = parsed["selling_price"]
            if parsed["cost_price"] is not None:
                ip.cost_price = parsed["cost_price"]

        # 3. ItemSalesSetting sync
        iss = await db.scalar(
            select(ItemSalesSetting).where(ItemSalesSetting.item_variant_id == variant.id)
        )
        if not iss:
            iss = ItemSalesSetting(
                item_variant_id=variant.id,
                company_id=company_id,
                branch_id=branch_id,
                mrp=eff_mrp_dec,
                selling_price=eff_selling_dec,
            )
            db.add(iss)
        else:
            if parsed["mrp"] is not None:
                iss.mrp = parsed["mrp"]
            if parsed["selling_price"] is not None:
                iss.selling_price = parsed["selling_price"]

        # Keep existing PriceBookEntry rows consistent with updated prices
        pbe_rows = (
            await db.execute(
                select(PriceBookEntry).where(
                    PriceBookEntry.company_id == company_id,
                    PriceBookEntry.variant_id == variant.id,
                    PriceBookEntry.is_deleted.is_(False),
                )
            )
        ).scalars().all()
        for pbe in pbe_rows:
            if parsed["mrp"] is not None:
                pbe.mrp = parsed["mrp"]
            if parsed["selling_price"] is not None:
                pbe.selling_price = parsed["selling_price"]
            if parsed["cost_price"] is not None:
                pbe.cost_price = parsed["cost_price"]

    # 4. Product (legacy compatibility sync)
    linked_products = (
        await db.execute(
            select(Product).where(
                Product.company_id == company_id,
                or_(
                    Product.item_variant_id == variant.id,
                    Product.sku == variant.variant_sku,
                    Product.code == variant.variant_sku,
                ),
                Product.is_deleted.is_(False),
            )
        )
    ).scalars().all()
    for prod in linked_products:
        if parsed["mrp"] is not None:
            prod.mrp = parsed["mrp"]
        if parsed["selling_price"] is not None:
            prod.price = parsed["selling_price"]
        if parsed["cost_price"] is not None:
            prod.cost_price = parsed["cost_price"]
        if parsed["color"] is not None:
            prod.color = variant.color
        if parsed["size"] is not None:
            prod.size = variant.size
        if parsed["color"] is not None or parsed["size"] is not None:
            prod.attributes = dict(variant.attributes_json or {})
        if parsed["item_name"] is not None:
            prod.name = parsed["item_name"]
        if parsed["brand"] is not None:
            prod.brand = parsed["brand"]
        if parsed["category"] is not None:
            prod.category = parsed["category"]

    # 5. Statutory tax sync (HSN / GST %)
    if parsed["tax_rate"] is not None or parsed["hsn_code"] is not None:
        await sync_variant_tax_to_linked_records(
            db,
            company_id=company_id,
            variant=variant,
            gst_rate=parsed["tax_rate"] if parsed["tax_rate"] is not None else variant.tax_rate,
            hsn_code=parsed["hsn_code"] if parsed["hsn_code"] is not None else variant.hsn_code,
        )

    await db.flush()

    after_snap = await snapshot_variant_state(
        db, company_id=company_id, variant=variant, item=item
    )

    if eval_res["changes"]:
        payload_raw = json.dumps({"before": before_snap, "after": after_snap}, sort_keys=True)
        changed_labels = ", ".join(c["label"] for c in eval_res["changes"])
        db.add(
            ComplianceImmutableAuditLog(
                id=f"aud_{uuid.uuid4().hex[:12]}",
                company_id=company_id,
                event_type="ITEM_ATTRIBUTES_BULK_UPDATED",
                entity_name="item_variants",
                entity_id=variant.id,
                actor_user_id=user_id,
                before_state_json=json.dumps(before_snap, sort_keys=True),
                after_state_json=json.dumps(after_snap, sort_keys=True),
                action_summary=(
                    f"Bulk updated SKU '{variant.variant_sku}' (matched by {eval_res['matched_by'] or 'SKU'}): "
                    f"{changed_labels}"
                ),
                payload_hash=hashlib.sha256(payload_raw.encode()).hexdigest(),
                worm_locked=True,
            )
        )

    return {
        "variant_id": variant.id,
        "variant_sku": variant.variant_sku,
        "item_id": item.id if item else variant.item_id,
        "barcode": eval_res["matched_barcode"],
        "matched_by": eval_res["matched_by"],
        "changes": eval_res["changes"],
        "before_state": before_snap,
        "after_state": after_snap,
    }
