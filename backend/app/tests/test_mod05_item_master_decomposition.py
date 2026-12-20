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
Classification: Internal
"""

import ast
import json
import pathlib

ROOT = pathlib.Path(__file__).resolve().parents[3]


def _read(rel_path: str) -> str:
    return (ROOT / rel_path).read_text(encoding="utf-8")


def test_item_master_unified_catalog_no_circular_import():
    types_src = _read("src/components/itemMaster/types.ts")
    catalog_src = _read("src/services/unifiedFieldCatalog.ts")
    field_types_src = _read("src/components/itemMaster/fieldTypes.ts")

    # Acyclic DAG: types.ts -> unifiedFieldCatalog.ts -> fieldTypes.ts (and types.ts -> fieldTypes.ts)
    assert "./fieldTypes.ts" in types_src
    assert "../components/itemMaster/fieldTypes.ts" in catalog_src
    assert "itemMaster/types" not in catalog_src
    assert "unifiedFieldCatalog" not in field_types_src
    assert "./types" not in field_types_src
    assert "export interface ItemMasterFieldDefinition" in field_types_src


def test_barcode_and_pricing_routers_have_zero_direct_orm_calls():
    forbidden_calls = {"select", "update", "delete", "insert", "execute", "commit", "flush", "add"}
    for rel_path in ("backend/app/api/v1/barcode.py", "backend/app/api/v1/pricing.py"):
        tree = ast.parse(_read(rel_path), filename=rel_path)
        hits = []
        for node in ast.walk(tree):
            if isinstance(node, ast.Call):
                fn = node.func
                if isinstance(fn, ast.Name) and fn.id in forbidden_calls:
                    hits.append((node.lineno, fn.id))
                elif isinstance(fn, ast.Attribute) and fn.attr in forbidden_calls:
                    # Allow router.delete decorator and plain list/set .add only if not db.*
                    if isinstance(fn.value, ast.Name) and fn.value.id == "router":
                        continue
                    hits.append((node.lineno, f"{getattr(fn.value, 'id', '?')}.{fn.attr}"))
        assert not hits, f"Direct ORM/session calls found in {rel_path}: {hits}"


def test_print_job_ack_request_single_canonical_schema():
    from app.schemas.barcode import PrintJobAckRequest as LegacyAck
    from app.schemas.barcode_job import PrintJobAckRequest as CanonicalAck

    assert LegacyAck is CanonicalAck

    snake_payload = CanonicalAck(success=True, printer_name="Zebra-GX420d", error_message=None)
    assert snake_payload.printer_name == "Zebra-GX420d"

    camel_payload = CanonicalAck(success=False, printerName="Honeywell-IH2", errorMessage="Paper out")
    assert camel_payload.printerName == "Honeywell-IH2"
    assert camel_payload.errorMessage == "Paper out"


def test_universal_item_master_service_facade_parity():
    from app.api.v1 import barcode as barcode_router
    from app.services.barcode_router_svc import generate_footwear_3stub_zpl, serialize_layout
    from app.services.item import UniversalItemMasterService as PackageService
    from app.services.item_master_svc import UniversalItemMasterService as FacadeService

    assert FacadeService is PackageService
    assert barcode_router.serialize_layout is serialize_layout
    assert barcode_router.generate_footwear_3stub_zpl is generate_footwear_3stub_zpl


def test_footwear_style_catalog_externalized_to_json():
    ts_src = _read("src/lib/footwearStyleCatalog.ts")
    line_count = len(ts_src.splitlines())
    assert line_count < 100, f"Expected slim TS wrapper (<100 LOC), got {line_count}"
    assert "footwearStyleCatalog.data.json" in ts_src

    data = json.loads(_read("src/lib/footwearStyleCatalog.data.json"))
    assert "styles" in data and len(data["styles"]) == 663
    assert "barcodes" in data and len(data["barcodes"]) == 1136
