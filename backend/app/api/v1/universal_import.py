"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 6.70.49
Created      : 2026-08-25
Modified     : 2026-10-09 (v6.70.49 — Smart Import Studio, style vs SKU header disambiguation, robust field alias extraction)
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Internal
"""

import hashlib
import json
import re
import uuid
from decimal import Decimal
from io import BytesIO
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile, status
from fastapi.responses import StreamingResponse
import openpyxl
from pydantic import BaseModel, Field
from sqlalchemy import select, func, or_, and_
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from ...api.deps import get_company_db, get_current_user, get_db, get_tenant_context, require_role, TenantContext
from ...models.auth import UserRole
from ...models.audit import ComplianceImmutableAuditLog
from ...models.item_master import Item, ItemVariant, ItemBarcode, ItemWarehouseLocation
from ...models.pricing import PriceBook, PriceBookEntry
from ...models.purchase import Supplier
from ...models.inventory import Product, Warehouse
from ...models.tenant import Branch
from ...schemas.purchase import PurchaseReceiptCreate, PurchaseReceiptItemCreate
from ...schemas.stock_acct import StockMovementRecordRequest
from ...schemas.sales import SalesReturnCreate, SalesReturnItemCreate
from ...schemas.pricing import PriceBookEntryCreateRequest
from ...services.pricing_engine import PricingEngine
from ...services.item_master_svc import UniversalItemMasterService
from ...services.purchase import PurchaseService
from ...services.stock_acct_svc import StockAccountingBoundaryService
from ...services.sales import SalesService
from ...services.catalog_validation import (
    CatalogConsistencyValidator,
    IM001ControlledFieldValidator,
)
from ...services.barcode_classification_svc import BarcodeClassificationService, is_synthetic_barcode
from ...services.sku_bulk_update_svc import (
    apply_sku_attribute_and_price_update,
    evaluate_sku_attribute_update,
    resolve_existing_variant_barcode_first,
)

router = APIRouter()


class ImportPreviewRequest(BaseModel):
    target: str = Field(default="ITEM_MASTER")
    rows: List[Dict[str, Any]] = Field(default_factory=list, max_length=5000)
    existing_match_mode: Optional[str] = "SKIP"


class ImportCommitRequest(ImportPreviewRequest):
    idempotency_key: str = Field(..., min_length=8, max_length=150)
    price_book_id: Optional[str] = None
    supplier_id: Optional[str] = None
    warehouse_id: Optional[str] = None
    receipt_no: Optional[str] = None
    reason: Optional[str] = None
    original_invoice_id: Optional[str] = None
    return_no: Optional[str] = None
    price_mode: Optional[str] = "DO_NOT_CREATE"  # DO_NOT_CREATE, CREATE_AS_DRAFT, CREATE_LIVE_RETAIL
    existing_match_mode: Optional[str] = "SKIP"  # SKIP, UPDATE_METADATA_AND_PRICE, FAIL_ON_EXISTING
    import_strategy: Optional[str] = "ALL_ELIGIBLE"  # ALL_ELIGIBLE, VALID_ONLY, STRICT


def _text(row: Dict[str, Any], *keys: str) -> str:
    for key in keys:
        value = row.get(key)
        if value is not None and str(value).strip():
            return str(value).strip()
    return ""


def _safe_float(val: Any, default: float = 0.0) -> float:
    """Robustly parse float values, handling currency symbols, commas, percent signs, None, and non-numeric strings."""
    if val is None:
        return default
    if isinstance(val, (int, float, Decimal)):
        return float(val)
    s = str(val).strip().replace(",", "").replace("$", "").replace("₹", "").replace("Rs.", "").replace("Rs", "").replace("%", "").strip()
    if not s or s.lower() in ("null", "none", "nan", "n/a", "-", ""):
        return default
    try:
        return float(s)
    except (ValueError, TypeError):
        return default


def _candidate_payload(item: Item, variant: Optional[ItemVariant] = None) -> Dict[str, Any]:
    return {
        "item_id": item.id,
        "item_code": item.item_code,
        "item_name": item.item_name,
        "variant_id": variant.id if variant else None,
        "variant_sku": variant.variant_sku if variant else None,
        "variant_name": variant.variant_name if variant else None,
        "brand": item.brand,
        "attributes": (variant.attributes_json if variant else item.attributes_json) or {},
        "mrp": _safe_float(variant.mrp if variant else item.mrp),
        "selling_price": _safe_float(variant.selling_price if variant else item.selling_price),
    }


async def _resolve_row(db: AsyncSession, row: Dict[str, Any]) -> Dict[str, Any]:
    barcode = _text(row, "barcode", "Barcode", "ean", "upc")
    sku = _text(row, "sku", "SKU", "variant_sku")
    item_code = _text(row, "item_code", "itemCode", "Item Code")
    style = _text(row, "styleArticle", "style", "article", "Style / Article")
    size = _text(row, "size", "Size")
    color = _text(row, "color", "colour", "Color", "Colour")
    brand = _text(row, "brand", "Brand")

    if barcode:
        match = await UniversalItemMasterService.lookup_by_barcode(db, barcode)
        if match:
            return {"status": "MATCHED", "match_type": "BARCODE", "match": match}

    if sku or item_code:
        code = sku or item_code
        item = await UniversalItemMasterService.get_item_by_code(db, code)
        if item:
            return {"status": "MATCHED", "match_type": "SKU" if sku else "ITEM_CODE", "match": _candidate_payload(item)}

        variant_stmt = (
            select(ItemVariant)
            .join(ItemVariant.item)
            .where(ItemVariant.variant_sku == code.upper(), ItemVariant.is_deleted == False)
            .options(selectinload(ItemVariant.item))
        )
        variant = (await db.execute(variant_stmt)).scalars().first()
        if variant and variant.item:
            return {"status": "MATCHED", "match_type": "VARIANT_SKU", "match": _candidate_payload(variant.item, variant)}

    if style and size and color:
        candidates_stmt = (
            select(ItemVariant)
            .join(ItemVariant.item)
            .where(
                ItemVariant.is_deleted == False,
                or_(
                    func.upper(ItemVariant.size) == size.upper(),
                    ItemVariant.attributes_json["size"].as_string() == size,
                ),
                or_(
                    func.upper(ItemVariant.color) == color.upper(),
                    ItemVariant.attributes_json["color"].as_string() == color,
                ),
                or_(
                    func.upper(Item.item_code) == style.upper(),
                    func.upper(Item.style_code) == style.upper(),
                    Item.attributes_json["style"].as_string() == style,
                ),
            )
            .options(selectinload(ItemVariant.item))
        )
        candidates = (await db.execute(candidates_stmt)).scalars().all()
        if brand:
            candidates = [candidate for candidate in candidates if (candidate.item.brand or "").lower() == brand.lower()]
        if len(candidates) == 1:
            return {"status": "MATCHED", "match_type": "STYLE_SIZE_COLOR", "match": _candidate_payload(candidates[0].item, candidates[0])}
        if len(candidates) > 1:
            return {
                "status": "AMBIGUOUS",
                "match_type": "STYLE_SIZE_COLOR",
                "candidates": [_candidate_payload(candidate.item, candidate) for candidate in candidates[:20]],
            }

    return {"status": "NOT_FOUND"}


@router.post(
    "/preview",
    summary="Preview universal import rows",
    dependencies=[
        Depends(
            require_role(
                UserRole.SYSADMIN,
                UserRole.MANAGER,
                UserRole.INVENTORY_MANAGER,
                UserRole.PURCHASE_EXECUTIVE,
            )
        )
    ],
)
async def preview_universal_import(
    request: ImportPreviewRequest,
    db: AsyncSession = Depends(get_company_db),
    _current_user: Any = Depends(get_current_user),
    current_user: Optional[Any] = None,
    tenant: Optional[Any] = None,
) -> Dict[str, Any]:
    """Resolve rows without creating products, changing stock, or changing prices."""
    effective_user = current_user or _current_user
    target = (request.target or "ITEM_MASTER").upper().replace("-", "_").strip()
    if target == "ITEM_MASTER":
        company_id = getattr(effective_user, "company_id", None) or (effective_user.get("company_id") if isinstance(effective_user, dict) else "COMP-001")

        # Handle empty row set gracefully
        if not request.rows:
            return {
                "target": "ITEM_MASTER",
                "code": "SMRITI-IMPORT-READY",
                "message": "No data rows to preview.",
                "summary": {
                    "total_rows": 0,
                    "valid_rows": 0,
                    "new_rows": 0,
                    "existing_match_rows": 0,
                    "existing_update_rows": 0,
                    "existing_conflict_rows": 0,
                    "duplicate_in_file_rows": 0,
                    "invalid_rows": 0,
                    "blocking_errors": 0,
                    "pricing_conflicts": 0,
                    "distinct_styles": 0,
                    "warning_rows": 0,
                    "warnings": [],
                    "status": "READY_FOR_IMPORT",
                },
                "reconciliation_report": [],
                "approved_values_map": {},
                "errors": [],
                "counts": {
                    "total": 0,
                    "valid": 0,
                    "invalid": 0,
                    "blocking_errors": 0,
                    "warning_rows": 0,
                    "new": 0,
                    "existing_match": 0,
                    "existing_update": 0,
                    "existing_conflict": 0,
                    "duplicate_in_file": 0,
                    "pricing_conflicts": 0,
                    "distinct_styles": 0,
                    "duplicate_barcodes": 0,
                    "duplicate_skus": 0,
                },
                "rows": [],
                "row_results": [],
            }

        reconciliation_report: List[Dict[str, Any]] = []
        all_structured_errors: List[Dict[str, Any]] = []
        batch_barcodes: Dict[str, int] = {}  # barcode -> first row number
        batch_skus: Dict[str, int] = {}      # sku -> first row number
        batch_variant_gs1: Dict[str, Tuple[int, str]] = {}  # variant_key -> (first_row, gs1_upper)
        batch_color_size_targets: Dict[Tuple[str, str, str], Tuple[int, str]] = {}
        preview_match_mode = (getattr(request, "existing_match_mode", None) or "SKIP").upper().strip()
        seen_styles = set()
        processed_styles = set()
        summary = {
            "total_rows": len(request.rows),
            "valid_rows": 0,
            "new_rows": 0,
            "existing_match_rows": 0,
            "existing_update_rows": 0,
            "existing_conflict_rows": 0,
            "duplicate_in_file_rows": 0,
            "invalid_rows": 0,
            "blocking_errors": 0,
            "pricing_conflicts": 0,
            "distinct_styles": 0,
            "warning_rows": 0,
            "warnings": [],
            "status": "READY_FOR_IMPORT",
        }
        consistency_report = CatalogConsistencyValidator.validate_batch_style_consistency(request.rows)
        row_consistency_warnings = consistency_report["row_warnings"]
        all_consistency_warnings = consistency_report["all_warnings"]

        # IM-001 N+1 FIX: batch-load ALL dimension master_values ONCE (O(14) queries),
        # then validate every row in-memory (zero additional DB queries per row).
        im001_batch = await IM001ControlledFieldValidator.validate_batch_controlled_fields(
            rows=request.rows, company_id=company_id
        )

        for index, row in enumerate(request.rows, start=1):
            row_num = row.get("rowNumber", index)
            errors: List[str] = []
            row_structured_errors: List[Dict[str, Any]] = []
            classified_entries: List[Dict[str, Any]] = []
            try:
                classified_entries = await BarcodeClassificationService.extract_import_entries(
                    db, row, company_id=company_id
                )
            except ValueError as bc_cls_err:
                err_msg = str(bc_cls_err)
                errors.append(err_msg)
                row_structured_errors.append({
                    "row_number": row_num,
                    "field": "barcode_classification",
                    "code": "INVALID_BARCODE_CLASSIFICATION",
                    "message": err_msg,
                    "original_value": "",
                    "suggested_action": "Use an active barcode classification from System Lookups (GS1, UNREGISTERED, EAN) and at most one GS1 barcode per SKU.",
                })
            preferred_entry = (
                next((e for e in classified_entries if e["classification_code"] == "GS1"), None)
                or next((e for e in classified_entries if e["classification_code"] == "EAN"), None)
                or (classified_entries[0] if classified_entries else None)
            )
            barcode = preferred_entry["barcode"] if preferred_entry else _text(row, "barcode", "Barcode", "BARCODE_NO", "ean", "upc")
            sku = _text(row, "sku", "SKU", "variant_sku", "SKU_CODE", "SKU_PREVIEW", "code", "stockNo", "Stock No")
            style = _text(
                row, "style_code", "styleCode", "styleArticle", "style", "article",
                "ARTICLE_STYLE_CODE", "item_code", "Article CODE", "Article Code",
                "ARTICLE CODE", "ARTICLE_CODE", "article_code", "Article No", "article_no",
                "product_style_code", "product_style", "PRODUCT STYLE CODE", "PRODUCT_STYLE_CODE"
            )
            # Fallback if style is not explicitly mapped:
            if not style and row.get("code") and row.get("sku") and str(row.get("code")).strip() != str(row.get("sku")).strip():
                style = str(row.get("code")).strip()
            elif not style and row.get("code") and not _text(row, "sku", "SKU", "variant_sku"):
                style = str(row.get("code")).strip()

            color = _text(row, "color", "colour", "Color", "Colour", "COLOR", "shade")
            size = _text(row, "size", "Size", "SIZE")
            vendor_code = _text(row, "vendor_code", "vendorCode", "VENDOR_CODE", "supplier_code", "supplierCode", "vendor", "supplier")
            mrp_val = _safe_float(row.get("mrp", row.get("MRP", row.get("planned_mrp", row.get("PLANNED_MRP", 0)))))
            selling_val = _safe_float(row.get("sellingPrice", row.get("selling_price", row.get("price", row.get("SELLING_PRICE", 0)))))
            cost_val = _safe_float(row.get("costPrice", row.get("cost_price", row.get("cost", row.get("COST_PRICE", row.get("buying_price", row.get("buyingPrice", 0)))))))
            warehouse_code = _text(row, "warehouse_code", "WAREHOUSE_CODE", "warehouse_id")

            duplicate_in_file = False
            pricing_conflict = False
            conflict_details: Optional[Dict[str, Any]] = None

            # Supplier / Vendor Code Linkage Validation
            supplier_match = None
            if vendor_code:
                clean_vcode = vendor_code.strip().upper()
                clean_vcode_raw = re.sub(r"^V-0*", "", clean_vcode)
                sup_stmt = select(Supplier).where(
                    (Supplier.company_id == company_id) | (Supplier.company_id.is_(None)),
                    (func.upper(Supplier.code) == clean_vcode)
                    | (Supplier.id == vendor_code.strip())
                    | (func.upper(Supplier.code) == f"V-00{clean_vcode_raw}")
                    | (func.upper(Supplier.code) == f"V-0{clean_vcode_raw}")
                    | (func.upper(Supplier.code) == f"V-{clean_vcode_raw}"),
                    Supplier.is_deleted == False
                )
                try:
                    supplier_match = (await db.execute(sup_stmt)).scalars().first()
                except Exception:
                    supplier_match = None

                if not supplier_match:
                    err_msg = f"Vendor code '{vendor_code}' does not match any registered Supplier in company {company_id}."
                    errors.append(err_msg)
                    row_structured_errors.append({
                        "row_number": row_num,
                        "field": "vendor_code",
                        "code": "INVALID_VENDOR_CODE",
                        "message": err_msg,
                        "original_value": vendor_code,
                        "suggested_action": "Register supplier under Master Data -> Suppliers first, or clear vendor code."
                    })

            preview_barcodes_to_check = [e["barcode"] for e in classified_entries] if classified_entries else ([barcode] if barcode else [])
            for cand_bc in preview_barcodes_to_check:
                clean_bc = cand_bc.strip().upper()
                if is_synthetic_barcode(clean_bc):
                    err_msg = f"Synthetic or placeholder barcode '{cand_bc}' is strictly prohibited."
                    errors.append(err_msg)
                    row_structured_errors.append({
                        "row_number": row_num,
                        "field": "barcode",
                        "code": "SYNTHETIC_BARCODE_PROHIBITED",
                        "message": err_msg,
                        "original_value": cand_bc,
                        "suggested_action": "Provide a valid GS1, EAN, or internal barcode.",
                    })
                elif clean_bc in batch_barcodes:
                    duplicate_in_file = True
                    first_row = batch_barcodes[clean_bc]
                    err_msg = f"Duplicate barcode within file: '{cand_bc}' (also in row {first_row})"
                    errors.append(err_msg)
                    row_structured_errors.append({
                        "row_number": row_num,
                        "field": "barcode",
                        "code": "DUPLICATE_BARCODE_IN_FILE",
                        "message": err_msg,
                        "original_value": cand_bc,
                        "suggested_action": f"Remove duplicate row or assign unique barcode. First occurrence: Row {first_row}.",
                    })

            # Check conflicting GS1 barcodes targeting the same variant/SKU across rows in the same file
            variant_key_for_gs1 = (
                sku.strip().upper()
                if sku
                else (
                    f"{style.strip().upper()}::{(color or '').strip().upper()}::{(size or '').strip().upper()}"
                    if style
                    else ""
                )
            )
            gs1_entries_in_row = [e for e in classified_entries if e.get("classification_code") == "GS1"]
            if variant_key_for_gs1 and gs1_entries_in_row:
                cand_gs1_raw = str(gs1_entries_in_row[0]["barcode"]).strip()
                cand_gs1_upper = cand_gs1_raw.upper()
                if variant_key_for_gs1 in batch_variant_gs1:
                    prev_row, prev_gs1 = batch_variant_gs1[variant_key_for_gs1]
                    if prev_gs1 != cand_gs1_upper:
                        duplicate_in_file = True
                        err_msg = (
                            f"Conflicting GS1 barcodes for SKU/variant '{variant_key_for_gs1}': "
                            f"'{cand_gs1_raw}' conflicts with row {prev_row} ('{prev_gs1}')."
                        )
                        errors.append(err_msg)
                        row_structured_errors.append({
                            "row_number": row_num,
                            "field": "gs1_barcode",
                            "code": "CONFLICTING_GS1_PER_VARIANT",
                            "message": err_msg,
                            "original_value": cand_gs1_raw,
                            "suggested_action": f"Only one active GS1 barcode can be assigned per SKU/variant. Resolve conflict with Row {prev_row}.",
                        })

            # In UPDATE_METADATA_AND_PRICE mode, allow barcode/SKU-only sheets without style column
            pre_resolved_var = None
            pre_resolved_item = None
            pre_resolved_bc = None
            pre_resolved_by = None
            if preview_match_mode == "UPDATE_METADATA_AND_PRICE":
                (
                    pre_resolved_var,
                    pre_resolved_item,
                    pre_resolved_bc,
                    pre_resolved_by,
                ) = await resolve_existing_variant_barcode_first(
                    db,
                    company_id=company_id,
                    barcodes=preview_barcodes_to_check,
                    sku=sku,
                )
                if not style and pre_resolved_item and pre_resolved_item.item_code:
                    style = pre_resolved_item.item_code

            # IM-004: ARTICLE_STYLE_CODE is mandatory — never derive from SKU code.
            if not style:
                err_msg = "ARTICLE_STYLE_CODE required — style/article column is missing or empty. Cannot derive style from SKU code."
                errors.append(err_msg)
                row_structured_errors.append({
                    "row_number": row_num,
                    "field": "style_code",
                    "code": "MISSING_STYLE_CODE",
                    "message": err_msg,
                    "original_value": "",
                    "suggested_action": "Enter the article style code for this footwear model."
                })

            # SKU rules during import:
            if not sku:
                if pre_resolved_var and pre_resolved_var.variant_sku:
                    sku = pre_resolved_var.variant_sku
                elif barcode:
                    sku = barcode
                else:
                    err_msg = "Neither SKU nor Barcode supplied. Provide SKU/Barcode before import."
                    errors.append(err_msg)
                    row_structured_errors.append({
                        "row_number": row_num,
                        "field": "sku",
                        "code": "MISSING_SKU_AND_BARCODE",
                        "message": err_msg,
                        "original_value": "",
                        "suggested_action": "Provide either a SKU code or Barcode."
                    })
            elif sku:
                clean_sku = sku.strip().upper()
                if clean_sku in batch_skus:
                    duplicate_in_file = True
                    first_sku_row = batch_skus[clean_sku]
                    err_msg = f"Duplicate SKU within file: '{sku}' (also in row {first_sku_row})"
                    errors.append(err_msg)
                    row_structured_errors.append({
                        "row_number": row_num,
                        "field": "sku",
                        "code": "DUPLICATE_SKU_IN_FILE",
                        "message": err_msg,
                        "original_value": sku,
                        "suggested_action": f"Ensure SKU codes are unique across variants. First occurrence: Row {first_sku_row}."
                    })

            if not (preview_match_mode == "UPDATE_METADATA_AND_PRICE" and pre_resolved_var) and selling_val > mrp_val and mrp_val > 0:
                pricing_conflict = True
                err_msg = f"SELLING_PRICE ({selling_val}) > MRP ({mrp_val})"
                errors.append(err_msg)
                row_structured_errors.append({
                    "row_number": row_num,
                    "field": "selling_price",
                    "code": "SELLING_PRICE_EXCEEDS_MRP",
                    "message": err_msg,
                    "original_value": str(selling_val),
                    "suggested_action": f"Set selling price to be less than or equal to MRP ({mrp_val})."
                })

            # IM-001: Controlled Master Field Lookup Validation (batch mode)
            # For existing matched SKUs in UPDATE_METADATA_AND_PRICE mode, omitted/blank columns keep
            # their existing DB values so partial update sheets (e.g. Barcode + MRP + Color only)
            # only validate fields that were actually supplied.
            is_partial_existing_update = (
                preview_match_mode == "UPDATE_METADATA_AND_PRICE" and pre_resolved_var is not None
            )
            im001_res = im001_batch[index - 1] if im001_batch else {}
            raw_field_failures = im001_res.get("field_failures", [])
            row_field_failures = (
                [ff for ff in raw_field_failures if ff.get("error") != "REQUIRED_FIELD_BLANK"]
                if is_partial_existing_update
                else raw_field_failures
            )
            if is_partial_existing_update:
                for ff in row_field_failures:
                    if ff.get("is_mandatory", True):
                        errors.append(
                            f"Value '{ff.get('value')}' is not registered in System Master Lookup for {ff.get('field', '').replace('_', ' ').title()}."
                        )
            else:
                for err in im001_res.get("errors", []):
                    errors.append(err)
            for ff in row_field_failures:
                near_match = ff.get("near_match")
                action_suggestion = f"Select approved value (closest match: '{near_match}')." if near_match else "Select approved value from System Master Lookup."
                row_structured_errors.append({
                    "row_number": row_num,
                    "field": ff.get("field", "attribute"),
                    "code": "INVALID_MASTER_LOOKUP",
                    "message": f"Value '{ff.get('value')}' is not registered in System Master Lookup for {ff.get('field', '').replace('_', ' ').title()}.",
                    "original_value": ff.get("value", ""),
                    "suggested_action": action_suggestion
                })
            for warn in im001_res.get("warnings", []):
                row_consistency_warnings.setdefault(index - 1, []).append(warn)
                if warn not in all_consistency_warnings:
                    all_consistency_warnings.append(warn)

            # Part 6: HSN / GST Soft Validation (Human Review Flag)
            upper_mat = _text(row, "upper_material", "upperMaterial", "UPPER_MATERIAL", "Upper_Material", "upper") or ""
            row_hsn = _text(row, "hsn", "hsn_code", "HSN_CODE", "HSN") or ""
            from ...services.gst_governance import parse_non_blank_gst_rate
            raw_preview_tax = (
                row.get("gstPercentage")
                or row.get("gst_percentage")
                or row.get("tax_rate")
                or row.get("taxRate")
                or row.get("gst")
                or row.get("GST %")
                or row.get("GST_RATE_PERCENT")
                or row.get("product_tax")
                or row.get("PRODUCT_TAX")
            )
            try:
                parsed_preview_tax, preview_tax_defaulted = parse_non_blank_gst_rate(
                    raw_preview_tax,
                    selling_price=selling_val,
                    mrp=mrp_val,
                    default_when_blank=True,
                )
                row_tax = float(parsed_preview_tax)
                if preview_tax_defaulted:
                    tax_default_msg = (
                        f"Blank GST % will default to {row_tax:g}% "
                        f"({'<= Rs. 2,500' if row_tax <= 5 else '> Rs. 2,500'} slab)."
                    )
                    row_consistency_warnings.setdefault(index - 1, []).append(tax_default_msg)
                    if tax_default_msg not in all_consistency_warnings:
                        all_consistency_warnings.append(tax_default_msg)
            except ValueError as tax_err:
                row_tax = 5.0
                row_structured_errors.append({
                    "row_number": row_num,
                    "field": "gst_percentage",
                    "code": "INVALID_GST_RATE",
                    "message": str(tax_err),
                    "original_value": str(raw_preview_tax or ""),
                    "suggested_action": "Enter a valid GST % (0, 5, 18, or 40).",
                })
            synthetic_keywords = ("synthetic", "rubber", "plastic", "pvc", "pu", "faux", "mesh", "textile", "canvas")
            if any(kw in upper_mat.lower() for kw in synthetic_keywords) and row_hsn.strip().startswith("6403"):
                hsn_msg = (
                    f"HSN/Material Mismatch Flag: Upper material '{upper_mat}' indicates synthetic/rubber/plastic "
                    f"but HSN code '{row_hsn}' belongs to chapter 6403 (leather-upper footwear). Flagged for human/CA sign-off (REQUIRES_REVIEW)."
                )
                row_consistency_warnings.setdefault(index - 1, []).append(hsn_msg)
                if hsn_msg not in all_consistency_warnings:
                    all_consistency_warnings.append(hsn_msg)

            if selling_val > 2500 and row_tax <= 5:
                gst_msg = (
                    f"GST Slab Flag: Selling price ({selling_val}) crosses Rs. 2,500 but GST tax rate is {row_tax}%. "
                    f"Flagged for human/CA sign-off (REQUIRES_REVIEW)."
                )
                row_consistency_warnings.setdefault(index - 1, []).append(gst_msg)
                if gst_msg not in all_consistency_warnings:
                    all_consistency_warnings.append(gst_msg)
            elif 0 < selling_val < 2500 and row_tax >= 18:
                gst_msg = (
                    f"GST Slab Flag: Selling price ({selling_val}) is below Rs. 2,500 but GST tax rate is {row_tax}%. "
                    f"Flagged for human/CA sign-off (REQUIRES_REVIEW)."
                )
                row_consistency_warnings.setdefault(index - 1, []).append(gst_msg)
                if gst_msg not in all_consistency_warnings:
                    all_consistency_warnings.append(gst_msg)

            # Check DB barcodes across all classified barcodes in the row (case-insensitive)
            db_bc = None
            db_bc_conflicts: List[Tuple[str, Dict[str, Any]]] = []
            for cand_bc in preview_barcodes_to_check:
                found_bc = await UniversalItemMasterService.lookup_by_barcode(db, cand_bc)
                if found_bc:
                    if db_bc is None:
                        db_bc = found_bc
                    db_bc_conflicts.append((cand_bc, found_bc))

            # Check DB SKU
            existing_var = None
            if sku:
                existing_var = (await db.execute(
                    select(ItemVariant).where(
                        ItemVariant.company_id == company_id,
                        ItemVariant.variant_sku == sku.upper(),
                        ItemVariant.is_deleted == False
                    )
                )).scalars().first()

            # Check existing active GS1 conflict on existing DB variant
            existing_var_gs1_conflict: Optional[Tuple[str, str]] = None
            if existing_var and gs1_entries_in_row:
                cand_gs1_raw = str(gs1_entries_in_row[0]["barcode"]).strip()
                existing_gs1_bc = (
                    await db.execute(
                        select(ItemBarcode).where(
                            ItemBarcode.company_id == company_id,
                            ItemBarcode.variant_id == existing_var.id,
                            func.upper(func.btrim(ItemBarcode.classification_code)) == "GS1",
                            ItemBarcode.is_active.is_(True),
                            ItemBarcode.is_deleted.is_(False),
                        )
                    )
                ).scalars().first()
                if existing_gs1_bc and existing_gs1_bc.barcode.strip().upper() != cand_gs1_raw.upper():
                    existing_var_gs1_conflict = (cand_gs1_raw, existing_gs1_bc.barcode)
                    err_msg = (
                        f"Variant '{existing_var.variant_sku}' already has active GS1 barcode "
                        f"'{existing_gs1_bc.barcode}'; cannot assign conflicting GS1 '{cand_gs1_raw}'."
                    )
                    errors.append(err_msg)
                    row_structured_errors.append({
                        "row_number": row_num,
                        "field": "gs1_barcode",
                        "code": "CONFLICTING_GS1_PER_VARIANT",
                        "message": err_msg,
                        "original_value": cand_gs1_raw,
                        "suggested_action": f"Retire existing GS1 '{existing_gs1_bc.barcode}' first or clear the GS1 column.",
                    })

            # Check DB Style
            db_item = None
            if style:
                item_stmt = select(Item).where(
                    Item.company_id == company_id,
                    Item.item_code == style,
                    Item.is_deleted == False
                )
                db_item = (await db.execute(item_stmt)).scalars().first()

            # 6-State / 7-State Reconciliation Decision Hierarchy
            update_diff_payload: Optional[Dict[str, Any]] = None
            if duplicate_in_file:
                reconciliation_state = "DUPLICATE_IN_FILE"
                row_status = "INVALID"
                action = "BLOCK"
            elif existing_var_gs1_conflict:
                reconciliation_state = "EXISTING_CONFLICT"
                row_status = "INVALID"
                action = "BLOCK"
            elif preview_match_mode == "UPDATE_METADATA_AND_PRICE" and pre_resolved_var is not None:
                if existing_var is not None and existing_var.id != pre_resolved_var.id:
                    reconciliation_state = "EXISTING_CONFLICT"
                    row_status = "INVALID"
                    action = "BLOCK"
                    err_msg = (
                        f"Barcode '{pre_resolved_bc}' resolves to SKU '{pre_resolved_var.variant_sku}', "
                        f"which conflicts with supplied SKU '{existing_var.variant_sku}'."
                    )
                    errors.append(err_msg)
                    row_structured_errors.append({
                        "row_number": row_num,
                        "field": "sku",
                        "code": "BARCODE_SKU_MISMATCH",
                        "message": err_msg,
                        "original_value": sku,
                        "suggested_action": "Clear SKU column to match strictly by Barcode, or align SKU with Barcode.",
                    })
                else:
                    eval_res = await evaluate_sku_attribute_update(
                        db,
                        company_id=company_id,
                        row=row,
                        row_num=row_num,
                        variant=pre_resolved_var,
                        item=pre_resolved_item,
                        matched_barcode=pre_resolved_bc,
                        matched_by=pre_resolved_by,
                        batch_color_size_targets=batch_color_size_targets,
                    )
                    if eval_res["errors"]:
                        errors.extend(eval_res["errors"])
                        row_structured_errors.extend(eval_res["structured_errors"])
                        if any(se.get("code") == "SELLING_PRICE_EXCEEDS_MRP" for se in eval_res["structured_errors"]):
                            pricing_conflict = True
                    for w in eval_res["warnings"]:
                        row_consistency_warnings.setdefault(index - 1, []).append(w)
                        if w not in all_consistency_warnings:
                            all_consistency_warnings.append(w)

                    if errors:
                        has_variant_collision = any(
                            se.get("code") == "VARIANT_COLOR_SIZE_COLLISION" for se in row_structured_errors
                        )
                        reconciliation_state = "EXISTING_CONFLICT" if has_variant_collision else "INVALID"
                        row_status = "INVALID"
                        action = "BLOCK"
                    else:
                        reconciliation_state = "EXISTING_UPDATE"
                        row_status = "VALID"
                        action = "UPDATE"

                    update_diff_payload = {
                        "variant_id": pre_resolved_var.id,
                        "variant_sku": pre_resolved_var.variant_sku,
                        "barcode": pre_resolved_bc,
                        "matched_by": pre_resolved_by,
                        "stock_qty": eval_res["snapshot"]["stock_qty"],
                        "changes": eval_res["changes"],
                        "before": eval_res["snapshot"],
                    }
            elif errors:
                reconciliation_state = "INVALID"
                row_status = "INVALID"
                action = "BLOCK"
            elif db_bc_conflicts:
                incoming_style = (style or "").strip().upper()
                incoming_sku = (sku or "").strip().upper()
                conflicting_pair = next(
                    (
                        (cand_val, rec)
                        for cand_val, rec in db_bc_conflicts
                        if ((rec.get("variant_sku") or "").strip().upper() != incoming_sku)
                        and ((rec.get("item_code") or "").strip().upper() != incoming_style)
                    ),
                    None,
                )

                if conflicting_pair is None:
                    reconciliation_state = "EXISTING_MATCH"
                    row_status = "VALID"
                    action = "SKIP"
                else:
                    conflict_val, conflict_rec = conflicting_pair
                    existing_item_code = (conflict_rec.get("item_code") or "").strip().upper()
                    existing_variant_sku = (conflict_rec.get("variant_sku") or "").strip().upper()
                    conflict_details = {
                        "existing_item_id": conflict_rec.get("item_id"),
                        "existing_item_code": existing_item_code,
                        "existing_item_name": conflict_rec.get("item_name") or conflict_rec.get("product"),
                        "existing_variant_sku": existing_variant_sku,
                        "existing_barcode": conflict_rec.get("barcode") or conflict_val,
                    }
                    reconciliation_state = "EXISTING_CONFLICT"
                    row_status = "INVALID"
                    action = "BLOCK"
                    err_msg = f"Barcode {conflict_val} conflicts with existing database item '{conflict_rec.get('item_name')}' ({existing_item_code}/{existing_variant_sku})"
                    errors.append(err_msg)
                    row_structured_errors.append({
                        "row_number": row_num,
                        "field": "barcode",
                        "code": "DUPLICATE_BARCODE",
                        "message": err_msg,
                        "original_value": conflict_val,
                        "suggested_action": "Review existing item in catalog or assign new barcode.",
                        "conflicting_record": conflict_details
                    })
            elif existing_var:
                conflict_details = {
                    "existing_item_id": existing_var.item_id,
                    "existing_variant_sku": existing_var.variant_sku,
                    "existing_variant_name": existing_var.variant_name,
                }
                if db_item and existing_var.item_id == db_item.id:
                    reconciliation_state = "EXISTING_MATCH"
                    row_status = "VALID"
                    action = "SKIP"
                else:
                    reconciliation_state = "EXISTING_CONFLICT"
                    row_status = "INVALID"
                    action = "BLOCK"
                    err_msg = f"SKU {sku} already exists in database under different item"
                    errors.append(err_msg)
                    row_structured_errors.append({
                        "row_number": row_num,
                        "field": "sku",
                        "code": "DUPLICATE_SKU",
                        "message": err_msg,
                        "original_value": sku,
                        "suggested_action": "Change SKU code or link to existing item.",
                        "conflicting_record": conflict_details
                    })
            else:
                reconciliation_state = "NEW"
                row_status = "VALID"
                if style and (style in processed_styles or db_item):
                    action = "ATTACH_VARIANT_TO_STYLE"
                else:
                    action = "CREATE_ITEM_AND_VARIANT"
                    if style:
                        processed_styles.add(style)

            for cand_bc in preview_barcodes_to_check:
                batch_barcodes[cand_bc.strip().upper()] = row_num
            if variant_key_for_gs1 and gs1_entries_in_row and variant_key_for_gs1 not in batch_variant_gs1:
                batch_variant_gs1[variant_key_for_gs1] = (row_num, str(gs1_entries_in_row[0]["barcode"]).strip().upper())
            if sku:
                batch_skus[sku.strip().upper()] = row_num
            if style:
                seen_styles.add(style)

            # Accumulate metrics
            if reconciliation_state == "NEW":
                summary["new_rows"] += 1
            elif reconciliation_state == "EXISTING_MATCH":
                summary["existing_match_rows"] += 1
            elif reconciliation_state == "EXISTING_UPDATE":
                summary["existing_update_rows"] += 1
            elif reconciliation_state == "EXISTING_CONFLICT":
                summary["existing_conflict_rows"] += 1
            elif reconciliation_state == "DUPLICATE_IN_FILE":
                summary["duplicate_in_file_rows"] += 1
            elif reconciliation_state == "INVALID":
                summary["invalid_rows"] += 1

            if row_status == "VALID":
                summary["valid_rows"] += 1
            else:
                summary["blocking_errors"] += 1
            if pricing_conflict:
                summary["pricing_conflicts"] += 1

            if row_structured_errors:
                all_structured_errors.extend(row_structured_errors)

            reconciliation_report.append({
                "row_number": row_num,
                "barcode": barcode,
                "sku": sku,
                "style_code": style,
                "status": row_status,
                "reconciliation_state": reconciliation_state,
                "action": action,
                "errors": errors,
                "structured_errors": row_structured_errors,
                "warnings": row_consistency_warnings.get(index - 1, []),
                "field_failures": row_field_failures,
                "conflict_details": conflict_details,
                "update_diff": update_diff_payload,
                "color": color,
                "size": size,
                "vendor_code": supplier_match.code.upper() if supplier_match else (vendor_code or None),
                "mrp": mrp_val,
                "selling_price": selling_val,
                "warehouse_code": warehouse_code or "WH-MAIN",
                "raw_row": row,
            })

        summary["distinct_styles"] = len(seen_styles)
        summary["warnings"] = all_consistency_warnings
        summary["warning_rows"] = len(row_consistency_warnings)
        if summary["blocking_errors"] == 0 and summary["existing_conflict_rows"] == 0 and summary["duplicate_in_file_rows"] == 0 and summary["invalid_rows"] == 0:
            summary["status"] = "READY_FOR_IMPORT"
        else:
            summary["status"] = "VALIDATION_ISSUES_FOUND"

        # Load approved values for every controlled field so the UI can show fix dropdowns
        approved_values_map: Dict[str, List[str]] = {}
        try:
            master_cache = await IM001ControlledFieldValidator._load_all_dimension_master_values(company_id)
            for std_field, vals in master_cache.items():
                if vals:
                    approved_values_map[std_field] = vals
        except Exception:
            pass

        return {
            "target": "ITEM_MASTER",
            "code": "SMRITI-IMPORT-READY" if summary["status"] == "READY_FOR_IMPORT" else "SMRITI-IMPORT-VALIDATION",
            "message": "All rows valid and ready for import." if summary["status"] == "READY_FOR_IMPORT" else "Some rows need correction or review before import.",
            "summary": summary,
            "reconciliation_report": reconciliation_report,
            "approved_values_map": approved_values_map,
            "errors": all_structured_errors,
            "counts": {
                "total": summary["total_rows"],
                "valid": summary["valid_rows"],
                "invalid": summary["total_rows"] - summary["valid_rows"],
                "blocking_errors": summary["blocking_errors"],
                "warning_rows": summary["warning_rows"],
                "new": summary["new_rows"],
                "existing_match": summary["existing_match_rows"],
                "existing_update": summary["existing_update_rows"],
                "existing_conflict": summary["existing_conflict_rows"],
                "duplicate_in_file": summary["duplicate_in_file_rows"],
                "pricing_conflicts": summary["pricing_conflicts"],
                "distinct_styles": summary["distinct_styles"],
                # Backward-compatibility aliases
                "duplicate_barcodes": summary["existing_conflict_rows"] + summary["duplicate_in_file_rows"],
                "duplicate_skus": summary["duplicate_in_file_rows"],
            },
            "rows": reconciliation_report,
            "row_results": reconciliation_report,
        }

    results: List[Dict[str, Any]] = []
    purchase_items: List[PurchaseReceiptItemCreate] = []
    return_items: List[SalesReturnItemCreate] = []
    counts = {"total": len(request.rows), "matched": 0, "ambiguous": 0, "not_found": 0}

    for index, row in enumerate(request.rows, start=1):
        result = await _resolve_row(db, row)
        result["row_number"] = row.get("rowNumber", index)
        result["input"] = row
        results.append(result)
        counts[result["status"].lower()] = counts.get(result["status"].lower(), 0) + 1

    return {"target": request.target, "counts": counts, "rows": results, "row_results": results}


@router.post(
    "/commit",
    status_code=status.HTTP_200_OK,
    summary="Commit a universal import",
    dependencies=[Depends(require_role(UserRole.SYSADMIN, UserRole.MANAGER, UserRole.INVENTORY_MANAGER))],
)
async def commit_universal_import(
    request: ImportCommitRequest,
    db: AsyncSession = Depends(get_company_db),
    control_db: AsyncSession = Depends(get_db),
    current_user: Any = Depends(get_current_user),
    tenant: TenantContext = Depends(get_tenant_context),
) -> Dict[str, Any]:
    """Commit the first governed target, Price Book, after server-side re-resolution."""
    target = request.target.upper().strip()
    if target not in {"PRICE_BOOK", "ITEM_MASTER", "PURCHASE_INWARD", "STOCK_ADJUSTMENT", "SALES_RETURN", "LABEL_PRINT"}:
        raise HTTPException(status_code=501, detail="This target is preview-only until its domain commit adapter is enabled.")
    if target == "PRICE_BOOK" and not request.price_book_id:
        raise HTTPException(status_code=400, detail="price_book_id is required for Price Book imports.")
    if target == "PURCHASE_INWARD" and not request.supplier_id:
        raise HTTPException(status_code=400, detail="supplier_id is required for Purchase Inward imports.")
    if target in {"STOCK_ADJUSTMENT", "SALES_RETURN"} and not request.reason:
        raise HTTPException(status_code=400, detail="reason is required for Stock Adjustment imports.")
    if target == "SALES_RETURN" and (not request.original_invoice_id or not request.return_no):
        raise HTTPException(status_code=400, detail="original_invoice_id and return_no are required for Sales Return imports.")
    company_id = getattr(current_user, "company_id", None) or (current_user.get("company_id") if isinstance(current_user, dict) else "COMP-001")
    user_id = getattr(current_user, "id", None) or getattr(current_user, "username", None) or (current_user.get("sub") if isinstance(current_user, dict) else "usr-system")
    payload_hash = hashlib.sha256(request.model_dump_json().encode("utf-8")).hexdigest()

    prior_stmt = select(ComplianceImmutableAuditLog).where(
        ComplianceImmutableAuditLog.company_id == company_id,
        ComplianceImmutableAuditLog.event_type == "UNIVERSAL_IMPORT_COMMIT",
        ComplianceImmutableAuditLog.entity_id == request.idempotency_key,
        ComplianceImmutableAuditLog.payload_hash == payload_hash,
    )
    prior = (await db.execute(prior_stmt)).scalars().first()
    if prior:
        return {"success": True, "idempotent_replay": True, "idempotency_key": request.idempotency_key, "results": []}

    results: List[Dict[str, Any]] = []
    resolved_rows: List[Dict[str, Any]] = []
    for index, row in enumerate(request.rows, start=1):
        resolution = await _resolve_row(db, row)
        if resolution.get("status") == "AMBIGUOUS" and row.get("selected_variant_id"):
            selected_stmt = (
                select(ItemVariant)
                .join(ItemVariant.item)
                .where(
                    ItemVariant.id == str(row["selected_variant_id"]),
                    ItemVariant.is_deleted == False,
                )
                .options(selectinload(ItemVariant.item))
            )
            selected_variant = (await db.execute(selected_stmt)).scalars().first()
            if selected_variant and selected_variant.item:
                resolution = {"status": "MATCHED", "match_type": "USER_SELECTED", "match": _candidate_payload(selected_variant.item, selected_variant)}
        elif resolution.get("status") == "AMBIGUOUS" and row.get("selected_item_id"):
            selected_item = (await db.execute(select(Item).where(Item.id == str(row["selected_item_id"]), Item.is_deleted == False))).scalars().first()
            if selected_item:
                resolution = {"status": "MATCHED", "match_type": "USER_SELECTED", "match": _candidate_payload(selected_item)}
        if target == "ITEM_MASTER":
            try:
                classified_entries = await BarcodeClassificationService.extract_import_entries(
                    db, row, company_id=company_id
                )
            except ValueError as cls_err:
                if (request.import_strategy or "ALL_ELIGIBLE").upper().strip() == "STRICT":
                    raise HTTPException(
                        status_code=422,
                        detail={"row_number": row.get("rowNumber", index), "message": str(cls_err)},
                    )
                results.append({
                    "row_number": row.get("rowNumber", index),
                    "status": "FAILED_VALIDATION",
                    "message": str(cls_err),
                })
                continue
            preferred_entry = (
                next((e for e in classified_entries if e["classification_code"] == "GS1"), None)
                or next((e for e in classified_entries if e["classification_code"] == "EAN"), None)
                or (classified_entries[0] if classified_entries else None)
            )
            barcode = preferred_entry["barcode"] if preferred_entry else _text(row, "barcode", "Barcode", "BARCODE_NO", "ean", "upc")
            sku = _text(row, "sku", "SKU", "variant_sku", "SKU_CODE", "SKU_PREVIEW", "code", "stockNo", "Stock No")
            style_code = _text(
                row, "style_code", "styleCode", "styleArticle", "style", "article",
                "ARTICLE_STYLE_CODE", "item_code", "Article CODE", "Article Code",
                "ARTICLE CODE", "ARTICLE_CODE", "article_code", "Article No", "article_no",
                "product_style_code", "product_style", "PRODUCT STYLE CODE", "PRODUCT_STYLE_CODE"
            )
            if not style_code and row.get("code") and row.get("sku") and str(row.get("code")).strip() != str(row.get("sku")).strip():
                style_code = str(row.get("code")).strip()
            elif not style_code and row.get("code") and not _text(row, "sku", "SKU", "variant_sku"):
                style_code = str(row.get("code")).strip()

            item_name = _text(row, "name", "itemName", "item_name", "itemDescription", "item_description", "ITEM_DESCRIPTION", "product_name", "product", "description") or style_code

            if not sku:
                color_val = _text(row, "color", "colour", "Color", "Colour", "COLOR")
                size_val = _text(row, "size", "Size", "SIZE")
                if style_code and color_val and size_val:
                    sku = f"{style_code}-{color_val}-{size_val}".upper()

            import_strategy = (request.import_strategy or "ALL_ELIGIBLE").upper().strip()
            match_mode = (request.existing_match_mode or "SKIP").upper().strip()
            bc_candidates_pre = [e["barcode"] for e in classified_entries] if classified_entries else ([barcode] if barcode else [])
            matched_existing_for_update = False
            if match_mode == "UPDATE_METADATA_AND_PRICE":
                pre_v, pre_i, _, _ = await resolve_existing_variant_barcode_first(
                    db,
                    company_id=company_id,
                    barcodes=bc_candidates_pre,
                    sku=sku,
                )
                if pre_v:
                    matched_existing_for_update = True
                    if not style_code:
                        style_code = (pre_i.item_code if pre_i and pre_i.item_code else pre_v.variant_sku) or ""
                    if not sku:
                        sku = pre_v.variant_sku

            # IM-004: ARTICLE_STYLE_CODE is mandatory — never derive from SKU or barcode.
            if not style_code:
                if import_strategy == "STRICT":
                    raise HTTPException(
                        status_code=422,
                        detail={
                            "row_number": row.get("rowNumber", index),
                            "message": "ARTICLE_STYLE_CODE required — style/article column is missing or empty. Cannot derive style from SKU code."
                        }
                    )
                results.append({
                    "row_number": row.get("rowNumber", index),
                    "status": "FAILED_VALIDATION",
                    "message": "ARTICLE_STYLE_CODE required — style/article column is missing or empty. Cannot derive style from SKU code."
                })
                continue
            style_code = style_code.strip().upper()

            # Synthetic barcode check
            if barcode and (re.match(r"^(890GEN|ITM-|S\d{12})", barcode.strip().upper(), re.IGNORECASE) or (len(barcode.strip()) == 36 and "-" in barcode)):
                if import_strategy == "STRICT":
                    raise HTTPException(
                        status_code=422,
                        detail={
                            "row_number": row.get("rowNumber", index),
                            "message": f"Synthetic or placeholder barcode '{barcode}' is strictly prohibited."
                        }
                    )
                results.append({
                    "row_number": row.get("rowNumber", index),
                    "status": "FAILED_VALIDATION",
                    "message": f"Synthetic or placeholder barcode '{barcode}' is strictly prohibited."
                })
                continue

            # IM-001: Run controlled master field validation in commit path
            # For partial updates on an existing SKU, omitted/blank fields retain their DB values.
            im001_res = await IM001ControlledFieldValidator.validate_row_controlled_fields(
                row, row.get("rowNumber", index), company_id=company_id
            )
            commit_im001_errors = im001_res.get("errors") or []
            if matched_existing_for_update:
                non_blank_failures = [
                    ff for ff in (im001_res.get("field_failures") or [])
                    if ff.get("error") != "REQUIRED_FIELD_BLANK" and ff.get("is_mandatory", True)
                ]
                commit_im001_errors = [
                    f"Value '{ff.get('value')}' is not registered in System Master Lookup for {ff.get('field', '').replace('_', ' ').title()}."
                    for ff in non_blank_failures
                ]
            if commit_im001_errors:
                if import_strategy == "STRICT":
                    raise HTTPException(
                        status_code=422,
                        detail={
                            "row_number": row.get("rowNumber", index),
                            "message": f"IM-001 Validation Error: {commit_im001_errors[0]}"
                        }
                    )
                results.append({
                    "row_number": row.get("rowNumber", index),
                    "status": "FAILED_VALIDATION",
                    "message": f"IM-001 Validation Error: {commit_im001_errors[0]}"
                })
                continue

            match_mode = (request.existing_match_mode or "SKIP").upper().strip()
            if match_mode == "FAIL_ON_EXISTING":
                bc_candidates = [e["barcode"] for e in classified_entries] if classified_entries else ([barcode] if barcode else [])
                existing_bc = None
                for cand_bc in bc_candidates:
                    existing_bc = (await db.execute(
                        select(ItemBarcode).where(
                            ItemBarcode.company_id == company_id,
                            func.upper(func.btrim(ItemBarcode.barcode)) == cand_bc.strip().upper(),
                            ItemBarcode.is_deleted.is_(False),
                        )
                    )).scalars().first()
                    if existing_bc:
                        break
                if existing_bc:
                    if import_strategy == "STRICT":
                        raise HTTPException(status_code=409, detail={"row_number": row.get("rowNumber", index), "message": f"Barcode '{existing_bc.barcode}' already exists in database."})
                    results.append({"row_number": row.get("rowNumber", index), "status": "FAILED_VALIDATION", "message": f"Barcode '{existing_bc.barcode}' already exists in database."})
                    continue

                if sku:
                    existing_sku = (await db.execute(
                        select(ItemVariant).where(ItemVariant.company_id == company_id, ItemVariant.variant_sku == sku.strip().upper(), ItemVariant.is_deleted == False)
                    )).scalars().first()
                    if existing_sku:
                        if import_strategy == "STRICT":
                            raise HTTPException(status_code=409, detail={"row_number": row.get("rowNumber", index), "message": f"SKU '{sku}' already exists in database."})
                        results.append({"row_number": row.get("rowNumber", index), "status": "FAILED_VALIDATION", "message": f"SKU '{sku}' already exists in database."})
                        continue

            vendor_code = _text(row, "vendor_code", "vendorCode", "VENDOR_CODE", "supplier_code", "supplierCode", "vendor")
            resolved_vendor_code = None
            if vendor_code:
                clean_vcode = vendor_code.strip().upper()
                sup_stmt = select(Supplier).where(
                    (Supplier.company_id == company_id) | (Supplier.company_id.is_(None)),
                    (func.upper(Supplier.code) == clean_vcode)
                    | (Supplier.id == vendor_code.strip())
                    | (func.upper(Supplier.code) == f"V-00{clean_vcode}")
                    | (func.upper(Supplier.code) == f"V-0{clean_vcode}"),
                    Supplier.is_deleted == False
                )
                supplier_match = (await db.execute(sup_stmt)).scalars().first()
                if not supplier_match:
                    if import_strategy == "STRICT":
                        raise HTTPException(
                            status_code=422,
                            detail={"row_number": row.get("rowNumber", index), "message": f"Vendor code '{vendor_code}' does not match any registered Supplier in company {company_id}. Recommendation: Register supplier '{vendor_code}' under Master Data → Suppliers first, or leave the Vendor Code empty."}
                        )
                    results.append({
                        "row_number": row.get("rowNumber", index),
                        "status": "FAILED_VALIDATION",
                        "message": f"Vendor code '{vendor_code}' does not match any registered Supplier."
                    })
                    continue
                resolved_vendor_code = supplier_match.code.upper()

            resolved_rows.append({
                "row": row,
                "item_name": item_name,
                "item_code": style_code,
                "style_code": style_code,
                "barcode": barcode,
                "classified_barcodes": classified_entries,
                "sku": sku,
                "vendor_code": resolved_vendor_code,
            })
            continue

        if target in {"PRICE_BOOK", "PURCHASE_INWARD", "STOCK_ADJUSTMENT", "SALES_RETURN", "LABEL_PRINT"} and resolution.get("status") != "MATCHED":
            raise HTTPException(status_code=422, detail={"row_number": row.get("rowNumber", index), "status": resolution.get("status"), "message": "Every row must resolve to one product before commit."})

        if target == "PURCHASE_INWARD":
            match = resolution["match"]
            product_stmt = select(Product).where(
                Product.company_id == company_id,
                Product.is_deleted == False,
                (Product.item_id == match["item_id"]) | (Product.barcode == match.get("barcode")),
            )
            product = (await db.execute(product_stmt)).scalars().first()
            if not product:
                raise HTTPException(status_code=422, detail={"row_number": row.get("rowNumber", index), "message": "Matched canonical item has no legacy inventory product for GRN posting."})
            quantity = row.get("quantity", row.get("qty"))
            cost_price = row.get("costPrice", row.get("price", row.get("sellingPrice")))
            if quantity is None or float(quantity) <= 0 or cost_price is None:
                raise HTTPException(status_code=422, detail={"row_number": row.get("rowNumber", index), "message": "Quantity and cost price are required for Purchase Inward."})
            resolved_rows.append({"row": row, "match": match, "product": product, "quantity": quantity, "cost_price": cost_price})
            continue

        if target == "STOCK_ADJUSTMENT":
            match = resolution["match"]
            product_stmt = select(Product).where(
                Product.company_id == company_id,
                Product.is_deleted == False,
                (Product.item_id == match["item_id"]) | (Product.barcode == match.get("barcode")),
            )
            product = (await db.execute(product_stmt)).scalars().first()
            if not product:
                raise HTTPException(status_code=422, detail={"row_number": row.get("rowNumber", index), "message": "Matched item has no inventory product for stock adjustment."})
            quantity = row.get("quantity", row.get("qty"))
            if quantity is None or float(quantity) <= 0:
                raise HTTPException(status_code=422, detail={"row_number": row.get("rowNumber", index), "message": "A positive quantity is required for Stock Adjustment."})
            resolved_rows.append({"row": row, "match": match, "product": product, "quantity": quantity})
            continue

        if target == "SALES_RETURN":
            match = resolution["match"]
            product_stmt = select(Product).where(
                Product.company_id == company_id,
                Product.is_deleted == False,
                (Product.item_id == match["item_id"]) | (Product.barcode == match.get("barcode")),
            )
            product = (await db.execute(product_stmt)).scalars().first()
            quantity = row.get("quantity", row.get("qty"))
            if not product or quantity is None or float(quantity) <= 0:
                raise HTTPException(status_code=422, detail={"row_number": row.get("rowNumber", index), "message": "A matched product and positive return quantity are required."})
            resolved_rows.append({"row": row, "match": match, "product": product, "quantity": quantity})
            continue

        if target == "LABEL_PRINT":
            quantity = row.get("quantity", row.get("qty", 1))
            if float(quantity or 0) <= 0:
                raise HTTPException(status_code=422, detail={"row_number": row.get("rowNumber", index), "message": "A positive quantity is required for Label Printing."})
            resolved_rows.append({"row": row, "match": resolution["match"], "quantity": quantity})
            continue

        mrp = row.get("mrp")
        selling_price = row.get("sellingPrice", row.get("price"))
        cost_price = row.get("costPrice")
        if mrp is None or selling_price is None:
            raise HTTPException(status_code=422, detail={"row_number": row.get("rowNumber", index), "message": "MRP and selling price are required for Price Book imports."})
        if float(selling_price) > float(mrp):
            raise HTTPException(status_code=422, detail={"row_number": row.get("rowNumber", index), "message": "Selling price cannot be greater than MRP."})

        match = resolution["match"]
        entry_request = PriceBookEntryCreateRequest(
            item_id=match["item_id"],
            variant_id=match.get("variant_id"),
            min_quantity=float(row.get("quantity", row.get("qty", 1)) or 1),
            selling_price=float(selling_price),
            mrp=float(mrp),
            cost_price=float(cost_price) if cost_price is not None and str(cost_price).strip() else None,
        )
        resolved_rows.append({"row": row, "match": match, "request": entry_request})

    purchase_items: List[PurchaseReceiptItemCreate] = []
    return_items: List[SalesReturnItemCreate] = []
    created_styles_map: Dict[str, Any] = {}
    created_wh_locations: set = set()
    commit_batch_color_size_targets: Dict[Tuple[str, str, str], Tuple[int, str]] = {}
    commit_row_warnings: Dict[int, List[str]] = {}
    commit_all_warnings: List[str] = []
    if target == "ITEM_MASTER":
        consistency_report = CatalogConsistencyValidator.validate_batch_style_consistency(request.rows)
        commit_row_warnings = consistency_report["row_warnings"]
        commit_all_warnings = consistency_report["all_warnings"]

    # Pre-resolve valid branch_id if provided
    user_branch_cand = getattr(current_user, "branch_id", None) if hasattr(current_user, "branch_id") else (current_user.get("branch_id") if isinstance(current_user, dict) else None)
    eff_valid_branch = None
    if user_branch_cand:
        br_match = (await db.execute(
            select(Branch.id).where(Branch.id == user_branch_cand, Branch.is_deleted == False)
        )).scalars().first()
        if br_match:
            eff_valid_branch = user_branch_cand

    commit_strategy = (request.import_strategy or "ALL_ELIGIBLE").upper().strip()

    class _SkipRowSavepoint(Exception):
        def __init__(self, payload_dict: Dict[str, Any]):
            self.payload_dict = payload_dict

    try:
        for index, resolved in enumerate(resolved_rows, start=1):
            if target == "ITEM_MASTER":
                row = resolved["row"]
                row_num = row.get("rowNumber", index)
                try:
                    async with db.begin_nested():
                        style_code = resolved["style_code"]
                        clean_barcode = (resolved.get("barcode") or "").strip().upper()
                        clean_sku = (resolved.get("sku") or "").strip().upper()
                        commit_match_mode = (request.existing_match_mode or "SKIP").upper().strip()

                        if commit_match_mode == "UPDATE_METADATA_AND_PRICE":
                            candidate_bcs = (
                                [e["barcode"] for e in (resolved.get("classified_barcodes") or []) if e.get("barcode")]
                                or ([clean_barcode] if clean_barcode else [])
                            )
                            (
                                upd_var,
                                upd_item,
                                upd_bc,
                                upd_by,
                            ) = await resolve_existing_variant_barcode_first(
                                db,
                                company_id=company_id,
                                barcodes=candidate_bcs,
                                sku=clean_sku or None,
                            )
                            if upd_var is not None:
                                if clean_sku and upd_var.variant_sku.strip().upper() != clean_sku:
                                    sku_var_check = await db.scalar(
                                        select(ItemVariant.id).where(
                                            ItemVariant.company_id == company_id,
                                            ItemVariant.variant_sku == clean_sku,
                                            ItemVariant.is_deleted.is_(False),
                                        )
                                    )
                                    if sku_var_check and sku_var_check != upd_var.id:
                                        mismatch_msg = (
                                            f"Barcode '{upd_bc}' belongs to SKU '{upd_var.variant_sku}', "
                                            f"which conflicts with supplied SKU '{clean_sku}'."
                                        )
                                        if commit_strategy == "STRICT":
                                            raise HTTPException(
                                                status_code=422,
                                                detail={"row_number": row_num, "message": mismatch_msg},
                                            )
                                        raise _SkipRowSavepoint({
                                            "row_number": row_num,
                                            "status": "FAILED_VALIDATION",
                                            "message": mismatch_msg,
                                        })

                                eval_res = await evaluate_sku_attribute_update(
                                    db,
                                    company_id=company_id,
                                    row=row,
                                    row_num=row_num,
                                    variant=upd_var,
                                    item=upd_item,
                                    matched_barcode=upd_bc,
                                    matched_by=upd_by,
                                    batch_color_size_targets=commit_batch_color_size_targets,
                                )
                                if eval_res["errors"]:
                                    if commit_strategy == "STRICT":
                                        raise HTTPException(
                                            status_code=422,
                                            detail={"row_number": row_num, "message": eval_res["errors"][0]},
                                        )
                                    raise _SkipRowSavepoint({
                                        "row_number": row_num,
                                        "status": "FAILED_VALIDATION",
                                        "message": "; ".join(eval_res["errors"]),
                                        "structured_errors": eval_res["structured_errors"],
                                    })

                                upd_out = await apply_sku_attribute_and_price_update(
                                    db,
                                    company_id=company_id,
                                    branch_id=eff_valid_branch,
                                    variant=upd_var,
                                    item=upd_item,
                                    row=row,
                                    eval_res=eval_res,
                                    user_id=user_id,
                                )
                                results.append({
                                    "row_number": row_num,
                                    "status": "UPDATED_EXISTING_MATCH",
                                    "item_id": upd_out["item_id"],
                                    "variant_id": upd_out["variant_id"],
                                    "variant_sku": upd_out["variant_sku"],
                                    "barcode": upd_out["barcode"],
                                    "matched_by": upd_out["matched_by"],
                                    "changes": upd_out["changes"],
                                    "before_state": upd_out["before_state"],
                                    "after_state": upd_out["after_state"],
                                    "message": (
                                        f"Updated {len(upd_out['changes'])} field(s) across SKU, ItemPrice, ItemSalesSetting & Product"
                                        if upd_out["changes"]
                                        else "Matched existing SKU (no attribute or price deltas)"
                                    ),
                                    "warnings": commit_row_warnings.get(index - 1, []) + eval_res["warnings"],
                                })
                                continue

                        # Initialize review flag and reasons for this row
                        requires_review_reasons: List[str] = []
                        flag_requires_review: bool = False

                        # Explicit separation:
                        # 1. Flat Item columns: item_code, style_code, color, size, vendor_code, hsn_code, tax_rate, department, category, brand
                        color = _text(row, "color", "colour", "COLOR", "Color", "shade")
                        size = _text(row, "size", "SIZE", "Size")
                        # Category: read directly from category column — do NOT fall back to department.
                        # Field Notes (v2.2): "MERCHANDISE CATEGORY" values (CHAPPAL, SANDAL) are product types;
                        # they are handled via v22_product_type below.
                        cat_raw = _text(row, "category", "Category", "product_category")
                        cat = cat_raw or None
                        dept_raw = _text(row, "department", "Department", "MERCHANDISE_DEPARTMENT", "dept")
                        dept = dept_raw or None
                        brand = _text(row, "brand", "Brand", "BRAND_NAME", "brand_name")
                        hsn = _text(row, "hsnCode", "hsn", "hsn_code", "HSN_CODE", "HSN", "hsn_sac")
                        if not hsn:
                            flag_requires_review = True
                            requires_review_reasons.append("Missing HSN code in source data.")
                        uom = _text(row, "uom", "UOM") or "PRS"
                        buying_price = _safe_float(row.get("buyingPrice", row.get("buying_price", row.get("BUYING_PRICE", 0))))
                        cost_price = _safe_float(row.get("costPrice", row.get("cost_price", row.get("cost", row.get("COST_PRICE", row.get("LANDED_COST_PRICE", 0))))))
                        mrp = _safe_float(row.get("mrp", row.get("MRP", row.get("planned_mrp", row.get("PLANNED_MRP", 0)))))
                        selling_price = _safe_float(row.get("sellingPrice", row.get("selling_price", row.get("price", row.get("SELLING_PRICE", 0)))))
                        from ...services.gst_governance import parse_non_blank_gst_rate
                        tax_rate_raw = (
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
                        try:
                            resolved_tax_dec, tax_was_defaulted = parse_non_blank_gst_rate(
                                tax_rate_raw,
                                selling_price=selling_price,
                                mrp=mrp,
                                default_when_blank=True,
                            )
                        except ValueError as tax_val_err:
                            raise HTTPException(
                                status_code=422,
                                detail={"row_number": row.get("rowNumber", index), "message": str(tax_val_err)},
                            )
                        tax_rate = float(resolved_tax_dec)
                        if tax_was_defaulted:
                            commit_row_warnings.setdefault(index - 1, []).append(
                                f"Blank GST % defaulted to {tax_rate:g}%."
                            )
                        image_url = _text(row, "imageUrl", "image_url", "primary_image_url", "IMAGE_LINK", "image_link", "imageName", "image_name", "image")

                        # 2. v2.2: First-class attribute extraction (promoted from attributes_json blob)
                        # Each field gets its own SQL column on Item — queryable, reportable, IM-001 controlled.
                        v22_gender          = _text(row, "gender", "Gender", "GENDER", "Gndr")
                        v22_purchase_class  = _text(row, "purchase_class", "purchaseClass", "PURCHASE_CLASS", "purchase_classification")
                        # Field Notes (v2.2): "MERCHANDISE CATEGORY" column values are product types;
                        # extract them as product_type. product_type first, then MERCHANDISE CATEGORY as alias.
                        v22_product_type    = _text(row, "product_type", "productType", "PRODUCT_TYPE", "Product_Type", "merchandise_category", "MERCHANDISE CATEGORY", "MERCHANDISE_CATEGORY")
                        v22_design_attr     = _text(row, "design_attribute", "designAttribute", "DESIGN_ATTRIBUTE", "Design_Attribute", "subCategory", "sub_category", "sub_category_name", "SUB CATEGORY", "Sub category", "subcategory")
                        v22_heel_type       = _text(row, "heel_type", "heelType", "HEEL_TYPE", "Heel_Type", "heels", "HEELS", "heel")
                        v22_upper_material  = _text(row, "upper_material", "upperMaterial", "UPPER_MATERIAL", "Upper_Material", "upper", "UPPER MATERIAL")
                        v22_outsole         = _text(row, "outsole_material", "outsole", "outsoleMaterial", "OUTSOLE_MATERIAL", "OUTSOLE", "sole")
                        v22_collection_type = _text(row, "collection_type", "collectionType", "COLLECTION_TYPE", "Collection_Type")

                        # IM-008: IS_INVENTORY_YN / IS_BILLABLE_YN / IS_SERVICE_YN — only Y/N accepted (BLOCK if invalid)
                        def _yn_field(row: dict, *keys: str, default: bool = True) -> bool:
                            """Parse a Y/N cell; raises ValueError on invalid input (IM-008 BLOCK)."""
                            raw = _text(row, *keys)
                            if raw is None or raw.strip() == "":
                                return default
                            val = raw.strip().upper()
                            if val == "Y":
                                return True
                            if val == "N":
                                return False
                            raise ValueError(f"IM-008: Field {keys[0]} must be Y or N, got '{raw}'")

                        try:
                            v22_is_inventory = _yn_field(row, "IS_INVENTORY_YN", "is_inventory_yn", default=True)
                            v22_is_billable  = _yn_field(row, "IS_BILLABLE_YN",  "is_billable_yn",  default=True)
                            v22_is_service   = _yn_field(row, "IS_SERVICE_YN",   "is_service_yn",   default=False)
                        except ValueError as im008_err:
                            raise HTTPException(status_code=422, detail={"row_number": row.get("rowNumber", index), "message": str(im008_err)})

                        # IM-009: Service items cannot be inventory items
                        if v22_is_service:
                            v22_is_inventory = False

                        # Keep attributes_json for any remaining non-standard pass-through keys only
                        footwear_nested_attrs = {k: v for k, v in (row.get("attributes_json") or {}).items() if v is not None and str(v).strip()}

                        # Part 6: HSN / GST Soft Validation (Human Review Flag)
                        upper_mat = (v22_upper_material or footwear_nested_attrs.get("upper_material") or "").strip().lower()
                        synthetic_keywords = ("synthetic", "rubber", "plastic", "pvc", "pu", "faux", "mesh", "textile", "canvas")
                        if any(kw in upper_mat for kw in synthetic_keywords) and hsn and hsn.strip().startswith("6403"):
                            requires_review_reasons.append(
                                f"HSN/Material Mismatch Flag: Upper material '{upper_mat}' indicates synthetic/rubber/plastic "
                                f"but HSN code '{hsn}' belongs to chapter 6403 (leather-upper footwear). Flagged for human/CA sign-off (REQUIRES_REVIEW)."
                            )

                        if selling_price > 2500 and tax_rate <= 5:
                            requires_review_reasons.append(
                                f"GST Slab Flag: Selling price ({selling_price}) crosses Rs. 2,500 but GST tax rate is {tax_rate}%. "
                                f"Flagged for human/CA sign-off (REQUIRES_REVIEW)."
                            )
                        elif 0 < selling_price < 2500 and tax_rate >= 18:
                            requires_review_reasons.append(
                                f"GST Slab Flag: Selling price ({selling_price}) is below Rs. 2,500 but GST tax rate is {tax_rate}%. "
                                f"Flagged for human/CA sign-off (REQUIRES_REVIEW)."
                            )

                        flag_requires_review = len(requires_review_reasons) > 0
                        item_status = "REQUIRES_REVIEW" if flag_requires_review else "ACTIVE"

                        if requires_review_reasons:
                            for reason in requires_review_reasons:
                                commit_row_warnings.setdefault(index - 1, []).append(reason)
                                if reason not in commit_all_warnings:
                                    commit_all_warnings.append(reason)

                        # 3. Resolve or create parent Item
                        if style_code in created_styles_map:
                            item = created_styles_map[style_code]
                            if resolved.get("vendor_code") and not item.vendor_code:
                                item.vendor_code = resolved["vendor_code"]
                            if color and not item.color:
                                item.color = color
                            if size and not item.size:
                                item.size = size
                            # v2.2: Write first-class columns; also keep attrs_json for pass-through extras
                            if footwear_nested_attrs:
                                current_attrs = dict(item.attributes_json or {})
                                current_attrs.update(footwear_nested_attrs)
                                item.attributes_json = current_attrs
                            if v22_gender and not item.gender:
                                item.gender = v22_gender
                            if v22_purchase_class and not item.purchase_class:
                                item.purchase_class = v22_purchase_class
                            if v22_product_type and not item.product_type:
                                item.product_type = v22_product_type
                            if v22_design_attr and not item.design_attribute:
                                item.design_attribute = v22_design_attr
                            if v22_heel_type and not item.heel_type:
                                item.heel_type = v22_heel_type
                            if v22_upper_material and not item.upper_material:
                                item.upper_material = v22_upper_material
                            if v22_outsole and not item.outsole_material:
                                item.outsole_material = v22_outsole
                            if v22_collection_type and not item.collection_type:
                                item.collection_type = v22_collection_type
                            # IM-008/009 flags (always set — last import row wins on update)
                            item.is_inventory_yn = v22_is_inventory
                            item.is_billable_yn  = v22_is_billable
                            item.is_service_yn   = v22_is_service
                            if flag_requires_review:
                                item.status = "REQUIRES_REVIEW"
                        else:
                            item_stmt = select(Item).where(
                                Item.company_id == company_id,
                                func.upper(Item.item_code) == style_code,
                                Item.is_deleted.is_(False),
                            )
                            existing_item = (await db.execute(item_stmt)).scalars().first()
                            if existing_item:
                                item = existing_item
                                if resolved.get("vendor_code") and not item.vendor_code:
                                    item.vendor_code = resolved["vendor_code"]
                                if color and not item.color:
                                    item.color = color
                                if size and not item.size:
                                    item.size = size
                                # v2.2: Write first-class columns; keep attrs_json for pass-through extras
                                if footwear_nested_attrs:
                                    current_attrs = dict(item.attributes_json or {})
                                    current_attrs.update(footwear_nested_attrs)
                                    item.attributes_json = current_attrs
                                if v22_gender and not item.gender:
                                    item.gender = v22_gender
                                if v22_purchase_class and not item.purchase_class:
                                    item.purchase_class = v22_purchase_class
                                if v22_product_type and not item.product_type:
                                    item.product_type = v22_product_type
                                if v22_design_attr and not item.design_attribute:
                                    item.design_attribute = v22_design_attr
                                if v22_heel_type and not item.heel_type:
                                    item.heel_type = v22_heel_type
                                if v22_upper_material and not item.upper_material:
                                    item.upper_material = v22_upper_material
                                if v22_outsole and not item.outsole_material:
                                    item.outsole_material = v22_outsole
                                if v22_collection_type and not item.collection_type:
                                    item.collection_type = v22_collection_type
                                item.is_inventory_yn = v22_is_inventory
                                item.is_billable_yn  = v22_is_billable
                                item.is_service_yn   = v22_is_service
                                if flag_requires_review:
                                    item.status = "REQUIRES_REVIEW"
                            else:
                                try:
                                    item = await UniversalItemMasterService.create_item(
                                        session=db,
                                        company_id=company_id,
                                        item_code=style_code,
                                        item_name=resolved["item_name"],
                                        category=cat,
                                        department=dept,
                                        brand=brand,
                                        style_code=style_code,
                                        color=color,
                                        size=size,
                                        vendor_code=resolved.get("vendor_code"),
                                        tax_rate=tax_rate,
                                        mrp=mrp,
                                        selling_price=selling_price,
                                        cost_price=cost_price,
                                        buying_price=buying_price if buying_price > 0 else None,
                                        primary_uom=uom,
                                        hsn_code=hsn,
                                        branch_id=eff_valid_branch,
                                        attributes_json=footwear_nested_attrs,
                                        primary_image_url=image_url,
                                        status=item_status,
                                        # ── v2.2 first-class fields ──────────────────────────────────────
                                        gender=v22_gender,
                                        purchase_class=v22_purchase_class,
                                        product_type=v22_product_type,
                                        design_attribute=v22_design_attr,
                                        heel_type=v22_heel_type,
                                        upper_material=v22_upper_material,
                                        outsole_material=v22_outsole,
                                        collection_type=v22_collection_type,
                                        is_inventory_yn=v22_is_inventory,
                                        is_billable_yn=v22_is_billable,
                                        is_service_yn=v22_is_service,
                                        commit=False,
                                    )
                                except ValueError as val_err:
                                    raise HTTPException(
                                        status_code=422,
                                        detail={
                                            "row_number": row.get("rowNumber", index),
                                            "message": str(val_err)
                                        }
                                    )
                                if flag_requires_review:
                                    item.status = "REQUIRES_REVIEW"
                                if resolved.get("vendor_code"):
                                    item.vendor_code = resolved["vendor_code"]

                        # 4. Create ItemVariant SKU Resolution (v6.70.7)
                        if clean_barcode and (re.match(r"^(890GEN|ITM-|S\d{12})", clean_barcode, re.IGNORECASE) or (len(clean_barcode) == 36 and "-" in clean_barcode)):
                            raise HTTPException(
                                status_code=422,
                                detail={
                                    "row_number": row.get("rowNumber", index),
                                    "message": f"Synthetic or placeholder barcode '{clean_barcode}' is strictly prohibited."
                                }
                            )

                        if not clean_sku:
                            # Rule 1: Barcode exists + SKU blank -> initialize SKU from barcode
                            if clean_barcode:
                                clean_sku = clean_barcode
                            else:
                                # Rule 3: Neither supplied -> DO NOT silently generate SKU
                                raise HTTPException(
                                    status_code=422,
                                    detail={
                                        "row_number": row.get("rowNumber", index),
                                        "message": "Neither SKU nor Barcode provided. Cannot silently generate SKU."
                                    }
                                )

                        attrs = {
                            **footwear_nested_attrs,
                        }
                        if color:
                            attrs["color"] = color
                        if size:
                            attrs["size"] = size
                        # product_type & purchase_class are now first-class Item columns (v2.2)— not in variant attrs_json
                        attrs = {k: v for k, v in attrs.items() if v}

                        row_mrp = float(row.get("mrp", row.get("MRP", item.mrp)) or item.mrp or 0)
                        row_selling = float(row.get("sellingPrice", row.get("price", row.get("SELLING_PRICE", item.selling_price))) or item.selling_price or 0)
                        row_cost = float(row.get("costPrice", row.get("cost_price", row.get("LANDED_COST_PRICE", item.cost_price))) or item.cost_price or 0)

                        variant_stmt = select(ItemVariant).where(
                            ItemVariant.company_id == company_id,
                            ItemVariant.variant_sku == clean_sku,
                            ItemVariant.is_deleted.is_(False),
                        )
                        variant = (await db.execute(variant_stmt)).scalars().first()
                        if not variant:
                            variant = ItemVariant(
                                id=f"var_{uuid.uuid4().hex[:12]}",
                                company_id=company_id,
                                item_id=item.id,
                                variant_sku=clean_sku,
                                variant_name=f"{style_code} {color} {size}".strip() or item.item_name,
                                color=color or None,
                                size=size or None,
                                attributes_json=attrs,
                                hsn_code=item.hsn_code,
                                tax_rate=Decimal(str(tax_rate)),
                                mrp=Decimal(str(row_mrp)),
                                selling_price=Decimal(str(row_selling)),
                                cost_price=Decimal(str(row_cost)),
                                is_active=True,
                            )
                            db.add(variant)
                            await db.flush()

                        # 3. Create classified ItemBarcode records (GS1 / UNREGISTERED / EAN)
                        import_bc_entries = resolved.get("classified_barcodes") or (
                            [{"barcode": clean_barcode, "classification_code": "UNREGISTERED"}] if clean_barcode else []
                        )
                        extra_secondary_barcodes: List[str] = []
                        primary_assigned_barcode: Optional[str] = clean_barcode or None
                        skipped_row_from_barcode = False
                        added_any_barcode = False
                        matched_existing_bcs: List[ItemBarcode] = []
                        for bc_entry in import_bc_entries:
                            entry_val = str(bc_entry.get("barcode") or "").strip()
                            if not entry_val:
                                continue
                            bc_stmt = select(ItemBarcode).where(
                                ItemBarcode.company_id == company_id,
                                func.upper(func.btrim(ItemBarcode.barcode)) == entry_val.upper(),
                                ItemBarcode.is_deleted.is_(False),
                            )
                            existing_bc = (await db.execute(bc_stmt)).scalars().first()
                            if existing_bc:
                                match_mode = (request.existing_match_mode or "SKIP").upper().strip()
                                if match_mode == "FAIL_ON_EXISTING":
                                    raise HTTPException(
                                        status_code=status.HTTP_409_CONFLICT,
                                        detail=f"Row {index}: Barcode '{entry_val}' already exists in database.",
                                    )
                                elif match_mode == "UPDATE_METADATA_AND_PRICE":
                                    if variant:
                                        variant.mrp = Decimal(str(row_mrp))
                                        variant.selling_price = Decimal(str(row_selling))
                                        if row_cost > 0:
                                            variant.cost_price = Decimal(str(row_cost))
                                        if tax_rate_raw is not None and str(tax_rate_raw).strip() != "":
                                            from ...services.gst_governance import sync_variant_tax_to_linked_records
                                            await sync_variant_tax_to_linked_records(
                                                db,
                                                company_id=company_id,
                                                variant=variant,
                                                gst_rate=Decimal(str(tax_rate)),
                                                hsn_code=hsn,
                                            )
                                    results.append({
                                        "row_number": row.get("rowNumber", index),
                                        "status": "UPDATED_EXISTING_MATCH",
                                        "item_id": item.id,
                                        "variant_sku": variant.variant_sku if variant else clean_sku,
                                        "barcode": entry_val,
                                        "message": "Updated pricing for existing item match",
                                        "warnings": commit_row_warnings.get(index - 1, []),
                                    })
                                    skipped_row_from_barcode = True
                                    break
                                else:
                                    if existing_bc.variant_id != variant.id:
                                        raise _SkipRowSavepoint({
                                            "row_number": row.get("rowNumber", index),
                                            "status": "SKIPPED_EXISTING_MATCH",
                                            "item_id": existing_bc.item_id,
                                            "variant_id": existing_bc.variant_id,
                                            "barcode": entry_val,
                                            "message": "Skipped existing item match",
                                            "warnings": commit_row_warnings.get(index - 1, []),
                                        })
                                    matched_existing_bcs.append(existing_bc)
                                    continue
                            else:
                                tax_inc = _text(row, "tax_inclusive_yn", "TAX_INCLUSIVE_YN").upper() == "Y" if _text(row, "tax_inclusive_yn", "TAX_INCLUSIVE_YN") else None
                                existing_primary_bc = (await db.execute(
                                    select(ItemBarcode).where(
                                        ItemBarcode.company_id == company_id,
                                        ItemBarcode.variant_id == variant.id,
                                        ItemBarcode.is_primary.is_(True),
                                        ItemBarcode.is_deleted.is_(False),
                                    )
                                )).scalars().first()
                                is_primary_flag = False if existing_primary_bc else True
                                try:
                                    created_bc_obj = await BarcodeClassificationService.validate_and_create_barcode(
                                        db,
                                        company_id=company_id,
                                        branch_id=eff_valid_branch,
                                        item_id=item.id,
                                        variant_id=variant.id,
                                        barcode=entry_val,
                                        classification_raw=bc_entry.get("classification_code") or "UNREGISTERED",
                                        barcode_purpose="RETAIL",
                                        is_primary=is_primary_flag,
                                        is_tax_inclusive=tax_inc,
                                        source="GS1_IMPORT" if (bc_entry.get("classification_code") == "GS1") else "MANUAL",
                                        encoding_standard="GS1" if (bc_entry.get("classification_code") == "GS1") else None,
                                        default_classification="UNREGISTERED",
                                    )
                                    await db.flush()
                                    added_any_barcode = True
                                    if created_bc_obj.is_primary:
                                        primary_assigned_barcode = created_bc_obj.barcode
                                    else:
                                        extra_secondary_barcodes.append(created_bc_obj.barcode)
                                except ValueError as bc_val_err:
                                    raise HTTPException(
                                        status_code=422,
                                        detail={"row_number": row.get("rowNumber", index), "message": str(bc_val_err)},
                                    )
                        if skipped_row_from_barcode:
                            continue
                        if not added_any_barcode and matched_existing_bcs:
                            first_match = matched_existing_bcs[0]
                            raise _SkipRowSavepoint({
                                "row_number": row.get("rowNumber", index),
                                "status": "SKIPPED_EXISTING_MATCH",
                                "item_id": first_match.item_id,
                                "variant_id": first_match.variant_id,
                                "barcode": first_match.barcode,
                                "message": "Skipped existing item match",
                                "warnings": commit_row_warnings.get(index - 1, []),
                            })

                        # 3b. Synchronize variant to products table (Requirement 8)
                        if variant:
                            eff_branch = getattr(item, "branch_id", None) or eff_valid_branch
                            if eff_branch:
                                br_match = (await db.execute(
                                    select(Branch.id).where(Branch.id == eff_branch, Branch.is_deleted.is_(False))
                                )).scalars().first()
                                if not br_match:
                                    eff_branch = None
                            lookup_conditions = [
                                and_(Product.item_id == item.id, Product.item_variant_id == variant.id),
                                Product.sku == variant.variant_sku,
                                Product.code == variant.variant_sku,
                            ]
                            if clean_barcode:
                                lookup_conditions.append(Product.barcode == clean_barcode)

                            p_stmt = select(Product).where(
                                Product.company_id == company_id,
                                or_(*lookup_conditions),
                                Product.is_deleted.is_(False),
                            )
                            prod_obj = (await db.execute(p_stmt)).scalars().first()
                            sec_bc = extra_secondary_barcodes
                            if not prod_obj:
                                target_barcode = primary_assigned_barcode if primary_assigned_barcode else None
                                if target_barcode:
                                    bc_collision = (await db.execute(
                                        select(Product.id).where(
                                            Product.company_id == company_id,
                                            Product.barcode == target_barcode,
                                            Product.is_deleted.is_(False),
                                        )
                                    )).scalars().first()
                                    if bc_collision:
                                        target_barcode = None

                                prod_obj = Product(
                                    id=f"prod_{uuid.uuid4().hex[:12]}",
                                    uuid=str(uuid.uuid4()),
                                    company_id=company_id,
                                    branch_id=eff_branch,
                                    code=variant.variant_sku,
                                    sku=variant.variant_sku,
                                    name=variant.variant_name or item.item_name,
                                    style_code=item.style_code or item.item_code,
                                    brand=item.brand,
                                    category=item.category or "Footwear",
                                    category_code=item.category_code,
                                    color=variant.color or (variant.attributes_json or {}).get("color"),
                                    size=variant.size or (variant.attributes_json or {}).get("size"),
                                    vendor_code=item.vendor_code,
                                    item_id=item.id,
                                    item_variant_id=variant.id,
                                    mrp=variant.mrp or item.mrp or Decimal("0.00"),
                                    price=variant.selling_price or item.selling_price or Decimal("0.00"),
                                    cost_price=variant.cost_price or item.cost_price or Decimal("0.00"),
                                    buying_price=item.buying_price,
                                    gst_percentage=item.tax_rate,
                                    hsn_code=variant.hsn_code or item.hsn_code,
                                    barcode=target_barcode,
                                    secondary_barcodes=sec_bc,
                                    attributes=variant.attributes_json or item.attributes_json or {},
                                    is_active=True,
                                    is_deleted=False
                                )
                                db.add(prod_obj)
                            else:
                                prod_obj.item_id = item.id
                                prod_obj.item_variant_id = variant.id
                                if clean_barcode and not prod_obj.barcode:
                                    bc_collision = (await db.execute(
                                        select(Product.id).where(
                                            Product.company_id == company_id,
                                            Product.barcode == clean_barcode,
                                            Product.id != prod_obj.id,
                                            Product.is_deleted.is_(False),
                                        )
                                    )).scalars().first()
                                    if not bc_collision:
                                        prod_obj.barcode = clean_barcode
                                if sec_bc and not prod_obj.secondary_barcodes:
                                    prod_obj.secondary_barcodes = sec_bc
                                if variant.mrp:
                                    prod_obj.mrp = variant.mrp
                                if variant.selling_price:
                                    prod_obj.price = variant.selling_price
                                if variant.cost_price:
                                    prod_obj.cost_price = variant.cost_price
                                if variant.tax_rate is not None and (prod_obj.gst_percentage is None or prod_obj.gst_percentage == Decimal("0")):
                                    prod_obj.gst_percentage = variant.tax_rate

                        # 4. Warehouse Location
                        wh_code = _text(row, "warehouse_code", "WAREHOUSE_CODE", "warehouse_id")
                        reorder = row.get("reorder_level", row.get("REORDER_LEVEL"))
                        if wh_code and reorder is not None and (item.id, wh_code) not in created_wh_locations:
                            created_wh_locations.add((item.id, wh_code))
                            try:
                                loc_stmt = select(ItemWarehouseLocation).where(
                                    ItemWarehouseLocation.item_id == item.id,
                                    ItemWarehouseLocation.is_deleted.is_(False),
                                )
                                existing_locs = list((await db.execute(loc_stmt)).scalars().all())
                                target_loc = next((loc for loc in existing_locs if loc.warehouse_id == wh_code), None)
                                if target_loc:
                                    target_loc.min_reorder_level = Decimal(str(reorder))
                                else:
                                    # Update default placeholder location (e.g. auto-seeded by DB trigger with 0 reorder)
                                    placeholder_loc = next(
                                        (loc for loc in existing_locs if float(loc.min_reorder_level or 0) == 0.0),
                                        None
                                    )
                                    if placeholder_loc:
                                        placeholder_loc.warehouse_id = wh_code
                                        placeholder_loc.min_reorder_level = Decimal(str(reorder))
                                    else:
                                        db.add(ItemWarehouseLocation(
                                            id=f"loc_{uuid.uuid4().hex[:12]}",
                                            company_id=company_id,
                                            item_id=item.id,
                                            warehouse_id=wh_code,
                                            min_reorder_level=Decimal(str(reorder)),
                                        ))
                            except Exception:
                                pass

                        # 5. Authoritative Pricing Domain: Route pricing to PriceBookEntry (SSOT) + items baseline fallback
                        effective_price_mode = (request.price_mode or "DO_NOT_CREATE").upper().strip()
                        if effective_price_mode in ("CREATE_AS_DRAFT", "CREATE_LIVE_RETAIL"):
                            pb_id = request.price_book_id
                            if not pb_id:
                                pb_stmt = select(PriceBook).where(
                                    PriceBook.company_id == company_id,
                                    PriceBook.is_default.is_(True),
                                    PriceBook.is_deleted.is_(False),
                                )
                                default_pb = (await db.execute(pb_stmt)).scalars().first()
                                if not default_pb:
                                    default_pb = PriceBook(
                                        id=f"pb_{uuid.uuid4().hex[:12]}",
                                        company_id=company_id,
                                        name="Default Retail Price Book",
                                        code=f"PB-RETAIL-{company_id}",
                                        currency="INR",
                                        is_default=True,
                                        status="ACTIVE" if effective_price_mode == "CREATE_LIVE_RETAIL" else "DRAFT",
                                    )
                                    db.add(default_pb)
                                    await db.flush()
                                pb_id = default_pb.id

                            # 5a. Variant-level PriceBookEntry
                            if variant:
                                pbe_stmt = select(PriceBookEntry).where(
                                    PriceBookEntry.price_book_id == pb_id,
                                    PriceBookEntry.item_id == item.id,
                                    PriceBookEntry.variant_id == variant.id,
                                    PriceBookEntry.min_quantity == Decimal("1.0000"),
                                    PriceBookEntry.is_deleted.is_(False),
                                )
                                existing_pbe = (await db.execute(pbe_stmt)).scalars().first()
                                if existing_pbe:
                                    existing_pbe.selling_price = Decimal(str(row_selling))
                                    existing_pbe.mrp = Decimal(str(row_mrp))
                                    if row_cost > 0:
                                        existing_pbe.cost_price = Decimal(str(row_cost))
                                else:
                                    db.add(PriceBookEntry(
                                        id=f"pbe_{uuid.uuid4().hex[:12]}",
                                        company_id=company_id,
                                        price_book_id=pb_id,
                                        item_id=item.id,
                                        variant_id=variant.id,
                                        min_quantity=Decimal("1.0000"),
                                        selling_price=Decimal(str(row_selling)),
                                        mrp=Decimal(str(row_mrp)),
                                        cost_price=Decimal(str(row_cost)) if row_cost > 0 else None,
                                    ))
                            else:
                                # 5b. Item-level PriceBookEntry (when no variant exists)
                                item_pbe_stmt = select(PriceBookEntry).where(
                                    PriceBookEntry.price_book_id == pb_id,
                                    PriceBookEntry.item_id == item.id,
                                    PriceBookEntry.variant_id.is_(None),
                                    PriceBookEntry.min_quantity == Decimal("1.0000"),
                                    PriceBookEntry.is_deleted.is_(False),
                                )
                                existing_item_pbe = (await db.execute(item_pbe_stmt)).scalars().first()
                                if existing_item_pbe:
                                    existing_item_pbe.selling_price = Decimal(str(row_selling))
                                    existing_item_pbe.mrp = Decimal(str(row_mrp))
                                    if row_cost > 0:
                                        existing_item_pbe.cost_price = Decimal(str(row_cost))
                                else:
                                    db.add(PriceBookEntry(
                                        id=f"pbe_{uuid.uuid4().hex[:12]}",
                                        company_id=company_id,
                                        price_book_id=pb_id,
                                        item_id=item.id,
                                        variant_id=None,
                                        min_quantity=Decimal("1.0000"),
                                        selling_price=Decimal(str(row_selling)),
                                        mrp=Decimal(str(row_mrp)),
                                        cost_price=Decimal(str(row_cost)) if row_cost > 0 else None,
                                    ))

                        created_styles_map[style_code] = item
                        # 5c. Documented legacy baseline fallback write on Item
                        if row_mrp > 0:
                            item.mrp = Decimal(str(row_mrp))
                        if row_selling > 0:
                            item.selling_price = Decimal(str(row_selling))
                        if row_cost > 0:
                            item.cost_price = Decimal(str(row_cost))

                        results.append({
                            "row_number": row.get("rowNumber", index),
                            "status": "CREATED",
                            "item_id": item.id,
                            "item_code": item.item_code,
                            "item_status": item.status,
                            "variant_sku": variant.variant_sku,
                            "barcode": clean_barcode,
                            "warnings": commit_row_warnings.get(index - 1, []),
                        })
                except _SkipRowSavepoint as skip_exc:
                    results.append(skip_exc.payload_dict)
                except HTTPException as row_http_err:
                    if commit_strategy == "STRICT":
                        raise
                    msg = (
                        row_http_err.detail.get("message")
                        if isinstance(row_http_err.detail, dict)
                        else str(row_http_err.detail)
                    )
                    results.append({
                        "row_number": row_num,
                        "status": "FAILED_VALIDATION",
                        "message": msg,
                    })
                except ValueError as row_val_err:
                    if commit_strategy == "STRICT":
                        raise HTTPException(
                            status_code=422,
                            detail={"row_number": row_num, "message": str(row_val_err)},
                        ) from row_val_err
                    results.append({
                        "row_number": row_num,
                        "status": "FAILED_VALIDATION",
                        "message": str(row_val_err),
                    })
                except IntegrityError as row_int_err:
                    err_text = str(getattr(row_int_err, "orig", row_int_err))
                    if "uq_barcodes_one_active_gs1_per_variant" in err_text:
                        friendly_msg = "Only one active GS1 barcode can be assigned per SKU/variant."
                    elif "uq_barcodes_company_barcode_upper" in err_text or "uq_barcodes_company_barcode" in err_text:
                        friendly_msg = "Duplicate barcode conflict detected for this company."
                    else:
                        friendly_msg = "Row violated a catalog uniqueness constraint."
                    if commit_strategy == "STRICT":
                        raise HTTPException(
                            status_code=409,
                            detail={"row_number": row_num, "message": friendly_msg},
                        ) from row_int_err
                    results.append({
                        "row_number": row_num,
                        "status": "FAILED_VALIDATION",
                        "message": friendly_msg,
                    })
            elif target == "PRICE_BOOK":
                entry = await PricingEngine.add_price_book_entry(
                    session=db,
                    company_id=company_id,
                    price_book_id=request.price_book_id,
                    req=resolved["request"],
                    created_by=user_id,
                    commit=False,
                )
                results.append({"row_number": resolved["row"].get("rowNumber"), "status": "COMMITTED", "entry_id": entry.id, "item_id": entry.item_id})
            elif target == "STOCK_ADJUSTMENT":
                row = resolved["row"]
                movement_type = str(row.get("movement_type", row.get("movementType", "ADJUSTMENT_IN"))).upper()
                if movement_type not in {"ADJUSTMENT_IN", "ADJUSTMENT_OUT"}:
                    raise HTTPException(status_code=422, detail=f"Invalid stock adjustment movement type: {movement_type}")
                movement = await StockAccountingBoundaryService.record_stock_movement(
                    session=db,
                    company_id=company_id,
                    req=StockMovementRecordRequest(
                        product_id=resolved["product"].id,
                        item_id=resolved["match"].get("item_id"),
                        variant_id=resolved["match"].get("variant_id"),
                        quantity=float(resolved["quantity"]),
                        movement_type=movement_type,
                        reference_doc_type="UNIVERSAL_IMPORT",
                        reference_doc_id=request.idempotency_key,
                        warehouse_id=request.warehouse_id,
                        batch=row.get("batch_no", row.get("batch")),
                        unit_cost=float(row.get("costPrice", 0) or 0),
                        remarks=request.reason,
                        source_module="UNIVERSAL_IMPORT",
                    ),
                    user_id=user_id,
                    commit=False,
                )
                results.append({"row_number": row.get("rowNumber"), "status": "ADJUSTED", "movement_id": movement.id, "product_id": resolved["product"].id})
            elif target == "SALES_RETURN":
                return_items.append(SalesReturnItemCreate(
                    product_id=resolved["product"].id,
                    item_id=resolved["match"].get("item_id"),
                    code=resolved["product"].code,
                    name=resolved["product"].name,
                    quantity=resolved["quantity"],
                    price=0,
                    total_amount=0,
                ))
            elif target == "LABEL_PRINT":
                row = resolved["row"]
                match = resolved["match"]
                results.append({
                    "row_number": row.get("rowNumber"),
                    "status": "PRINT_READY",
                    "item_id": match.get("item_id"),
                    "variant_id": match.get("variant_id"),
                    "barcode": match.get("barcode") or row.get("barcode"),
                    "item_name": match.get("item_name"),
                    "quantity": resolved["quantity"],
                    "mrp": row.get("mrp", match.get("mrp")),
                    "selling_price": row.get("sellingPrice", row.get("price", match.get("selling_price"))),
                })
            else:
                row = resolved["row"]
                purchase_items.append(PurchaseReceiptItemCreate(
                    product_id=resolved["product"].id,
                    item_id=resolved["match"].get("item_id"),
                    code=resolved["product"].code,
                    name=resolved["product"].name,
                    batch_no=row.get("batch_no", row.get("batch")),
                    mrp=float(row.get("mrp")) if row.get("mrp") is not None else None,
                    quantity_received=resolved["quantity"],
                    cost_price=resolved["cost_price"],
                    gst_rate=row.get("gst_rate", row.get("gst", 18)),
                ))

        if target == "PURCHASE_INWARD":
            receipt = await PurchaseService(db, tenant).create_purchase_receipt(PurchaseReceiptCreate(
                id=f"imp-grn-{payload_hash[:12]}",
                receipt_no=request.receipt_no or f"GRN-IMP-{payload_hash[:10].upper()}",
                supplier_id=request.supplier_id,
                warehouse_id=request.warehouse_id,
                notes="Universal Import Purchase Inward",
                items=purchase_items,
            ))
            results = [
                {"row_number": row.get("rowNumber"), "status": "RECEIVED", "receipt_id": receipt.id, "product_id": item.product_id}
                for row, item in zip(request.rows, purchase_items)
            ]
        if target == "SALES_RETURN":
            sales_return = await SalesService(db, tenant, control_db=control_db).create_sales_return(
                SalesReturnCreate(
                    id=f"imp-ret-{payload_hash[:12]}",
                    return_no=request.return_no,
                    original_invoice_id=request.original_invoice_id,
                    reason=request.reason,
                    items=return_items,
                ),
                idempotency_key=request.idempotency_key,
            )
            results = [
                {"row_number": item["row"].get("rowNumber"), "status": "RETURNED", "return_id": sales_return.id, "product_id": item["product"].id}
                for item in resolved_rows
            ]

        audit = ComplianceImmutableAuditLog(
            id=f"uil_{payload_hash[:16]}",
            company_id=company_id,
            event_type="UNIVERSAL_IMPORT_COMMIT",
            entity_name="price_book_entries" if target == "PRICE_BOOK" else "items" if target == "ITEM_MASTER" else "purchase_receipts" if target == "PURCHASE_INWARD" else "stock_movements",
            entity_id=request.idempotency_key,
            actor_user_id=user_id,
            before_state_json=None,
            after_state_json=json.dumps({"target": target, "price_book_id": request.price_book_id, "row_count": len(results)}),
            action_summary=f"Committed {len(results)} Price Book import rows",
            payload_hash=payload_hash,
        )
        db.add(audit)
        await db.commit()
    except HTTPException:
        await db.rollback()
        raise
    except Exception as error:
        await db.rollback()
        raise HTTPException(status_code=500, detail=f"Universal import rolled back: {error}") from error
    saved_count = sum(1 for r in results if r.get("status") in ("CREATED", "COMMITTED", "UPDATED_EXISTING_MATCH", "RECEIVED", "ADJUSTED", "PRINT_READY"))
    skipped_count = sum(1 for r in results if r.get("status") == "SKIPPED_EXISTING_MATCH")
    updated_count = sum(1 for r in results if r.get("status") == "UPDATED_EXISTING_MATCH")
    failed_count = sum(1 for r in results if r.get("status") in ("FAILED", "FAILED_VALIDATION", "ERROR"))
    return {
        "success": True,
        "idempotent_replay": False,
        "idempotency_key": request.idempotency_key,
        "results": results,
        "saved": saved_count,
        "created": sum(1 for r in results if r.get("status") == "CREATED"),
        "updated": updated_count,
        "skipped": skipped_count,
        "failed": failed_count,
        "warnings": commit_all_warnings if target == "ITEM_MASTER" else [],
    }


@router.get("/templates/item-master.xlsx", summary="Download dynamic Item Master template pre-populated with live database masters")
async def download_item_master_template(
    company_id: Optional[str] = Query("COMP-001"),
    warehouse_id: Optional[str] = Query(None),
    layout: str = Query("legacy", description="legacy (Standard v2.2) or modern (3col/1col barcode classification)"),
    barcode_mode: str = Query("3col", description="3col (GS1/Unregistered/EAN) or 1col (Barcode + Classification dropdown)"),
    db: AsyncSession = Depends(get_company_db),
    _current_user: Any = Depends(get_current_user),
):
    """
    Generate and stream an Item Master Excel workbook (.xlsx):
    - Legacy layout (default for backward-compatible v2.2 callers): `Item Master Template` + `Validation Lists`.
    - Modern layout (`layout=modern`): clean variant + SKU + explicit GS1/Unregistered/EAN (or 1-col dropdown) columns,
      frozen headers, 2 realistic sample rows, and a live `Barcode_Lookup_Reference` sheet.
    """
    effective_company = company_id if isinstance(company_id, str) and company_id.strip() else "COMP-001"
    raw_layout = layout if isinstance(layout, str) else "legacy"
    raw_barcode_mode = barcode_mode if isinstance(barcode_mode, str) else "3col"
    if raw_layout.strip().lower() == "modern":
        from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
        from openpyxl.utils import get_column_letter
        from openpyxl.worksheet.datavalidation import DataValidation

        classifications = await BarcodeClassificationService.list_classifications(
            db, company_id=effective_company, active_only=True
        )
        mode_norm = "1col" if raw_barcode_mode.strip().lower() == "1col" else "3col"
        wb = openpyxl.Workbook()
        ws = wb.active
        ws.title = "Item_Master_Import"
        ws.freeze_panes = "A2"

        if mode_norm == "1col":
            headers = [
                "Style / Article Code", "Item Name", "Brand", "Category", "Color", "Size",
                "SKU", "Barcode", "Barcode Classification", "MRP", "Cost Price", "Sale Price", "HSN", "GST %",
            ]
            col_widths = [20, 24, 14, 14, 12, 10, 20, 18, 22, 12, 12, 12, 12, 10]
            sample_rows = [
                ["ART-1001", "Classic Leather Derby", "Apex", "Footwear", "Black", "42", "ART-1001-BLK-42", "8901234567890", "GS1", 2999, 1200, 2499, "6403", 18],
                ["ART-1001", "Classic Leather Derby", "Apex", "Footwear", "Black", "43", "ART-1001-BLK-43", "INT-1003", "UNREGISTERED", 2999, 1200, 2499, "6403", 18],
            ]
        else:
            headers = [
                "Style / Article Code", "Item Name", "Brand", "Category", "Color", "Size",
                "SKU", "GS1", "Unregistered", "EAN", "MRP", "Cost Price", "Sale Price", "HSN", "GST %",
            ]
            col_widths = [20, 24, 14, 14, 12, 10, 20, 18, 22, 18, 12, 12, 12, 12, 10]
            sample_rows = [
                ["ART-1001", "Classic Leather Derby", "Apex", "Footwear", "Black", "42", "ART-1001-BLK-42", "8901234567890", "INT-1001,INT-1002", "4006381333931", 2999, 1200, 2499, "6403", 18],
                ["ART-1001", "Classic Leather Derby", "Apex", "Footwear", "Black", "43", "ART-1001-BLK-43", "", "INT-1003", "", 2999, 1200, 2499, "6403", 18],
            ]

        header_fill = PatternFill(start_color="003D9B", end_color="003D9B", fill_type="solid")
        header_font = Font(name="Calibri", size=11, bold=True, color="FFFFFF")
        thin_side = Side(style="thin", color="D1D5DB")
        cell_border = Border(left=thin_side, right=thin_side, top=thin_side, bottom=thin_side)

        ws.append(headers)
        ws.row_dimensions[1].height = 26
        for c_idx in range(1, len(headers) + 1):
            c = ws.cell(row=1, column=c_idx)
            c.fill = header_fill
            c.font = header_font
            c.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
            c.border = cell_border
            ws.column_dimensions[get_column_letter(c_idx)].width = col_widths[c_idx - 1]

        for r_idx, row_vals in enumerate(sample_rows, start=2):
            ws.append(row_vals)
            ws.row_dimensions[r_idx].height = 20
            for c_idx, val in enumerate(row_vals, start=1):
                c = ws.cell(row=r_idx, column=c_idx)
                c.border = cell_border
                if isinstance(val, str):
                    c.number_format = "@"
                    c.alignment = Alignment(horizontal="left", vertical="center")
                else:
                    c.alignment = Alignment(horizontal="right", vertical="center")

        ref_ws = wb.create_sheet(title="Barcode_Lookup_Reference")
        ref_ws.freeze_panes = "A2"
        ref_headers = ["Code", "Name", "Multiple_Per_Variant", "Allowed_In_Sizewise_PO", "Description"]
        ref_ws.append(ref_headers)
        ref_ws.row_dimensions[1].height = 24
        ref_widths = [20, 32, 22, 22, 56]
        for c_idx in range(1, len(ref_headers) + 1):
            c = ref_ws.cell(row=1, column=c_idx)
            c.fill = header_fill
            c.font = header_font
            c.alignment = Alignment(horizontal="center", vertical="center")
            c.border = cell_border
            ref_ws.column_dimensions[get_column_letter(c_idx)].width = ref_widths[c_idx - 1]

        for opt in classifications:
            meta = opt.get("data") or {}
            code = str(opt.get("code") or "").upper()
            allow_multi = meta.get("allow_multiple_per_variant")
            if allow_multi is None:
                allow_multi = code != "GS1"
            allow_po = meta.get("allow_in_sizewise_po")
            if allow_po is None:
                allow_po = code == "GS1"
            ref_ws.append([
                code,
                str(opt.get("name") or code),
                "YES" if allow_multi else "NO (Max 1 Active)",
                "YES" if allow_po else "NO",
                str(meta.get("description") or ""),
            ])

        instr_start = len(classifications) + 3
        ref_ws.cell(row=instr_start, column=1, value="Import Rule").font = Font(bold=True, color="003D9B")
        ref_ws.cell(row=instr_start, column=2, value="Guidance").font = Font(bold=True, color="003D9B")
        for idx, (rule_lbl, rule_desc) in enumerate(
            [
                ("Direct Classification Columns", "Paste barcodes directly under GS1, Unregistered, or EAN (header and classification names are case-insensitive)."),
                ("Multiple Barcodes Per SKU", "Add multiple Unregistered or EAN barcodes on separate rows or comma-separated inside Unregistered / EAN (max 1 active GS1 per SKU)."),
                ("Blank GS1 Allowed", "Leave GS1 blank if the item does not have a verified GS1 barcode yet; buyer GS1 barcodes can be assigned later at GRN."),
            ],
            start=1,
        ):
            ref_ws.cell(row=instr_start + idx, column=1, value=rule_lbl)
            ref_ws.cell(row=instr_start + idx, column=2, value=rule_desc)

        if mode_norm == "1col" and classifications:
            cls_col_letter = get_column_letter(headers.index("Barcode Classification") + 1)
            dv = DataValidation(
                type="list",
                formula1=f"=Barcode_Lookup_Reference!$A$2:$A${len(classifications) + 1}",
                allow_blank=True,
            )
            ws.add_data_validation(dv)
            dv.add(f"{cls_col_letter}2:{cls_col_letter}500")

        buffer = BytesIO()
        wb.save(buffer)
        buffer.seek(0)
        suffix = "1Col" if mode_norm == "1col" else "3Col"
        filename = f"SMRITI_Item_Master_Template_{suffix}_{effective_company}.xlsx"
        return StreamingResponse(
            buffer,
            media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            headers={"Content-Disposition": f'attachment; filename="{filename}"'},
        )

    # 1. Fetch live warehouses
    wh_stmt = select(Warehouse.code).where(
        Warehouse.company_id == effective_company,
        Warehouse.is_deleted == False
    ).order_by(Warehouse.code)
    wh_codes = [r[0] for r in (await db.execute(wh_stmt)).all() if r[0]]
    if "WH-MAIN" in wh_codes:
        wh_codes.remove("WH-MAIN")
        wh_codes.insert(0, "WH-MAIN")

    # 2. Fetch live brands
    brand_stmt = select(Item.brand).where(
        Item.company_id == effective_company,
        Item.brand.isnot(None),
        Item.is_deleted == False
    ).distinct().order_by(Item.brand)
    brand_names = [r[0] for r in (await db.execute(brand_stmt)).all() if r[0]]

    # 3. Fetch live departments
    dept_stmt = select(Item.department).where(
        Item.company_id == effective_company,
        Item.department.isnot(None),
        Item.is_deleted == False
    ).distinct().order_by(Item.department)
    dept_names = [r[0] for r in (await db.execute(dept_stmt)).all() if r[0]]

    # 4. Fetch live categories
    cat_stmt = select(Item.category).where(
        Item.company_id == effective_company,
        Item.category.isnot(None),
        Item.is_deleted == False
    ).distinct().order_by(Item.category)
    cat_names = [r[0] for r in (await db.execute(cat_stmt)).all() if r[0]]

    # Load canonical template base
    template_path = Path("assets/Itemmasters/SMRITI_Item_Master_Creation_Standard_v2.2.xlsx")
    if not template_path.exists():
        template_path = Path(__file__).resolve().parents[4] / "assets" / "Itemmasters" / "SMRITI_Item_Master_Creation_Standard_v2.2.xlsx"
    if not template_path.exists():
        template_path = Path(__file__).resolve().parent.parent.parent.parent / "assets" / "Itemmasters" / "SMRITI_Item_Master_Creation_Standard_v2.2.xlsx"

    wb = openpyxl.load_workbook(template_path)
    if "Validation Lists" in wb.sheetnames:
        vl_ws = wb["Validation Lists"]
        # Update warehouses in column S (Col 19)
        if wh_codes:
            for idx, w in enumerate(wh_codes, start=2):
                vl_ws.cell(row=idx, column=19, value=w)
            if "List_WAREHOUSE_CODE" in wb.defined_names:
                wb.defined_names["List_WAREHOUSE_CODE"].attr_text = f"'Validation Lists'!$S$2:$S${len(wh_codes)+1}"

        # Update brands in column B (Col 2)
        if brand_names:
            for idx, b in enumerate(brand_names, start=2):
                vl_ws.cell(row=idx, column=2, value=b)
            if "List_BRAND_NAME" in wb.defined_names:
                wb.defined_names["List_BRAND_NAME"].attr_text = f"'Validation Lists'!$B$2:$B${len(brand_names)+1}"

        # Update departments in column F (Col 6)
        if dept_names:
            for idx, d in enumerate(dept_names, start=2):
                vl_ws.cell(row=idx, column=6, value=d)
            if "List_MERCHANDISE_DEPARTMENT" in wb.defined_names:
                wb.defined_names["List_MERCHANDISE_DEPARTMENT"].attr_text = f"'Validation Lists'!$F$2:$F${len(dept_names)+1}"

        # Update categories in column G (Col 7)
        if cat_names:
            for idx, c in enumerate(cat_names, start=2):
                vl_ws.cell(row=idx, column=7, value=c)
            if "List_MERCHANDISE_CATEGORY" in wb.defined_names:
                wb.defined_names["List_MERCHANDISE_CATEGORY"].attr_text = f"'Validation Lists'!$G$2:$G${len(cat_names)+1}"

    # If warehouse_id was selected, prefill sample row 5
    if warehouse_id and "Item Master Template" in wb.sheetnames:
        it_ws = wb["Item Master Template"]
        it_ws.cell(row=5, column=28, value=warehouse_id.strip().upper())

    buffer = BytesIO()
    wb.save(buffer)
    buffer.seek(0)

    filename = f"SMRITI_Item_Master_Standard_v2.2_{effective_company}.xlsx"
    return StreamingResponse(
        buffer,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'}
    )


@router.post(
    "/parse-spreadsheet",
    summary="Parse uploaded .xlsx workbook first sheet into TSV rows",
    dependencies=[
        Depends(
            require_role(
                UserRole.SYSADMIN,
                UserRole.MANAGER,
                UserRole.INVENTORY_MANAGER,
                UserRole.PURCHASE_EXECUTIVE,
            )
        )
    ],
)
async def parse_uploaded_spreadsheet(
    file: UploadFile = File(...),
    _current_user: Any = Depends(get_current_user),
):
    raw_name = (file.filename or "").lower()
    if not raw_name.endswith((".xlsx", ".xlsm")):
        raise HTTPException(status_code=400, detail="Only .xlsx / .xlsm workbooks are supported.")
    payload = await file.read()
    try:
        wb = openpyxl.load_workbook(BytesIO(payload), read_only=True, data_only=True)
        ws = wb["Item_Master_Import"] if "Item_Master_Import" in wb.sheetnames else wb.active
        tsv_lines: List[str] = []
        headers: List[str] = []
        for idx, row in enumerate(ws.iter_rows(values_only=True)):
            cells = [
                ("" if v is None else str(v).replace("\t", " ").replace("\r", " ").replace("\n", " ").strip())
                for v in row
            ]
            while cells and cells[-1] == "":
                cells.pop()
            if not any(cells):
                continue
            if idx == 0 or not headers:
                headers = cells
            tsv_lines.append("\t".join(cells))
        return {
            "tsv": "\n".join(tsv_lines),
            "headers": headers,
            "row_count": max(0, len(tsv_lines) - 1),
        }
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Unable to parse workbook: {exc}") from exc
