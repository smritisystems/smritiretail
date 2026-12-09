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

# Walkthrough: SMRITI Retail OS — System Lookup Barcode Classification, Size-wise PO Strict GS1 Isolation & Modernized Import Templates v7.1.0

## 1. Purpose
Documents the end-to-end delivery of:
1. System Lookup–driven Barcode Classification (`GS1`, `UNREGISTERED`, `EAN`) across PostgreSQL, FastAPI, Item Master UI, and bulk intake.
2. Strict `GS1`-only barcode isolation and Item Master GST precedence in Size-wise Purchase Order (`PoSizewiseTab.tsx`) plus pricing-free Supplier Work Order A4 printing.
3. Modernized Item Master `.xlsx` / `.csv` / `.tsv` import templates (`3-Col GS1/Unregistered/EAN` default & `1-Col + Type` dropdown mode) with zero-friction round-trip re-upload.

## 2. Scope
- **Control & Tenant Migrations:** Control migration `v1601_seed_barcode_classification_lookup` (`smritisys`) and tenant migration `v1608_barcode_classification_registry` (`smriti001`–`smriti004`).
- **Backend FastAPI & Services:** `BarcodeClassificationService`, `ItemDomainService`, `BarcodeRegistryService`, `BarcodeResolverService`, `/api/v1/inventory/`, `/api/v1/item-domain/`, `/api/v1/barcode-registry/`, `/api/v1/universal-import/`.
- **Frontend Item Master & PO Modules:** `ItemMasterStudio.tsx`, `itemMasterTemplateGenerator.ts`, `unifiedFieldCatalog.ts`, `HeaderAliasRegistry.ts`, `ItemCatalogGrid.tsx`, `SkuBarcodesModal.tsx`, `BarcodeManagementTab.tsx`, `PoSizewiseTab.tsx`, `POPrintPreviewModal.tsx`, and A4 print templates.

## 3. Files Created
1. `backend/alembic/versions/v1601_seed_barcode_classification_lookup.py`
2. `backend/alembic/versions/v1608_barcode_classification_registry.py`
3. `backend/app/services/barcode_classification_svc.py`
4. `backend/app/tests/test_barcode_classification.py`
5. `src/components/itemMaster/modals/SkuBarcodesModal.tsx`
6. `src/services/itemMasterTemplateGenerator.ts`
7. `src/tests/itemMasterBarcodeClassificationAndPoGs1.test.tsx`
8. `src/tests/itemMasterTemplateModernization.test.ts`
9. `docs/walkthrough/inventory/Inventory_Barcode_Classification_And_Import_Template_v7.1.0.md`

## 4. Files Modified
1. Backend: `backend/app/models/item_master.py`, `backend/app/schemas/{barcode_registry,inventory,item_master}.py`, `backend/app/services/{barcode_registry,item_domain_svc,item/barcode_resolver_svc}.py`, `backend/app/api/v1/{barcode_registry,inventory,item_domain,universal_import}.py`, `backend/app/tests/conftest.py`.
2. Frontend: `src/App.tsx`, `src/types.ts`, `src/components/BarcodeManagementTab.tsx`, `src/components/global/master/lookupStandardPresets.ts`, `src/components/itemMaster/{ItemCatalogGrid,ItemMasterStudio}.tsx`, `src/components/purchase/{POPrintPreviewModal,PoSizewiseTab,articleFiltering,poSizewiseHelpers}.ts(x)`, `src/lib/headerMapping/HeaderAliasRegistry.ts`, `src/services/{globalExportService,unifiedFieldCatalog}.ts`, `src/print_engine/templates/{FootwearPurchaseOrderA4,PurchaseOrderPrintA4,SizePivotMatrixA4,SupplierProductionWorkOrderA4}.tsx`.
3. Tests & Docs: `src/tests/{headerMap.test.ts,phase5HrepAndExpressMode.test.tsx,poSizewiseTaxAndWorkOrderPrint.test.tsx}`, `CHANGELOG.md`, `docs/walkthrough/README.md`.

## 5. Architecture Decisions
1. Reused canonical `master_types` (`control`) and `master_values` (`tenant`) lookup infrastructure for `barcode_classification` (`GS1`, `UNREGISTERED`, `EAN`) rather than introducing a parallel lookup table.
2. Enforced partial unique index `uq_barcodes_one_active_gs1_per_variant` and case-insensitive uniqueness `uq_barcodes_company_barcode_upper` on `item_barcodes`.
3. Isolated Size-wise PO to read strictly verified `GS1` barcodes without falling back to `code`, `sku`, `EAN`, or `UNREGISTERED`, while omitting monetary pricing and buyer GS1 barcodes from `SupplierProductionWorkOrderA4.tsx`.
4. Built zero-dependency OpenXML `.xlsx` generator/parser in `itemMasterTemplateGenerator.ts` alongside `openpyxl` server-side `/templates/item-master.xlsx` & `/parse-spreadsheet` fallback.

## 6. Design Rationale
- Store operators need simple multi-format templates (`GS1`, `Unregistered`, `EAN` next to `SKU` or `1-Col + Type` dropdown) with 2 realistic footwear sample rows and dynamic `Barcode_Lookup_Reference` sheets.
- Leaving `GS1` blank during initial bulk import or PO creation avoids blocking supplier orders before buyer GTIN allocation at GRN.

## 7. Implementation Summary
- Applied Alembic `v1601` (`control`) and `v1608` (`tenant`) migrations across `smritisys` and `smriti001`–`smriti004`.
- Wired `SkuBarcodesModal` (`+N more` badge/modal), `BarcodeManagementTab`, and `ItemMasterStudio` (`3-Col` / `1-Col` `.xlsx`/`.csv`/`.tsv` download + parse).
- Updated `PoSizewiseTab`, `articleFiltering.ts`, and PO/Work Order A4 templates.

## 8. Tests Executed
- `npm run lint` (`tsc --noEmit`): exit `0`.
- `npm run validate-registry` & `npm run validate-launchpad`: exit `0` (`118` form components compliant, `data-field-key="barcode"` verified on `SkuBarcodesModal.tsx`).
- `npx vitest run src/tests/poSizewiseTaxAndWorkOrderPrint.test.tsx src/tests/itemMasterBarcodeClassificationAndPoGs1.test.tsx src/tests/itemMasterTemplateModernization.test.ts`: `3/3` files, `14/14` tests passed (including `PoSizewiseTab.loadData()` GST preservation).
- `ruff check --select=E,W,F --ignore=E501` on all changed backend Python files: `0` changed-line hits.
- `npm run version:check`, `npm run governance:all`, and `npm run architecture:check`: exit `0` (`11/11` architecture checks passed, `0` violations).
- Control/Tenant Alembic upgrades (`smritisys` -> `v1601`, `smriti001`–`smriti004` -> `v1608`): exit `0`, ORM column/index parity verified (`0` missing/extra columns) and `CH-28` Item Master `5.00%` GST recovery verified.

## 9. Verification Results
All TypeScript, Vitest, Registry, Launchpad, Ruff, governance (`34/34` print components, `147/147` canonical fields), architecture (`11/11` checks, `0` violations), FastAPI `TestClient` `/templates/item-master.xlsx` + `/parse-spreadsheet` (`200 OK`), Docker container rebuild (`smriti-api` & `smriti-web` healthy), and Postgres migration parity checks passed.

## 10. Known Limitations
- Legacy synthetic test tenant databases (`smriti_auth_*`) outside `smriti001`–`smriti004` were left untouched.

## 11. Future Work
- Complete live Chromium UI click-through once an admin session is logged in on `http://localhost:8101/`.

## 12. Related ADRs
- System Lookup Architecture (`master_types` / `master_values`) and CFOC Single-Tree Portal Print Architecture.

## 13. Related RFCs
- SMRITI Item Master Intake & Footwear Size-wise Procurement Blueprint.
- Implementation Plan: `docs/implementation/inventory/Inventory_Barcode_Classification_And_Import_Template_Plan_v7.1.0.md`
