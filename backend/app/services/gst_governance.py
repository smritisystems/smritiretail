"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 1.0.0
Created      : 2026-12-09
Modified     : 2026-12-09
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Internal
"""

from __future__ import annotations

from decimal import Decimal
from typing import Any, Dict, Iterable, List, Optional, Tuple

from sqlalchemy import or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from ..models.inventory import Product
from ..models.item_master import Item, ItemTaxProfile, ItemVariant

DEFAULT_ITEM_GST_RATE = Decimal("5.00")
HIGHER_FOOTWEAR_GST_RATE = Decimal("18.00")
GST_FOOTWEAR_PRICE_THRESHOLD = Decimal("2500.00")


def _to_positive_decimal(value: Any) -> Decimal:
    """Coerce numeric input safely to Decimal, returning 0 on None/invalid."""
    if value is None or value == "":
        return Decimal("0.00")
    try:
        dec = Decimal(str(value).strip())
        return dec if dec > Decimal("0") else Decimal("0.00")
    except Exception:
        return Decimal("0.00")


def resolve_default_gst_rate(
    selling_price: Any = None,
    mrp: Any = None,
    *,
    use_price_slab: bool = True,
) -> Decimal:
    """
    Resolve default GST rate for an Item Master record when no explicit rate is supplied.
    Defaults to 5.00%, or 18.00% when use_price_slab is True and effective price exceeds Rs. 2,500.
    """
    if not use_price_slab:
        return DEFAULT_ITEM_GST_RATE

    sell_dec = _to_positive_decimal(selling_price)
    mrp_dec = _to_positive_decimal(mrp)
    effective_price = sell_dec if sell_dec > Decimal("0") else mrp_dec
    if effective_price > GST_FOOTWEAR_PRICE_THRESHOLD:
        return HIGHER_FOOTWEAR_GST_RATE
    return DEFAULT_ITEM_GST_RATE


def parse_non_blank_gst_rate(
    raw_value: Any,
    *,
    selling_price: Any = None,
    mrp: Any = None,
    default_when_blank: bool = True,
    use_price_slab: bool = True,
) -> Tuple[Decimal, bool]:
    """
    Parse a GST percentage input and ensure blank inputs never silently coerce to 0.00%.
    Returns (Decimal rate, was_defaulted).
    """
    if raw_value is None or (isinstance(raw_value, str) and raw_value.strip() == ""):
        if default_when_blank:
            return resolve_default_gst_rate(selling_price, mrp, use_price_slab=use_price_slab), True
        raise ValueError("GST Tax Rate is required and cannot be blank.")

    cleaned = str(raw_value).strip().rstrip("%").strip()
    if not cleaned:
        if default_when_blank:
            return resolve_default_gst_rate(selling_price, mrp, use_price_slab=use_price_slab), True
        raise ValueError("GST Tax Rate is required and cannot be blank.")

    try:
        dec = Decimal(cleaned)
    except Exception as exc:
        raise ValueError(f"GST Tax Rate must be a valid number, got '{raw_value}'.") from exc

    if dec < Decimal("0") or dec > Decimal("100"):
        raise ValueError(f"GST Tax Rate must be between 0% and 100%, got '{dec}%'.")
    return dec.quantize(Decimal("0.01")), False


async def sync_variant_tax_to_linked_records(
    session: AsyncSession,
    *,
    company_id: str,
    variant: Optional[ItemVariant] = None,
    product: Optional[Product] = None,
    gst_rate: Optional[Decimal] = None,
    hsn_code: Optional[str] = None,
    cess_rate: Optional[Decimal] = None,
    tax_inclusive: Optional[bool] = None,
    purchase_tax_rate: Optional[Decimal] = None,
    itc_eligibility: Optional[str] = None,
    tax_exempt: Optional[bool] = None,
) -> None:
    """
    Keep Product, ItemVariant, parent Item, and ItemTaxProfile GST/HSN/Cess/ITC
    consistent after an edit. Upserts ItemTaxProfile for linked variants when absent.
    """
    resolved_variant = variant
    resolved_product = product

    if resolved_product is not None and resolved_variant is None and getattr(resolved_product, "item_variant_id", None):
        resolved_variant = (
            await session.execute(
                select(ItemVariant).where(
                    ItemVariant.company_id == company_id,
                    ItemVariant.id == resolved_product.item_variant_id,
                    ItemVariant.is_deleted.is_(False),
                )
            )
        ).scalars().first()

    if resolved_variant is not None and resolved_product is None:
        resolved_product = (
            await session.execute(
                select(Product).where(
                    Product.company_id == company_id,
                    or_(
                        Product.item_variant_id == resolved_variant.id,
                        Product.sku == resolved_variant.variant_sku,
                        Product.code == resolved_variant.variant_sku,
                    ),
                    Product.is_deleted.is_(False),
                )
            )
        ).scalars().first()

    if gst_rate is not None:
        rate_dec = Decimal(str(gst_rate)).quantize(Decimal("0.01"))
        if resolved_variant is not None:
            resolved_variant.tax_rate = rate_dec
        if resolved_product is not None:
            resolved_product.gst_percentage = rate_dec

        item_id = (
            (resolved_variant.item_id if resolved_variant else None)
            or (resolved_product.item_id if resolved_product else None)
        )
        if item_id:
            item_obj = (
                await session.execute(
                    select(Item).where(
                        Item.company_id == company_id,
                        Item.id == item_id,
                        Item.is_deleted.is_(False),
                    )
                )
            ).scalars().first()
            if item_obj is not None:
                sibling_rates = (
                    await session.execute(
                        select(ItemVariant.tax_rate).where(
                            ItemVariant.company_id == company_id,
                            ItemVariant.item_id == item_obj.id,
                            ItemVariant.is_deleted.is_(False),
                        )
                    )
                ).scalars().all()
                distinct_rates = {
                    Decimal(str(r)).quantize(Decimal("0.01"))
                    for r in sibling_rates
                    if r is not None
                }
                if item_obj.tax_rate in (None, Decimal("0.00")) or len(distinct_rates) <= 1:
                    item_obj.tax_rate = rate_dec
                    if item_obj.validation_status == "REQUIRES_REVIEW" and item_obj.validation_message and "GST" in item_obj.validation_message and rate_dec != Decimal("12.00"):
                        item_obj.validation_status = "PASS"
                        item_obj.validation_message = None

    if hsn_code is not None and str(hsn_code).strip():
        clean_hsn = str(hsn_code).strip().replace(".", "")
        if resolved_variant is not None:
            resolved_variant.hsn_code = clean_hsn
        if resolved_product is not None:
            resolved_product.hsn_code = clean_hsn

    if resolved_product is not None:
        if cess_rate is not None:
            resolved_product.cess_rate = Decimal(str(cess_rate)).quantize(Decimal("0.01"))
        if tax_inclusive is not None:
            resolved_product.tax_inclusive = bool(tax_inclusive)
        if purchase_tax_rate is not None:
            resolved_product.purchase_tax_rate = Decimal(str(purchase_tax_rate)).quantize(Decimal("0.01"))
        if itc_eligibility is not None and str(itc_eligibility).strip():
            resolved_product.itc_eligibility = str(itc_eligibility).strip().upper()
        if tax_exempt is not None:
            resolved_product.tax_exempt = bool(tax_exempt)

    # Upsert / synchronize authoritative ItemTaxProfile when a variant link exists
    if resolved_variant is not None:
        tp = (
            await session.execute(
                select(ItemTaxProfile).where(
                    ItemTaxProfile.company_id == company_id,
                    ItemTaxProfile.item_variant_id == resolved_variant.id,
                )
            )
        ).scalars().first()
        eff_gst = (
            Decimal(str(gst_rate)).quantize(Decimal("0.01"))
            if gst_rate is not None
            else (Decimal(str(resolved_variant.tax_rate)).quantize(Decimal("0.01")) if resolved_variant.tax_rate is not None else Decimal("5.00"))
        )
        eff_hsn = (
            str(hsn_code).strip().replace(".", "")
            if (hsn_code is not None and str(hsn_code).strip())
            else resolved_variant.hsn_code
        )
        if tp is None:
            tp = ItemTaxProfile(
                item_variant_id=resolved_variant.id,
                company_id=company_id,
                branch_id=resolved_variant.branch_id,
                hsn_sac_code=eff_hsn,
                tax_category="GST_0" if eff_gst == Decimal("0") else f"GST_{float(eff_gst):g}",
                gst_rate=eff_gst,
                cess_rate=Decimal(str(cess_rate)).quantize(Decimal("0.01")) if cess_rate is not None else Decimal("0.00"),
                tax_inclusive=True if tax_inclusive is None else bool(tax_inclusive),
                sales_tax_rate=eff_gst,
                purchase_tax_rate=Decimal(str(purchase_tax_rate)).quantize(Decimal("0.01")) if purchase_tax_rate is not None else eff_gst,
                itc_eligibility=(str(itc_eligibility).strip().upper() if itc_eligibility else "ELIGIBLE"),
                tax_exempt=bool(tax_exempt) if tax_exempt is not None else False,
            )
            session.add(tp)
        else:
            if gst_rate is not None:
                tp.gst_rate = eff_gst
                tp.sales_tax_rate = eff_gst
                tp.tax_category = "GST_0" if eff_gst == Decimal("0") else f"GST_{float(eff_gst):g}"
            if hsn_code is not None and str(hsn_code).strip():
                tp.hsn_sac_code = eff_hsn
            if cess_rate is not None:
                tp.cess_rate = Decimal(str(cess_rate)).quantize(Decimal("0.01"))
            if tax_inclusive is not None:
                tp.tax_inclusive = bool(tax_inclusive)
            if purchase_tax_rate is not None:
                tp.purchase_tax_rate = Decimal(str(purchase_tax_rate)).quantize(Decimal("0.01"))
            if itc_eligibility is not None and str(itc_eligibility).strip():
                tp.itc_eligibility = str(itc_eligibility).strip().upper()
            if tax_exempt is not None:
                tp.tax_exempt = bool(tax_exempt)


async def bulk_update_gst_across_catalog(
    session: AsyncSession,
    *,
    company_id: str,
    mode: str = "AUTO_FIX_MISSING_ZERO",
    target_gst_rate: Optional[Decimal] = None,
    use_price_slab: bool = True,
    product_ids: Optional[Iterable[str]] = None,
    include_retired_12: bool = False,
) -> Dict[str, Any]:
    """
    Bulk update GST rates atomically across items, item_variants, products, and item_tax_profiles.
    Supports:
      - SET_EXPLICIT: sets target_gst_rate on the selected product_ids (and linked variants/items).
      - AUTO_FIX_MISSING_ZERO: remediates active items/variants/products with NULL/0.00% GST
        (and optionally retired 12% items when include_retired_12=True) to 5% (or 18% if > Rs.2,500).
    Preserves QUAR-* quarantine rows untouched.
    """
    norm_mode = (mode or "AUTO_FIX_MISSING_ZERO").strip().upper()
    id_filter: List[str] = [str(pid).strip() for pid in (product_ids or []) if str(pid).strip()]

    items_updated = 0
    variants_updated = 0
    products_updated = 0
    tax_profiles_updated = 0
    skipped_quarantine = 0
    breakdown: Dict[str, int] = {}

    if norm_mode == "SET_EXPLICIT":
        if target_gst_rate is None:
            raise ValueError("target_gst_rate is required when mode is SET_EXPLICIT.")
        rate_dec, _ = parse_non_blank_gst_rate(target_gst_rate, default_when_blank=False)
        if not id_filter:
            raise ValueError("Select at least one SKU/product to update.")

        prods = (
            await session.execute(
                select(Product).where(
                    Product.company_id == company_id,
                    Product.id.in_(id_filter),
                    Product.is_deleted.is_(False),
                )
            )
        ).scalars().all()

        touched_item_ids: set[str] = set()
        touched_variant_ids: set[str] = set()
        for prod in prods:
            code_up = (prod.code or prod.sku or "").strip().upper()
            if code_up.startswith("QUAR"):
                skipped_quarantine += 1
                continue
            prod.gst_percentage = rate_dec
            products_updated += 1
            if prod.item_variant_id:
                touched_variant_ids.add(prod.item_variant_id)
            if prod.item_id:
                touched_item_ids.add(prod.item_id)

        if touched_variant_ids:
            res_var = await session.execute(
                update(ItemVariant)
                .where(
                    ItemVariant.company_id == company_id,
                    ItemVariant.id.in_(list(touched_variant_ids)),
                    ItemVariant.is_deleted.is_(False),
                )
                .values(tax_rate=rate_dec)
            )
            variants_updated = res_var.rowcount or 0

            res_tp = await session.execute(
                update(ItemTaxProfile)
                .where(
                    ItemTaxProfile.company_id == company_id,
                    ItemTaxProfile.item_variant_id.in_(list(touched_variant_ids)),
                )
                .values(gst_rate=rate_dec, sales_tax_rate=rate_dec, purchase_tax_rate=rate_dec)
            )
            tax_profiles_updated = res_tp.rowcount or 0

        for item_id in touched_item_ids:
            item_obj = (
                await session.execute(
                    select(Item).where(
                        Item.company_id == company_id,
                        Item.id == item_id,
                        Item.is_deleted.is_(False),
                    )
                )
            ).scalars().first()
            if not item_obj:
                continue
            if (item_obj.item_code or "").strip().upper().startswith("QUAR-"):
                continue
            sibling_rates = (
                await session.execute(
                    select(ItemVariant.tax_rate).where(
                        ItemVariant.company_id == company_id,
                        ItemVariant.item_id == item_obj.id,
                        ItemVariant.is_deleted.is_(False),
                    )
                )
            ).scalars().all()
            distinct_rates = {Decimal(str(r)).quantize(Decimal("0.01")) for r in sibling_rates if r is not None}
            if item_obj.tax_rate in (None, Decimal("0.00")) or len(distinct_rates) <= 1:
                item_obj.tax_rate = rate_dec
                if item_obj.validation_status == "REQUIRES_REVIEW" and item_obj.validation_message and "GST" in item_obj.validation_message and rate_dec != Decimal("12.00"):
                    item_obj.validation_status = "PASS"
                    item_obj.validation_message = None
                items_updated += 1

        key = f"{float(rate_dec):g}%"
        breakdown[key] = products_updated
        return {
            "mode": norm_mode,
            "items_updated": items_updated,
            "variants_updated": variants_updated,
            "products_updated": products_updated,
            "tax_profiles_updated": tax_profiles_updated,
            "skipped_quarantine": skipped_quarantine,
            "rate_breakdown": breakdown,
        }

    # AUTO_FIX_MISSING_ZERO (also optionally fixes retired 12%)
    target_rates = [Decimal("0.00")]
    if include_retired_12:
        target_rates.append(Decimal("12.00"))

    # 1. Parent Items
    item_stmt = select(Item).where(
        Item.company_id == company_id,
        Item.is_deleted.is_(False),
        or_(Item.tax_rate.is_(None), Item.tax_rate.in_(target_rates)),
    )
    items = (await session.execute(item_stmt)).scalars().all()
    for it in items:
        if (it.item_code or "").strip().upper().startswith("QUAR-"):
            skipped_quarantine += 1
            continue
        new_rate = resolve_default_gst_rate(it.selling_price, it.mrp, use_price_slab=use_price_slab)
        it.tax_rate = new_rate
        if it.validation_status == "REQUIRES_REVIEW" and it.validation_message and "GST" in it.validation_message:
            it.validation_status = "PASS"
            it.validation_message = None
        items_updated += 1
        key = f"{float(new_rate):g}%"
        breakdown[key] = breakdown.get(key, 0) + 1

    # 2. Item Variants (join parent Item to skip QUAR-* and inherit/compute slab cleanly)
    var_stmt = (
        select(ItemVariant, Item)
        .join(Item, Item.id == ItemVariant.item_id)
        .where(
            ItemVariant.company_id == company_id,
            ItemVariant.is_deleted.is_(False),
            Item.is_deleted.is_(False),
            or_(ItemVariant.tax_rate.is_(None), ItemVariant.tax_rate.in_(target_rates)),
        )
    )
    for var, parent_it in (await session.execute(var_stmt)).all():
        if (parent_it.item_code or "").strip().upper().startswith("QUAR-") or (var.variant_sku or "").strip().upper().startswith("QUAR"):
            skipped_quarantine += 1
            continue
        eff_sell = var.selling_price if (var.selling_price and var.selling_price > Decimal("0")) else parent_it.selling_price
        eff_mrp = var.mrp if (var.mrp and var.mrp > Decimal("0")) else parent_it.mrp
        if parent_it.tax_rate and parent_it.tax_rate not in (Decimal("0.00"), Decimal("12.00")) and not use_price_slab:
            new_rate = Decimal(str(parent_it.tax_rate)).quantize(Decimal("0.01"))
        elif parent_it.tax_rate and parent_it.tax_rate not in (Decimal("0.00"), Decimal("12.00")) and (
            _to_positive_decimal(eff_sell) == Decimal("0") and _to_positive_decimal(eff_mrp) == Decimal("0")
        ):
            new_rate = Decimal(str(parent_it.tax_rate)).quantize(Decimal("0.01"))
        else:
            new_rate = resolve_default_gst_rate(eff_sell, eff_mrp, use_price_slab=use_price_slab)
        var.tax_rate = new_rate
        variants_updated += 1

        tp_res = await session.execute(
            update(ItemTaxProfile)
            .where(
                ItemTaxProfile.company_id == company_id,
                ItemTaxProfile.item_variant_id == var.id,
                or_(ItemTaxProfile.gst_rate.is_(None), ItemTaxProfile.gst_rate.in_(target_rates)),
            )
            .values(gst_rate=new_rate, sales_tax_rate=new_rate, purchase_tax_rate=new_rate)
        )
        tax_profiles_updated += tp_res.rowcount or 0

    # 3. Products projection cache
    prod_stmt = select(Product).where(
        Product.company_id == company_id,
        Product.is_deleted.is_(False),
        or_(Product.gst_percentage.is_(None), Product.gst_percentage.in_(target_rates)),
    )
    if id_filter:
        prod_stmt = prod_stmt.where(Product.id.in_(id_filter))
    for prod in (await session.execute(prod_stmt)).scalars().all():
        code_up = (prod.code or prod.sku or "").strip().upper()
        if code_up.startswith("QUAR"):
            skipped_quarantine += 1
            continue
        new_rate = resolve_default_gst_rate(prod.price, prod.mrp, use_price_slab=use_price_slab)
        prod.gst_percentage = new_rate
        products_updated += 1

    return {
        "mode": norm_mode,
        "items_updated": items_updated,
        "variants_updated": variants_updated,
        "products_updated": products_updated,
        "tax_profiles_updated": tax_profiles_updated,
        "skipped_quarantine": skipped_quarantine,
        "rate_breakdown": breakdown,
    }
