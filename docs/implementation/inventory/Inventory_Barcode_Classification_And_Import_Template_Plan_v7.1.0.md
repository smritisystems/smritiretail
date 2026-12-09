<!--
  Project      : SMRITI Retail OS
  Repository   : SMRITIRetailNX
  Organization : AITDL NETWORKS
  Author       : Jawahar Ramkripal Mallah
  Designation  : Chief Systems Architect & Creator
  Email        : support@smritibooks.com
  Websites     : smritibooks.com | erpnbook.com | aitdl.com
  Version      : 7.1.0
  Created      : 2026-12-09
  Modified     : 2026-12-09
  Copyright    : © SMRITIBooks.com. All Rights Reserved.
  License      : Proprietary Commercial Software
  Classification: Internal
-->

# Implementation Plan: SMRITI Retail OS — System Lookup Barcode Classification, Strict Size-wise PO GS1/Tax Isolation & Modernized Import Templates v7.1.0

## 1. Objective
Establish a System Lookup–driven Barcode Classification architecture (`GS1`, `UNREGISTERED`, `EAN`) anchored on `master_types` and `master_values`, isolate Size-wise Purchase Orders (`PoSizewiseTab.tsx`) to verified `GS1` barcodes and authoritative Item Master GST rates, remove monetary pricing and buyer GS1 from Supplier Work Order A4 prints, and modernize Item Master Excel/CSV/TSV import templates with lossless client/server `.xlsx` parsing.

## 2. Business Motivation
- Footwear and apparel buyers often create Size-wise POs and issue Supplier Production Work Orders before buyer `GS1` barcodes are allocated at GRN, while multiple internal (`UNREGISTERED`) or manufacturer (`EAN`) barcodes must remain attached cleanly to the same SKU without polluting `GS1` buyer labels.
- Size-wise PO previously defaulted `< ₹2,500` footwear to `5%` GST and later masked Item Master rates when `PoSizewiseTab.loadData()` dropped `gst_percentage` during `/inventory/` refresh.
- Store operators needed modern `3-Col (GS1 / Unregistered / EAN)` and `1-Col + Type` `.xlsx` templates containing realistic sample rows and a live `Barcode_Lookup_Reference` sheet.

## 3. Scope
- **Database & Control/Tenant Migrations:** `v1601_seed_barcode_classification_lookup` (`control`) and `v1608_barcode_classification_registry` (`tenant`).
- **Backend FastAPI & Services:** `BarcodeClassificationService`, `ItemDomainService`, `BarcodeRegistryService`, `BarcodeResolverService`, `/api/v1/inventory/`, `/api/v1/universal-import/` (`templates/item-master.xlsx` & `parse-spreadsheet`).
- **Frontend UI & Print Engine:** `SkuBarcodesModal.tsx`, `ItemCatalogGrid.tsx`, `ItemMasterStudio.tsx`, `itemMasterTemplateGenerator.ts`, `unifiedFieldCatalog.ts`, `PoSizewiseTab.tsx`, `articleFiltering.ts`, `POPrintPreviewModal.tsx`, and A4 print templates.
- **CI / Governance & Certificates:** Ruff (`E,W,F`), `validate-registry`, `validate-launchpad`, CFOC/TDB/UMGP gates, Preflight Certificates, Walkthrough & Implementation Indexes.

## 4. Current State
Prior to v7.1.0:
- `item_barcodes` stored arbitrary barcode strings with no classification foreign key or partial unique `GS1` index per variant.
- `PoSizewiseTab.tsx` fell back to generic `barcode`/`sku`, rendered Product Name columns across PO previews, fell back to hardcoded `5%` GST, and omitted `gst_percentage`/`hsn_code` in `loadData()`.
- `ItemMasterStudio.tsx` downloaded a single legacy `"Barcode"` `.tsv` template.

## 5. Gap Analysis
1. Missing lookup-governed classification preventing duplicate active `GS1` barcodes per variant while permitting multiple `UNREGISTERED`/`EAN` barcodes.
2. Missing strict separation between buyer `GS1` barcodes (`Sizewise PO`) and production/factory Supplier Work Orders (`SupplierProductionWorkOrderA4.tsx`).
3. Missing Item Master GST recovery in `inventory.py` when `Product.gst_percentage` is `None`/stale `0` while `Item.tax_rate > 0`, and missing `gst_percentage` mapping in `PoSizewiseTab.loadData()`.
4. Legacy single-column `.tsv` template incompatible with 3-column barcode intake and Excel data validation.

## 6. Architecture Impact
- Reuses canonical `master_types` (`smritisys`) and `master_values` (`tenant`) instead of creating an isolated `system_barcode_types` table.
- Enforces PostgreSQL partial unique indexes `uq_barcodes_one_active_gs1_per_variant` and case-insensitive `uq_barcodes_company_barcode_upper`.
- Preserves existing `products.barcode` rows safely without promoting unverified 13-digit codes to `GS1`.
- Registers `@SmritiCapability` / `@smriti_capability` declarations and Preflight Certificates for all newly introduced production files.

## 7. Proposed Design
1. **Alembic & DB Schema:** Seed `barcode_classification` in `v1601`, add `classification_code` + `classification_value_id` FK on `item_barcodes` with partial unique indexes in `v1608`.
2. **Backend Enforcement:** Centralize alias/lookup normalization and conflict detection in `BarcodeClassificationService`, `universal_import.py`, and `inventory.py` serializer enrichment.
3. **Frontend & Templates:** Add `+N more` SKU barcode pill + `SkuBarcodesModal` (`data-field-key="barcode"`), strict `extractItemMasterGs1Barcode` + `extractItemMasterGstRate`, and `itemMasterTemplateGenerator.ts` (zero-dependency OpenXML writer/reader + `openpyxl` fallback).

## 8. Files Created
1. `backend/alembic/versions/v1601_seed_barcode_classification_lookup.py`
2. `backend/alembic/versions/v1608_barcode_classification_registry.py`
3. `backend/app/services/barcode_classification_svc.py`
4. `backend/app/tests/test_barcode_classification.py`
5. `src/components/itemMaster/modals/SkuBarcodesModal.tsx`
6. `src/services/itemMasterTemplateGenerator.ts`
7. `src/tests/itemMasterBarcodeClassificationAndPoGs1.test.tsx`
8. `src/tests/itemMasterTemplateModernization.test.ts`
9. `src/tests/poSizewiseTaxAndWorkOrderPrint.test.tsx`
10. `docs/walkthrough/inventory/Inventory_Barcode_Classification_And_Import_Template_v7.1.0.md`
11. `docs/implementation/inventory/Inventory_Barcode_Classification_And_Import_Template_Plan_v7.1.0.md`

## 9. Files Modified
1. Backend: `backend/app/models/item_master.py`, `backend/app/schemas/{barcode_registry,inventory,item_master}.py`, `backend/app/services/{barcode_registry,item_domain_svc,item/barcode_resolver_svc}.py`, `backend/app/api/v1/{barcode_registry,inventory,item_domain,universal_import}.py`, `backend/app/tests/conftest.py`.
2. Frontend: `src/App.tsx`, `src/types.ts`, `src/components/BarcodeManagementTab.tsx`, `src/components/global/master/lookupStandardPresets.ts`, `src/components/itemMaster/{ItemCatalogGrid,ItemMasterStudio}.tsx`, `src/components/purchase/{POPrintPreviewModal,PoSizewiseTab,articleFiltering,poSizewiseHelpers}.ts(x)`, `src/lib/headerMapping/HeaderAliasRegistry.ts`, `src/services/{globalExportService,unifiedFieldCatalog}.ts`, `src/print_engine/templates/{FootwearPurchaseOrderA4,PurchaseOrderPrintA4,SizePivotMatrixA4,SupplierProductionWorkOrderA4}.tsx`.
3. Governance & Tests: `scripts/architecture_duplication_gate.py`, `scripts/lib/certificate_manager.py`, `src/tests/{headerMap.test.ts,phase5HrepAndExpressMode.test.tsx}`, `CHANGELOG.md`, `docs/walkthrough/README.md`, `docs/implementation/README.md`.

## 10. Dependencies
- Python `openpyxl` and `python-dotenv` (already installed in backend & root governance environment).
- PostgreSQL 18.x (`smritisys` control plane and `smriti001`–`smriti004` tenant databases).

## 11. Risks
- *Risk:* Running `ruff --fix` blindly on SQLAlchemy `E712` (`== False`) could convert column filters to Python `not Model.col`.
- *Mitigation:* Manually replaced every `== False` / `== True` in changed filters with `.is_(False)` / `.is_(True)`.

## 12. Rollback Strategy
Revert commits `11ba0300` / `19b2e19f` and run `alembic downgrade` one revision on `tenant` (`v1608 -> v1607`) and `control` (`v1601 -> v1600`) if ever needed.

## 13. Verification Plan
1. Execute `npm run validate-registry`, `npm run validate-launchpad`, `npm run lint`, `npm run version:check`, `npm run governance:all`, and `npm run architecture:check`.
2. Verify Alembic upgrades across `smritisys` and `smriti001`–`smriti004` plus ORM column/index parity (`item_barcodes`).
3. Verify Vitest suites and `pytest` barcode classification suite + FastAPI `TestClient` template endpoints + Docker container build/health.

## 14. Test Plan
- `src/tests/itemMasterTemplateModernization.test.ts` (4 tests): `3-Col` schema & sample rows, 100% header mapping, CSV/TSV comma-separated preservation, `.xlsx` freeze pane + `Barcode_Lookup_Reference` + round-trip parse.
- `src/tests/itemMasterBarcodeClassificationAndPoGs1.test.tsx` (5 tests): `GS1`/`UNREGISTERED`/`EAN` lookup resolution, `+N more` badge & modal add/delete, strict Size-wise PO `GS1` isolation without SKU fallback, Work Order privacy.
- `src/tests/poSizewiseTaxAndWorkOrderPrint.test.tsx` (5 tests): `gst_percentage` aliases + explicit `0%`, Size-wise PO hiding Product Name while preserving `product_name` on save, PO tax precedence & `loadData()` GST preservation, Work Order layout without monetary totals.
- `backend/app/tests/test_barcode_classification.py`: multi-barcode classification constraints, case-insensitive GS1 conflicts, universal import preview/commit.

## 15. Documentation Impact
- Updated `CHANGELOG.md` under `[Unreleased]`.
- Added Walkthrough (`docs/walkthrough/inventory/Inventory_Barcode_Classification_And_Import_Template_v7.1.0.md`) and updated `docs/walkthrough/README.md`.
- Added Implementation Plan (`docs/implementation/inventory/Inventory_Barcode_Classification_And_Import_Template_Plan_v7.1.0.md`) and updated `docs/implementation/README.md`.

## 16. Deployment Plan
1. Validate all local CI/governance checks (`architecture:check`, `governance:all`, `validate-registry`, `lint`, `vitest`).
2. Push to `origin/smritiNX` and monitor GitHub Actions pipeline.
3. Rebuild and verify `smriti-api` & `smriti-web` Docker containers (`docker compose up -d --build smriti-api smriti-web`).

## 17. Status
**Completed** — Database migrations applied, Docker images rebuilt/healthy, CI Ruff & Registry blockers resolved, Preflight Certificates & Implementation Plan finalized.

## 18. Related ADRs
- `ADR-0042`: FastAPI Backend System-of-Record.
- `System Lookup Master Governance`: `master_types` / `master_values` Canonical Reference Pattern.

## 19. Related Walkthroughs
- `docs/walkthrough/inventory/Inventory_Barcode_Classification_And_Import_Template_v7.1.0.md`
