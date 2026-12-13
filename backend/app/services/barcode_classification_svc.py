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
Capability   : smriti_capability(entity="product", capability="product.barcode_classification", role="CANONICAL")
"""

import re
import uuid
from decimal import Decimal
from typing import Any, Dict, List, Optional, Tuple

from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..models.item_master import ItemBarcode
from ..models.master_lookup import MasterType, MasterValue


MASTER_TYPE_CODE = "barcode_classification"

DEFAULT_CLASSIFICATIONS: List[Dict[str, Any]] = [
    {
        "code": "GS1",
        "name": "Registered GS1 Barcode",
        "sort_order": 1,
        "data": {
            "description": "Verified GS1-registered company GTIN barcode",
            "is_gs1_verified": True,
            "allow_in_sizewise_po": True,
            "allow_multiple_per_variant": False,
            "aliases": ["GS1", "GS1_BARCODE", "GS1 REGISTERED", "GS1-REGISTERED", "GS1_GTIN"],
        },
    },
    {
        "code": "UNREGISTERED",
        "name": "Unregistered Barcode",
        "sort_order": 2,
        "data": {
            "description": "Internal or unverified vendor/temporary barcode",
            "is_gs1_verified": False,
            "allow_in_sizewise_po": False,
            "allow_multiple_per_variant": True,
            "aliases": ["UNREGISTERED", "INTERNAL", "UNVERIFIED", "TEMP", "CUSTOM"],
        },
    },
    {
        "code": "EAN",
        "name": "Manufacturer EAN / UPC Barcode",
        "sort_order": 3,
        "data": {
            "description": "Manufacturer retail EAN/UPC barcode without GS1 registry proof",
            "is_gs1_verified": False,
            "allow_in_sizewise_po": False,
            "allow_multiple_per_variant": True,
            "aliases": ["EAN", "EAN13", "EAN-13", "EAN8", "UPC", "UPCA"],
        },
    },
]

_SYNTHETIC_BARCODE_RE = re.compile(r"^(890GEN|ITM-|S\d{12})", re.IGNORECASE)


def is_synthetic_barcode(value: str) -> bool:
    clean = str(value or "").strip()
    if not clean:
        return False
    return bool(_SYNTHETIC_BARCODE_RE.match(clean) or (len(clean) == 36 and "-" in clean))


def split_multi_barcodes(raw_value: Any) -> List[str]:
    if raw_value is None:
        return []
    text_val = str(raw_value).strip()
    if not text_val:
        return []
    parts = [part.strip() for part in re.split(r"[,;\n|]+", text_val) if part and part.strip()]
    deduped: List[str] = []
    seen = set()
    for p in parts:
        key = p.upper()
        if key not in seen:
            seen.add(key)
            deduped.append(p)
    return deduped


def derive_symbology_from_value(barcode_value: str, explicit_symbology: Optional[str] = None) -> str:
    if explicit_symbology and explicit_symbology.strip():
        sym = explicit_symbology.strip().upper()
        if sym not in {"GS1", "UNREGISTERED", "EAN"}:
            return sym
    clean = str(barcode_value or "").strip()
    if clean.isdigit():
        if len(clean) == 13:
            return "EAN13"
        if len(clean) == 8:
            return "EAN8"
        if len(clean) == 12:
            return "UPCA"
        if len(clean) == 14:
            return "ITF14"
    return "CODE128"


class BarcodeClassificationService:
    """Authoritative System Lookup resolver & guard for barcode classifications."""

    @classmethod
    async def ensure_lookup_seeded(
        cls,
        session: AsyncSession,
        company_id: Optional[str] = None,
    ) -> MasterType:
        stmt_mt = select(MasterType).where(func.upper(func.btrim(MasterType.code)) == "BARCODE_CLASSIFICATION")
        master_type = (await session.execute(stmt_mt)).scalars().first()
        if not master_type:
            master_type = MasterType(
                id=uuid.uuid4(),
                code=MASTER_TYPE_CODE,
                label="Barcode Classification",
                field_schema={
                    "type": "object",
                    "properties": {
                        "description": {"type": "string"},
                        "is_gs1_verified": {"type": "boolean"},
                        "allow_in_sizewise_po": {"type": "boolean"},
                        "allow_multiple_per_variant": {"type": "boolean"},
                        "aliases": {"type": "array"},
                    },
                },
                ui_schema={"badgeField": "code"},
                used_in_modules=["ITEM_MASTER", "BARCODE_REGISTRY", "PURCHASE"],
                version=1,
                evidence_level="A",
                created_by="SYSTEM",
            )
            session.add(master_type)
            await session.flush()

        existing_vals = (
            await session.execute(
                select(MasterValue).where(
                    MasterValue.master_type_id == master_type.id,
                    or_(MasterValue.company_id == company_id, MasterValue.company_id.is_(None)),
                    or_(MasterValue.is_deleted.is_(False), MasterValue.is_deleted.is_(None)),
                )
            )
        ).scalars().all()
        existing_codes = {str(v.code or "").strip().upper() for v in existing_vals}

        added = False
        for entry in DEFAULT_CLASSIFICATIONS:
            if entry["code"] not in existing_codes:
                session.add(
                    MasterValue(
                        id=uuid.uuid4(),
                        master_type_id=master_type.id,
                        company_id=None,
                        branch_id=None,
                        code=entry["code"],
                        name=entry["name"],
                        data=dict(entry["data"]),
                        active=True,
                        sort_order=entry["sort_order"],
                        is_deleted=False,
                    )
                )
                added = True
        if added:
            await session.flush()
        return master_type

    @classmethod
    async def list_classifications(
        cls,
        session: AsyncSession,
        company_id: Optional[str] = None,
        active_only: bool = True,
    ) -> List[Dict[str, Any]]:
        master_type = await cls.ensure_lookup_seeded(session, company_id=company_id)
        stmt = (
            select(MasterValue)
            .where(
                MasterValue.master_type_id == master_type.id,
                or_(MasterValue.company_id == company_id, MasterValue.company_id.is_(None))
                if company_id
                else MasterValue.company_id.is_(None),
                or_(MasterValue.is_deleted.is_(False), MasterValue.is_deleted.is_(None)),
            )
            .order_by(MasterValue.sort_order.asc(), MasterValue.code.asc())
        )
        if active_only:
            stmt = stmt.where(MasterValue.active.is_(True))
        rows = (await session.execute(stmt)).scalars().all()
        return [
            {
                "id": str(row.id),
                "code": str(row.code or "").strip().upper(),
                "name": row.name,
                "data": row.data or {},
                "active": bool(row.active),
            }
            for row in rows
        ]

    @classmethod
    async def resolve_classification(
        cls,
        session: AsyncSession,
        raw_value: Optional[str],
        *,
        company_id: Optional[str] = None,
        default_if_empty: Optional[str] = "UNREGISTERED",
    ) -> Tuple[str, Optional[uuid.UUID], Dict[str, Any]]:
        entries = await cls.list_classifications(session, company_id=company_id, active_only=True)
        token = str(raw_value or "").strip().upper()
        if not token:
            if default_if_empty is None:
                raise ValueError("Barcode classification is required (allowed: GS1, UNREGISTERED, EAN).")
            token = default_if_empty.strip().upper()

        for entry in entries:
            if entry["code"] == token:
                return entry["code"], uuid.UUID(entry["id"]), entry.get("data") or {}
            name_upper = str(entry.get("name") or "").strip().upper()
            if name_upper == token:
                return entry["code"], uuid.UUID(entry["id"]), entry.get("data") or {}

        for entry in entries:
            aliases = entry.get("data", {}).get("aliases") or []
            if any(str(a).strip().upper() == token for a in aliases):
                return entry["code"], uuid.UUID(entry["id"]), entry.get("data") or {}

        allowed_codes = ", ".join(e["code"] for e in entries)
        raise ValueError(
            f"Unsupported barcode classification '{raw_value}'. Must match System Lookup barcode_classification ({allowed_codes})."
        )

    @classmethod
    async def extract_import_entries(
        cls,
        session: AsyncSession,
        row: Dict[str, Any],
        *,
        company_id: Optional[str] = None,
    ) -> List[Dict[str, Any]]:
        """
        Parses both Excel/copy-paste layouts into normalized barcode entries:
          1. 3-column layout: GS1 / Unregistered / EAN columns (with comma-separated multi-values for UNREGISTERED/EAN)
          2. 1-column + classification layout: Barcode + Barcode_Classification / Classification / Barcode_Type
        """
        def first_non_empty(*keys: str) -> Optional[str]:
            lower_map = {str(k).strip().lower(): v for k, v in row.items()}
            for key in keys:
                val = row.get(key)
                if val is None:
                    val = lower_map.get(key.strip().lower())
                if val is not None and str(val).strip():
                    return str(val).strip()
            return None

        gs1_raw = first_non_empty("gs1", "gs1_barcode", "gs1Barcode", "GS1_Barcode", "GS1 Barcode", "gs1_gtin")
        unreg_raw = first_non_empty(
            "unregistered",
            "unregistered_barcode",
            "unregisteredBarcode",
            "Unregistered_Barcode",
            "Unregistered Barcode",
            "internal_barcode",
        )
        ean_raw = first_non_empty("ean", "ean_barcode", "eanBarcode", "EAN_Barcode", "EAN Barcode")

        extracted: List[Dict[str, Any]] = []
        has_wide_columns = any(v is not None for v in (gs1_raw, unreg_raw, ean_raw))

        if gs1_raw is not None:
            gs1_values = split_multi_barcodes(gs1_raw)
            if len(gs1_values) > 1:
                raise ValueError(
                    "Only one active GS1 barcode can be assigned per variant; remove extra GS1 values in this row."
                )
            for val in gs1_values:
                code, val_id, meta = await cls.resolve_classification(session, "GS1", company_id=company_id)
                extracted.append({"barcode": val, "classification_code": code, "classification_value_id": val_id, "meta": meta})

        if unreg_raw is not None:
            for val in split_multi_barcodes(unreg_raw):
                code, val_id, meta = await cls.resolve_classification(session, "UNREGISTERED", company_id=company_id)
                extracted.append({"barcode": val, "classification_code": code, "classification_value_id": val_id, "meta": meta})

        if ean_raw is not None:
            for val in split_multi_barcodes(ean_raw):
                code, val_id, meta = await cls.resolve_classification(session, "EAN", company_id=company_id)
                extracted.append({"barcode": val, "classification_code": code, "classification_value_id": val_id, "meta": meta})

        # Single-column + dropdown fallback if wide columns weren't exclusively provided, or combined safely
        single_raw = first_non_empty("barcode", "Barcode", "BARCODE_NO", "upc", "ean13")
        explicit_class = first_non_empty(
            "barcode_classification",
            "barcodeClassification",
            "classification_code",
            "classificationCode",
            "classification",
            "barcode_class",
        )
        type_col = first_non_empty("barcode_type", "barcodeType", "Barcode Type")

        if single_raw is not None and (not has_wide_columns or explicit_class is not None):
            chosen_raw_class = explicit_class
            if chosen_raw_class is None and type_col is not None:
                # Only treat type_col as classification if it explicitly resolves cleanly
                try:
                    await cls.resolve_classification(session, type_col, company_id=company_id, default_if_empty=None)
                    chosen_raw_class = type_col
                except ValueError:
                    chosen_raw_class = None

            code, val_id, meta = await cls.resolve_classification(
                session,
                chosen_raw_class,
                company_id=company_id,
                default_if_empty="UNREGISTERED",
            )
            single_values = split_multi_barcodes(single_raw)
            if code == "GS1" and len(single_values) > 1:
                raise ValueError("Only one active GS1 barcode can be assigned per variant.")
            seen_barcodes = {e["barcode"].strip().upper() for e in extracted}
            for val in single_values:
                if val.strip().upper() not in seen_barcodes:
                    seen_barcodes.add(val.strip().upper())
                    extracted.append({
                        "barcode": val,
                        "classification_code": code,
                        "classification_value_id": val_id,
                        "meta": meta,
                    })

        gs1_count = sum(1 for item in extracted if item["classification_code"] == "GS1")
        if gs1_count > 1:
            raise ValueError("Only one active GS1 barcode can be assigned per variant.")

        return extracted

    @classmethod
    async def validate_and_create_barcode(
        cls,
        session: AsyncSession,
        *,
        company_id: str,
        branch_id: Optional[str],
        item_id: Optional[str],
        variant_id: Optional[str],
        barcode: str,
        classification_raw: Optional[str],
        barcode_type: Optional[str] = None,
        barcode_purpose: str = "RETAIL",
        is_primary: bool = False,
        allow_barcode_print: Optional[bool] = None,
        allow_non_gs1_print: Optional[bool] = None,
        is_tax_inclusive: Optional[bool] = True,
        least_saleable_qty: float = 1.0,
        price_book_entry_id: Optional[str] = None,
        source: str = "DOMAIN_API",
        source_reference: Optional[str] = None,
        encoding_standard: Optional[str] = None,
        demote_existing_primary: bool = False,
        default_classification: str = "UNREGISTERED",
    ) -> ItemBarcode:
        clean_bc = str(barcode or "").strip()
        if not clean_bc:
            raise ValueError("Barcode value cannot be empty.")
        if is_synthetic_barcode(clean_bc):
            raise ValueError(
                "Placeholder barcodes are not accepted in Item Master. Enter a real supplier or GS1/EAN/internal barcode."
            )

        class_code, class_val_id, class_meta = await cls.resolve_classification(
            session,
            classification_raw,
            company_id=company_id,
            default_if_empty=default_classification,
        )
        normalized_bc = clean_bc.upper()

        # Case-insensitive company-scoped uniqueness check
        existing_bc = (
            await session.execute(
                select(ItemBarcode).where(
                    ItemBarcode.company_id == company_id,
                    func.upper(func.btrim(ItemBarcode.barcode)) == normalized_bc,
                    ItemBarcode.is_deleted.is_(False),
                )
            )
        ).scalars().first()
        if existing_bc:
            raise ValueError(f"Barcode '{clean_bc}' is already registered in this company.")

        # Enforce at most one active GS1 barcode per variant (or disallow multi if lookup says so)
        allow_multiple = class_meta.get("allow_multiple_per_variant")
        if variant_id and (class_code == "GS1" or allow_multiple is False):
            existing_gs1 = (
                await session.execute(
                    select(ItemBarcode).where(
                        ItemBarcode.company_id == company_id,
                        ItemBarcode.variant_id == variant_id,
                        func.upper(func.btrim(ItemBarcode.classification_code)) == class_code,
                        ItemBarcode.is_active.is_(True),
                        ItemBarcode.is_deleted.is_(False),
                    )
                )
            ).scalars().first()
            if existing_gs1:
                raise ValueError(
                    f"Variant already has an active {class_code} barcode ({existing_gs1.barcode}). "
                    f"Retire or delete the existing {class_code} barcode before adding a new one."
                )

        if is_primary and variant_id:
            prim_rows = (
                await session.execute(
                    select(ItemBarcode).where(
                        ItemBarcode.company_id == company_id,
                        ItemBarcode.variant_id == variant_id,
                        ItemBarcode.is_primary.is_(True),
                        ItemBarcode.is_deleted.is_(False),
                    )
                )
            ).scalars().all()
            if prim_rows:
                if demote_existing_primary:
                    for ep in prim_rows:
                        ep.is_primary = False
                else:
                    raise ValueError(
                        f"Variant already has active primary barcode '{prim_rows[0].barcode}'."
                    )

        resolved_encoding = (
            encoding_standard.strip().upper()
            if encoding_standard and encoding_standard.strip()
            else ("GS1" if class_code == "GS1" else ("NONE" if class_code == "EAN" else "CUSTOM"))
        )
        resolved_source = (
            source.strip().upper()
            if source and source.strip()
            else ("GS1_IMPORT" if class_code == "GS1" else "MANUAL")
        )
        resolved_symbology = derive_symbology_from_value(clean_bc, barcode_type)

        record = ItemBarcode(
            id=f"bc-{uuid.uuid4().hex[:12]}",
            company_id=company_id,
            branch_id=branch_id,
            item_id=item_id,
            variant_id=variant_id,
            price_book_entry_id=price_book_entry_id,
            barcode=clean_bc,
            barcode_normalized=normalized_bc,
            barcode_type=resolved_symbology,
            barcode_purpose=(barcode_purpose or "RETAIL").strip().upper(),
            encoding_standard=resolved_encoding,
            classification_code=class_code,
            classification_value_id=class_val_id,
            is_primary=is_primary,
            allow_barcode_print=(
                allow_barcode_print
                if allow_barcode_print is not None
                else (True if (allow_non_gs1_print is True and class_code != "GS1") else None)
            ),
            is_tax_inclusive=is_tax_inclusive,
            least_saleable_qty=Decimal(str(least_saleable_qty or 1.0)),
            status="ASSIGNED" if (item_id or variant_id) else "UNASSIGNED",
            source=resolved_source,
            source_reference=source_reference,
            is_active=True,
            is_deleted=False,
        )
        session.add(record)
        return record
