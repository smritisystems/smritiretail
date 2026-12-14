# Phase 0 — Dependency Map, Cycles & Duplications (`docs/refactor/03_dependencies.md`)

Derived deterministically from resolved Python AST relative/absolute imports and TypeScript/JS relative & `@/` path imports across all `3,903` analyzed files (`docs/refactor/batches/global_graph.json`).

## 1. Module-to-Module Dependency Graph

```mermaid
flowchart LR
  MOD01[MOD-01] -->|43| MOD15[MOD-15]
  MOD01[MOD-01] -->|30| MOD12[MOD-12]
  MOD01[MOD-01] -->|26| MOD13[MOD-13]
  MOD01[MOD-01] -->|14| MOD16[MOD-16]
  MOD01[MOD-01] -->|12| MOD07[MOD-07]
  MOD02[MOD-02] -->|105| MOD16[MOD-16]
  MOD02[MOD-02] -->|67| MOD15[MOD-15]
  MOD02[MOD-02] -->|27| MOD03[MOD-03]
  MOD02[MOD-02] -->|22| MOD12[MOD-12]
  MOD02[MOD-02] -->|21| MOD07[MOD-07]
  MOD03[MOD-03] -->|212| MOD16[MOD-16]
  MOD03[MOD-03] -->|74| MOD15[MOD-15]
  MOD03[MOD-03] -->|57| MOD12[MOD-12]
  MOD03[MOD-03] -->|31| MOD06[MOD-06]
  MOD03[MOD-03] -->|19| MOD19[MOD-19]
  MOD04[MOD-04] -->|117| MOD16[MOD-16]
  MOD04[MOD-04] -->|75| MOD15[MOD-15]
  MOD04[MOD-04] -->|26| MOD12[MOD-12]
  MOD04[MOD-04] -->|12| MOD19[MOD-19]
  MOD04[MOD-04] -->|11| MOD13[MOD-13]
  MOD05[MOD-05] -->|235| MOD16[MOD-16]
  MOD05[MOD-05] -->|94| MOD15[MOD-15]
  MOD05[MOD-05] -->|45| MOD12[MOD-12]
  MOD05[MOD-05] -->|16| MOD13[MOD-13]
  MOD05[MOD-05] -->|11| MOD10[MOD-10]
  MOD06[MOD-06] -->|156| MOD16[MOD-16]
  MOD06[MOD-06] -->|52| MOD15[MOD-15]
  MOD06[MOD-06] -->|44| MOD12[MOD-12]
  MOD06[MOD-06] -->|14| MOD03[MOD-03]
  MOD06[MOD-06] -->|12| MOD05[MOD-05]
  MOD07[MOD-07] -->|83| MOD16[MOD-16]
  MOD07[MOD-07] -->|41| MOD15[MOD-15]
  MOD07[MOD-07] -->|21| MOD12[MOD-12]
  MOD07[MOD-07] -->|12| MOD19[MOD-19]
  MOD07[MOD-07] -->|9| MOD09[MOD-09]
  MOD08[MOD-08] -->|65| MOD16[MOD-16]
  MOD08[MOD-08] -->|13| MOD12[MOD-12]
  MOD08[MOD-08] -->|8| MOD15[MOD-15]
  MOD08[MOD-08] -->|3| MOD19[MOD-19]
  MOD08[MOD-08] -->|3| MOD02[MOD-02]
  MOD09[MOD-09] -->|65| MOD16[MOD-16]
  MOD09[MOD-09] -->|33| MOD15[MOD-15]
  MOD09[MOD-09] -->|24| MOD12[MOD-12]
  MOD09[MOD-09] -->|8| MOD03[MOD-03]
  MOD09[MOD-09] -->|8| MOD02[MOD-02]
  MOD10[MOD-10] -->|37| MOD15[MOD-15]
  MOD10[MOD-10] -->|23| MOD05[MOD-05]
  MOD10[MOD-10] -->|12| MOD16[MOD-16]
  MOD10[MOD-10] -->|9| MOD13[MOD-13]
  MOD10[MOD-10] -->|8| MOD04[MOD-04]
  MOD11[MOD-11] -->|69| MOD16[MOD-16]
  MOD11[MOD-11] -->|35| MOD15[MOD-15]
  MOD11[MOD-11] -->|21| MOD12[MOD-12]
  MOD11[MOD-11] -->|8| MOD03[MOD-03]
  MOD11[MOD-11] -->|7| MOD06[MOD-06]
  MOD12[MOD-12] -->|179| MOD16[MOD-16]
  MOD12[MOD-12] -->|77| MOD15[MOD-15]
  MOD12[MOD-12] -->|9| MOD07[MOD-07]
  MOD12[MOD-12] -->|7| MOD13[MOD-13]
  MOD12[MOD-12] -->|7| MOD03[MOD-03]
  MOD13[MOD-13] -->|52| MOD15[MOD-15]
  MOD13[MOD-13] -->|42| MOD16[MOD-16]
  MOD13[MOD-13] -->|14| MOD05[MOD-05]
  MOD13[MOD-13] -->|12| MOD07[MOD-07]
  MOD13[MOD-13] -->|8| MOD01[MOD-01]
  MOD14[MOD-14] -->|25| MOD16[MOD-16]
  MOD14[MOD-14] -->|9| MOD15[MOD-15]
  MOD14[MOD-14] -->|4| MOD12[MOD-12]
  MOD14[MOD-14] -->|4| MOD06[MOD-06]
  MOD14[MOD-14] -->|3| MOD05[MOD-05]
  MOD15[MOD-15] -->|304| MOD16[MOD-16]
  MOD15[MOD-15] -->|119| MOD12[MOD-12]
  MOD15[MOD-15] -->|46| MOD01[MOD-01]
  MOD15[MOD-15] -->|45| MOD05[MOD-05]
  MOD15[MOD-15] -->|45| MOD06[MOD-06]
  MOD16[MOD-16] -->|52| MOD12[MOD-12]
  MOD16[MOD-16] -->|36| MOD15[MOD-15]
  MOD16[MOD-16] -->|21| MOD17[MOD-17]
  MOD16[MOD-16] -->|18| MOD05[MOD-05]
  MOD16[MOD-16] -->|10| MOD04[MOD-04]
  MOD17[MOD-17] -->|945| MOD16[MOD-16]
  MOD17[MOD-17] -->|85| MOD12[MOD-12]
  MOD17[MOD-17] -->|60| MOD04[MOD-04]
  MOD17[MOD-17] -->|45| MOD15[MOD-15]
  MOD17[MOD-17] -->|43| MOD03[MOD-03]
  MOD18[MOD-18] -->|4| MOD15[MOD-15]
  MOD19[MOD-19] -->|181| MOD16[MOD-16]
  MOD19[MOD-19] -->|46| MOD12[MOD-12]
  MOD19[MOD-19] -->|27| MOD15[MOD-15]
  MOD19[MOD-19] -->|19| MOD07[MOD-07]
  MOD19[MOD-19] -->|11| MOD03[MOD-03]
```

### Complete Cross-Module Edge Matrix (Imports Count >= 1)

| Source Module | Target Module | Resolved Import Edges |
|---|---|---:|
| `MOD-01` | `MOD-15` | 43 |
| `MOD-01` | `MOD-12` | 30 |
| `MOD-01` | `MOD-13` | 26 |
| `MOD-01` | `MOD-16` | 14 |
| `MOD-01` | `MOD-07` | 12 |
| `MOD-01` | `MOD-04` | 8 |
| `MOD-01` | `MOD-06` | 6 |
| `MOD-01` | `MOD-10` | 5 |
| `MOD-01` | `MOD-19` | 5 |
| `MOD-01` | `MOD-11` | 5 |
| `MOD-01` | `MOD-09` | 5 |
| `MOD-01` | `MOD-17` | 4 |
| `MOD-01` | `MOD-05` | 4 |
| `MOD-01` | `MOD-02` | 4 |
| `MOD-01` | `MOD-08` | 2 |
| `MOD-01` | `MOD-18` | 2 |
| `MOD-01` | `MOD-03` | 2 |
| `MOD-01` | `MOD-14` | 1 |
| `MOD-02` | `MOD-16` | 105 |
| `MOD-02` | `MOD-15` | 67 |
| `MOD-02` | `MOD-03` | 27 |
| `MOD-02` | `MOD-12` | 22 |
| `MOD-02` | `MOD-07` | 21 |
| `MOD-02` | `MOD-13` | 18 |
| `MOD-02` | `MOD-09` | 16 |
| `MOD-02` | `MOD-06` | 10 |
| `MOD-02` | `MOD-04` | 10 |
| `MOD-02` | `MOD-19` | 9 |
| `MOD-02` | `MOD-05` | 7 |
| `MOD-02` | `MOD-08` | 7 |
| `MOD-02` | `MOD-10` | 7 |
| `MOD-02` | `MOD-01` | 6 |
| `MOD-02` | `MOD-14` | 3 |
| `MOD-03` | `MOD-16` | 212 |
| `MOD-03` | `MOD-15` | 74 |
| `MOD-03` | `MOD-12` | 57 |
| `MOD-03` | `MOD-06` | 31 |
| `MOD-03` | `MOD-19` | 19 |
| `MOD-03` | `MOD-13` | 15 |
| `MOD-03` | `MOD-09` | 12 |
| `MOD-03` | `MOD-02` | 11 |
| `MOD-03` | `MOD-05` | 11 |
| `MOD-03` | `MOD-07` | 10 |
| `MOD-03` | `MOD-08` | 9 |
| `MOD-03` | `MOD-11` | 2 |
| `MOD-03` | `MOD-14` | 2 |
| `MOD-03` | `MOD-01` | 2 |
| `MOD-03` | `MOD-04` | 1 |
| `MOD-04` | `MOD-16` | 117 |
| `MOD-04` | `MOD-15` | 75 |
| `MOD-04` | `MOD-12` | 26 |
| `MOD-04` | `MOD-19` | 12 |
| `MOD-04` | `MOD-13` | 11 |
| `MOD-04` | `MOD-05` | 10 |
| `MOD-04` | `MOD-08` | 10 |
| `MOD-04` | `MOD-10` | 7 |
| `MOD-04` | `MOD-09` | 6 |
| `MOD-04` | `MOD-06` | 3 |
| `MOD-04` | `MOD-03` | 3 |
| `MOD-04` | `MOD-17` | 2 |
| `MOD-04` | `MOD-11` | 2 |
| `MOD-04` | `MOD-02` | 2 |
| `MOD-04` | `MOD-01` | 2 |
| `MOD-04` | `MOD-07` | 1 |
| `MOD-05` | `MOD-16` | 235 |
| `MOD-05` | `MOD-15` | 94 |
| `MOD-05` | `MOD-12` | 45 |
| `MOD-05` | `MOD-13` | 16 |
| `MOD-05` | `MOD-10` | 11 |
| `MOD-05` | `MOD-04` | 10 |
| `MOD-05` | `MOD-06` | 9 |
| `MOD-05` | `MOD-07` | 8 |
| `MOD-05` | `MOD-14` | 5 |
| `MOD-05` | `MOD-02` | 5 |
| `MOD-05` | `MOD-03` | 4 |
| `MOD-05` | `MOD-17` | 3 |
| `MOD-05` | `MOD-19` | 3 |
| `MOD-05` | `MOD-08` | 2 |
| `MOD-05` | `MOD-09` | 1 |
| `MOD-05` | `MOD-01` | 1 |
| `MOD-06` | `MOD-16` | 156 |
| `MOD-06` | `MOD-15` | 52 |
| `MOD-06` | `MOD-12` | 44 |
| `MOD-06` | `MOD-03` | 14 |
| `MOD-06` | `MOD-05` | 12 |
| `MOD-06` | `MOD-14` | 10 |
| `MOD-06` | `MOD-13` | 8 |
| `MOD-06` | `MOD-02` | 7 |
| `MOD-06` | `MOD-17` | 5 |
| `MOD-06` | `MOD-19` | 5 |
| `MOD-06` | `MOD-07` | 5 |
| `MOD-06` | `MOD-09` | 4 |
| `MOD-06` | `MOD-04` | 4 |
| `MOD-06` | `MOD-08` | 4 |
| `MOD-06` | `MOD-10` | 1 |
| `MOD-07` | `MOD-16` | 83 |
| `MOD-07` | `MOD-15` | 41 |
| `MOD-07` | `MOD-12` | 21 |
| `MOD-07` | `MOD-19` | 12 |
| `MOD-07` | `MOD-09` | 9 |
| `MOD-07` | `MOD-13` | 7 |
| `MOD-07` | `MOD-03` | 4 |
| `MOD-07` | `MOD-02` | 4 |
| `MOD-07` | `MOD-05` | 4 |
| `MOD-07` | `MOD-08` | 3 |
| `MOD-07` | `MOD-06` | 2 |
| `MOD-07` | `MOD-01` | 2 |
| `MOD-08` | `MOD-16` | 65 |
| `MOD-08` | `MOD-12` | 13 |
| `MOD-08` | `MOD-15` | 8 |
| `MOD-08` | `MOD-19` | 3 |
| `MOD-08` | `MOD-02` | 3 |
| `MOD-08` | `MOD-13` | 3 |
| `MOD-08` | `MOD-09` | 2 |
| `MOD-08` | `MOD-06` | 1 |
| `MOD-08` | `MOD-01` | 1 |
| `MOD-09` | `MOD-16` | 65 |
| `MOD-09` | `MOD-15` | 33 |
| `MOD-09` | `MOD-12` | 24 |
| `MOD-09` | `MOD-03` | 8 |
| `MOD-09` | `MOD-02` | 8 |
| `MOD-09` | `MOD-19` | 4 |
| `MOD-09` | `MOD-07` | 4 |
| `MOD-09` | `MOD-13` | 4 |
| `MOD-09` | `MOD-08` | 3 |
| `MOD-09` | `MOD-05` | 3 |
| `MOD-09` | `MOD-04` | 2 |
| `MOD-09` | `MOD-14` | 2 |
| `MOD-10` | `MOD-15` | 37 |
| `MOD-10` | `MOD-05` | 23 |
| `MOD-10` | `MOD-16` | 12 |
| `MOD-10` | `MOD-13` | 9 |
| `MOD-10` | `MOD-04` | 8 |
| `MOD-10` | `MOD-03` | 7 |
| `MOD-10` | `MOD-02` | 6 |
| `MOD-10` | `MOD-19` | 4 |
| `MOD-10` | `MOD-12` | 3 |
| `MOD-10` | `MOD-11` | 2 |
| `MOD-10` | `MOD-17` | 1 |
| `MOD-10` | `MOD-08` | 1 |
| `MOD-10` | `MOD-01` | 1 |
| `MOD-11` | `MOD-16` | 69 |
| `MOD-11` | `MOD-15` | 35 |
| `MOD-11` | `MOD-12` | 21 |
| `MOD-11` | `MOD-03` | 8 |
| `MOD-11` | `MOD-06` | 7 |
| `MOD-11` | `MOD-04` | 4 |
| `MOD-11` | `MOD-08` | 4 |
| `MOD-11` | `MOD-05` | 4 |
| `MOD-11` | `MOD-14` | 3 |
| `MOD-11` | `MOD-19` | 1 |
| `MOD-11` | `MOD-17` | 1 |
| `MOD-11` | `MOD-09` | 1 |
| `MOD-11` | `MOD-13` | 1 |
| `MOD-11` | `MOD-01` | 1 |
| `MOD-12` | `MOD-16` | 179 |
| `MOD-12` | `MOD-15` | 77 |
| `MOD-12` | `MOD-07` | 9 |
| `MOD-12` | `MOD-13` | 7 |
| `MOD-12` | `MOD-03` | 7 |
| `MOD-12` | `MOD-05` | 5 |
| `MOD-12` | `MOD-06` | 5 |
| `MOD-12` | `MOD-02` | 3 |
| `MOD-12` | `MOD-09` | 2 |
| `MOD-12` | `MOD-01` | 2 |
| `MOD-12` | `MOD-08` | 1 |
| `MOD-12` | `MOD-14` | 1 |
| `MOD-12` | `MOD-19` | 1 |
| `MOD-12` | `MOD-17` | 1 |
| `MOD-12` | `MOD-10` | 1 |
| `MOD-12` | `MOD-04` | 1 |
| `MOD-13` | `MOD-15` | 52 |
| `MOD-13` | `MOD-16` | 42 |
| `MOD-13` | `MOD-05` | 14 |
| `MOD-13` | `MOD-07` | 12 |
| `MOD-13` | `MOD-01` | 8 |
| `MOD-13` | `MOD-12` | 7 |
| `MOD-13` | `MOD-04` | 3 |
| `MOD-13` | `MOD-09` | 2 |
| `MOD-13` | `MOD-19` | 1 |
| `MOD-13` | `MOD-14` | 1 |
| `MOD-13` | `MOD-02` | 1 |
| `MOD-14` | `MOD-16` | 25 |
| `MOD-14` | `MOD-15` | 9 |
| `MOD-14` | `MOD-12` | 4 |
| `MOD-14` | `MOD-06` | 4 |
| `MOD-14` | `MOD-05` | 3 |
| `MOD-14` | `MOD-07` | 3 |
| `MOD-14` | `MOD-03` | 2 |
| `MOD-14` | `MOD-19` | 1 |
| `MOD-15` | `MOD-16` | 304 |
| `MOD-15` | `MOD-12` | 119 |
| `MOD-15` | `MOD-01` | 46 |
| `MOD-15` | `MOD-05` | 45 |
| `MOD-15` | `MOD-06` | 45 |
| `MOD-15` | `MOD-13` | 42 |
| `MOD-15` | `MOD-03` | 33 |
| `MOD-15` | `MOD-19` | 32 |
| `MOD-15` | `MOD-04` | 32 |
| `MOD-15` | `MOD-09` | 25 |
| `MOD-15` | `MOD-02` | 22 |
| `MOD-15` | `MOD-07` | 19 |
| `MOD-15` | `MOD-17` | 18 |
| `MOD-15` | `MOD-11` | 12 |
| `MOD-15` | `MOD-08` | 10 |
| `MOD-15` | `MOD-14` | 5 |
| `MOD-15` | `MOD-18` | 2 |
| `MOD-15` | `MOD-10` | 1 |
| `MOD-16` | `MOD-12` | 52 |
| `MOD-16` | `MOD-15` | 36 |
| `MOD-16` | `MOD-17` | 21 |
| `MOD-16` | `MOD-05` | 18 |
| `MOD-16` | `MOD-04` | 10 |
| `MOD-16` | `MOD-09` | 3 |
| `MOD-16` | `MOD-03` | 2 |
| `MOD-16` | `MOD-06` | 2 |
| `MOD-16` | `MOD-01` | 2 |
| `MOD-16` | `MOD-11` | 1 |
| `MOD-16` | `MOD-08` | 1 |
| `MOD-16` | `MOD-18` | 1 |
| `MOD-16` | `MOD-14` | 1 |
| `MOD-16` | `MOD-13` | 1 |
| `MOD-17` | `MOD-16` | 945 |
| `MOD-17` | `MOD-12` | 85 |
| `MOD-17` | `MOD-04` | 60 |
| `MOD-17` | `MOD-15` | 45 |
| `MOD-17` | `MOD-03` | 43 |
| `MOD-17` | `MOD-07` | 37 |
| `MOD-17` | `MOD-05` | 26 |
| `MOD-17` | `MOD-11` | 15 |
| `MOD-17` | `MOD-06` | 11 |
| `MOD-17` | `MOD-09` | 10 |
| `MOD-17` | `MOD-13` | 9 |
| `MOD-17` | `MOD-02` | 6 |
| `MOD-17` | `MOD-14` | 4 |
| `MOD-17` | `MOD-10` | 3 |
| `MOD-17` | `MOD-01` | 3 |
| `MOD-17` | `MOD-19` | 2 |
| `MOD-18` | `MOD-15` | 4 |
| `MOD-18` | `MOD-16` | 2 |
| `MOD-18` | `MOD-12` | 1 |
| `MOD-18` | `MOD-13` | 1 |
| `MOD-19` | `MOD-16` | 181 |
| `MOD-19` | `MOD-12` | 46 |
| `MOD-19` | `MOD-15` | 27 |
| `MOD-19` | `MOD-07` | 19 |
| `MOD-19` | `MOD-03` | 11 |
| `MOD-19` | `MOD-10` | 7 |
| `MOD-19` | `MOD-06` | 6 |
| `MOD-19` | `MOD-04` | 6 |
| `MOD-19` | `MOD-08` | 6 |
| `MOD-19` | `MOD-09` | 5 |
| `MOD-19` | `MOD-02` | 5 |
| `MOD-19` | `MOD-13` | 4 |
| `MOD-19` | `MOD-05` | 2 |
| `MOD-19` | `MOD-14` | 2 |
| `MOD-19` | `MOD-11` | 1 |

## 2. Circular Dependencies (Tarjan Strongly Connected Components)

Total static import cycles detected: **6**.

### Cycle 1 (Modules: MOD-12)
- `backend/app/api/deps.py` -> `backend/app/core/security_matrix.py`
- `backend/app/core/security_matrix.py` -> `backend/app/api/deps.py`

### Cycle 2 (Modules: MOD-09)
- `backend/app/services/documents_engine.py` -> `backend/app/services/numbering.py`
- `backend/app/services/numbering.py` -> `backend/app/services/documents_engine.py`

### Cycle 3 (Modules: MOD-15)
- `backend/app/core/backup_engine.py` -> `backend/app/services/backup_restore_service.py`
- `backend/app/services/backup_restore_service.py` -> `backend/app/core/backup_engine.py`

### Cycle 4 (Modules: MOD-02, MOD-03)
- `backend/app/services/canonical_sales_writer.py` -> `backend/app/services/customer_po.py`
- `backend/app/services/customer_po.py` -> `backend/app/services/sales.py`
- `backend/app/services/sales.py` -> `backend/app/services/canonical_sales_writer.py`, `backend/app/services/customer_po.py`, `backend/app/services/source_billing.py`
- `backend/app/services/source_billing.py` -> `backend/app/services/sales.py`

### Cycle 5 (Modules: MOD-04)
- `src/components/purchase/GrnMobileReceivingCards.tsx` -> `src/components/purchase/GrnReceiptTab.tsx`
- `src/components/purchase/GrnReceiptTab.tsx` -> `src/components/purchase/GrnMobileReceivingCards.tsx`

### Cycle 6 (Modules: MOD-05)
- `src/components/itemMaster/types.ts` -> `src/services/unifiedFieldCatalog.ts`
- `src/services/unifiedFieldCatalog.ts` -> `src/components/itemMaster/types.ts`

## 3. Cross-Module Internal Reaches (Layer/Domain Boundary Violations)

Detected **165** direct UI component-to-component imports crossing business domain module boundaries (instead of consuming shared props, services, or `MOD-13`/`MOD-15` abstractions):

| Source Module | Target Module | Source File | Imported Target File |
|---|---|---|---|
| `MOD-01` | `MOD-02` | `src/components/shell/TabRenderer.tsx` | `src/components/PosProfilesTab.tsx` |
| `MOD-01` | `MOD-02` | `src/components/shell/TabRenderer.tsx` | `src/components/billing/BillingWorkspace.tsx` |
| `MOD-01` | `MOD-03` | `src/components/shell/TabRenderer.tsx` | `src/components/promotions/SmritiSalesPromotionsStudio.tsx` |
| `MOD-01` | `MOD-03` | `src/components/shell/TabRenderer.tsx` | `src/components/sales/SalesOrderTab.tsx` |
| `MOD-01` | `MOD-04` | `src/components/shell/TabRenderer.tsx` | `src/components/GrnStudioTab.tsx` |
| `MOD-01` | `MOD-04` | `src/components/shell/TabRenderer.tsx` | `src/components/PurchaseStudioTab.tsx` |
| `MOD-01` | `MOD-04` | `src/components/shell/TabRenderer.tsx` | `src/components/SupplierDashTab.tsx` |
| `MOD-01` | `MOD-04` | `src/components/shell/TabRenderer.tsx` | `src/components/procurement/ProcurementVisualReportsTab.tsx` |
| `MOD-01` | `MOD-04` | `src/components/shell/TabRenderer.tsx` | `src/components/vendor/VendorMasterWs.tsx` |
| `MOD-01` | `MOD-05` | `src/components/shell/TabRenderer.tsx` | `src/components/BarcodeManagementTab.tsx` |
| `MOD-01` | `MOD-05` | `src/components/shell/TabRenderer.tsx` | `src/components/BarcodeStudioTab.tsx` |
| `MOD-01` | `MOD-05` | `src/components/shell/TabRenderer.tsx` | `src/components/itemMaster/ItemMasterWs.tsx` |
| `MOD-01` | `MOD-05` | `src/components/shell/TabRenderer.tsx` | `src/components/pricing/PriceRevisionStudioWorkspace.tsx` |
| `MOD-01` | `MOD-06` | `src/components/DashboardTab.tsx` | `src/components/InventoryForecastW.tsx` |
| `MOD-01` | `MOD-06` | `src/components/shell/TabRenderer.tsx` | `src/components/PhysicalStockTab.tsx` |
| `MOD-01` | `MOD-06` | `src/components/shell/TabRenderer.tsx` | `src/components/PsvTab.tsx` |
| `MOD-01` | `MOD-06` | `src/components/shell/TabRenderer.tsx` | `src/components/StockLedgerTab.tsx` |
| `MOD-01` | `MOD-06` | `src/components/shell/TabRenderer.tsx` | `src/components/wms/WmsStudioTab.tsx` |
| `MOD-01` | `MOD-07` | `src/components/shell/TabRenderer.tsx` | `src/components/CrmStudioTab.tsx` |
| `MOD-01` | `MOD-07` | `src/components/shell/TabRenderer.tsx` | `src/components/CustomerMasterTab.tsx` |
| `MOD-01` | `MOD-07` | `src/components/shell/TabRenderer.tsx` | `src/components/LoyaltyStudioTab.tsx` |
| `MOD-01` | `MOD-07` | `src/components/shell/TabRenderer.tsx` | `src/components/customer/corporate360/CorporateCustomer360.tsx` |
| `MOD-01` | `MOD-08` | `src/components/shell/TabRenderer.tsx` | `src/components/BusinessLedgerTab.tsx` |
| `MOD-01` | `MOD-08` | `src/components/shell/TabRenderer.tsx` | `src/components/finance/CostTruthDashboardTab.tsx` |
| `MOD-01` | `MOD-09` | `src/components/shell/TabRenderer.tsx` | `src/components/AuditLogsTab.tsx` |
| `MOD-01` | `MOD-09` | `src/components/shell/TabRenderer.tsx` | `src/components/DocumentSeriesTab.tsx` |
| `MOD-01` | `MOD-09` | `src/components/shell/TabRenderer.tsx` | `src/components/compliance/EWayBillManagementTab.tsx` |
| `MOD-01` | `MOD-09` | `src/components/shell/TabRenderer.tsx` | `src/components/sales/DispatchInvoicingStudioTab.tsx` |
| `MOD-01` | `MOD-11` | `src/components/DashboardTab.tsx` | `src/components/QuickReportsWidget.tsx` |
| `MOD-01` | `MOD-11` | `src/components/shell/NavRail.tsx` | `src/components/reports/reportBusinessAreas.ts` |
| `MOD-01` | `MOD-11` | `src/components/shell/TabRenderer.tsx` | `src/components/ReportDesignerTab.tsx` |
| `MOD-01` | `MOD-11` | `src/components/shell/TabRenderer.tsx` | `src/components/reports/VisualReportsDashboardTab.tsx` |
| `MOD-01` | `MOD-12` | `src/components/security/SecurityAccessShell.tsx` | `src/components/security/AuditLogView.tsx` |
| `MOD-01` | `MOD-12` | `src/components/security/SecurityAccessShell.tsx` | `src/components/security/ChangePasswordView.tsx` |
| `MOD-01` | `MOD-12` | `src/components/security/SecurityAccessShell.tsx` | `src/components/security/DataAccessView.tsx` |
| `MOD-01` | `MOD-12` | `src/components/security/SecurityAccessShell.tsx` | `src/components/security/LockedUsersView.tsx` |
| `MOD-01` | `MOD-12` | `src/components/security/SecurityAccessShell.tsx` | `src/components/security/MenuAccessView.tsx` |
| `MOD-01` | `MOD-12` | `src/components/security/SecurityAccessShell.tsx` | `src/components/security/MenuShortcutsView.tsx` |
| `MOD-01` | `MOD-12` | `src/components/security/SecurityAccessShell.tsx` | `src/components/security/MyProfileView.tsx` |
| `MOD-01` | `MOD-12` | `src/components/security/SecurityAccessShell.tsx` | `src/components/security/RolesGroupsView.tsx` |
| `MOD-01` | `MOD-12` | `src/components/security/SecurityAccessShell.tsx` | `src/components/security/SecConfigView.tsx` |
| `MOD-01` | `MOD-12` | `src/components/security/SecurityAccessShell.tsx` | `src/components/security/SecManageDlg.tsx` |
| `MOD-01` | `MOD-12` | `src/components/security/SecurityAccessShell.tsx` | `src/components/security/UsersView.tsx` |
| `MOD-01` | `MOD-12` | `src/components/shell/TabRenderer.tsx` | `src/components/StaffManagementTab.tsx` |
| `MOD-01` | `MOD-12` | `src/components/shell/TabRenderer.tsx` | `src/components/StorePolicyStudio.tsx` |
| `MOD-01` | `MOD-12` | `src/components/shell/TabRenderer.tsx` | `src/components/UserProfileTab.tsx` |
| `MOD-01` | `MOD-12` | `src/components/shell/TabRenderer.tsx` | `src/components/hr/AttendanceWorkspaceTab.tsx` |
| `MOD-01` | `MOD-12` | `src/components/shell/TabRenderer.tsx` | `src/components/hr/LeaveManagementTab.tsx` |
| `MOD-01` | `MOD-12` | `src/components/shell/TabRenderer.tsx` | `src/components/setup/CompanyProfileStudio.tsx` |
| `MOD-01` | `MOD-12` | `src/components/shell/TabRenderer.tsx` | `src/components/setup/SmritiSystemParametersStudio.tsx` |
| `MOD-01` | `MOD-12` | `src/components/shell/TabRenderer.tsx` | `src/components/store/StoreDirectoryWs.tsx` |
| `MOD-01` | `MOD-14` | `src/components/shell/TabRenderer.tsx` | `src/components/AccountingSyncTab.tsx` |
| `MOD-01` | `MOD-16` | `src/components/shell/TabRenderer.tsx` | `src/components/DataExchangeTab.tsx` |
| `MOD-01` | `MOD-16` | `src/components/shell/TabRenderer.tsx` | `src/components/DatabaseManagerTab.tsx` |
| `MOD-01` | `MOD-16` | `src/components/shell/TabRenderer.tsx` | `src/components/databridge/DataBridgeWorkspace.tsx` |
| `MOD-01` | `MOD-17` | `src/components/shell/TabRenderer.tsx` | `src/components/training/TrainingAcademyTab.tsx` |
| `MOD-01` | `MOD-18` | `src/components/shell/TabRenderer.tsx` | `src/components/LegacyMigDashTab.tsx` |
| `MOD-01` | `MOD-19` | `src/components/shell/TabRenderer.tsx` | `src/components/ApprovalMatrixTab.tsx` |
| `MOD-01` | `MOD-19` | `src/components/shell/TabRenderer.tsx` | `src/components/TermsEngineTab.tsx` |
| `MOD-01` | `MOD-19` | `src/components/shell/TabRenderer.tsx` | `src/components/communicator/CommunicatorStudioTab.tsx` |
| ... | ... | *(105 additional UI cross-domain component imports truncated)* | |

### Backend API Layer Bypassing Service Layer (50 route files with direct ORM queries)
- `backend/app/api/deps.py` (476 LOC) — tables touched: `Model:Branch; Model:Role; Model:UserBranchAssignment; Model:UserCompanyAssignment`
- `backend/app/api/v1/accounting.py` (402 LOC) — tables touched: `Model:Account; Model:CurrencyExchangeRate; Model:JournalVoucher`
- `backend/app/api/v1/analytics.py` (206 LOC) — tables touched: `Model:SalesInvoice`
- `backend/app/api/v1/approval.py` (242 LOC) — tables touched: `Model:ApprovalPolicy; Model:ApprovalRequest`
- `backend/app/api/v1/article_profiles.py` (171 LOC) — tables touched: `Model:ArticleCreationProfile`
- `backend/app/api/v1/attributes.py` (1002 LOC) — tables touched: `Model:MasterType; Model:MasterValue; Model:Product; Model:VariantTemplate`
- `backend/app/api/v1/auth.py` (562 LOC) — tables touched: `Model:Branch; Model:Company; Model:User; Model:UserBranchAssignment; Model:UserCompanyAssignment`
- `backend/app/api/v1/barcode.py` (1497 LOC) — tables touched: `Model:BarcodeLayout; Model:BarcodePrintJob; Model:Company; Model:PrintHistory; Model:SystemConfig`
- `backend/app/api/v1/billing.py` (765 LOC) — tables touched: `Model:Customer; Model:CustomerGroup; Model:TransactionIdempotencyRecord`
- `backend/app/api/v1/billing_csv.py` (1150 LOC) — tables touched: `Model:BillingCsvTemplate`
- `backend/app/api/v1/crm.py` (3777 LOC) — tables touched: `Model:ComplianceImmutableAuditLog; Model:CrmSegment; Model:CrmSegmentMembership; Model:Customer; Mod`
- `backend/app/api/v1/crm_reports.py` (602 LOC) — tables touched: `Model:Customer; Model:SalesInvoice; customers; loyalty_tiers; sales_invoices`
- `backend/app/api/v1/dispatch_invoicing.py` (305 LOC) — tables touched: `Model:DispatchBatch`
- `backend/app/api/v1/einvoice.py` (232 LOC) — tables touched: `Model:EInvoice; Model:EInvoiceBatch`
- `backend/app/api/v1/exchange.py` (582 LOC) — tables touched: `Model:DataExchangeFieldMapping; Model:DataExchangeTask; Model:Product`
- `backend/app/api/v1/finance.py` (671 LOC) — tables touched: `Model:SalesInvoice`
- `backend/app/api/v1/gift_cards.py` (379 LOC) — tables touched: `Model:GiftCard; Model:GiftCardTransaction; Model:GiftVoucher`
- `backend/app/api/v1/governance.py` (573 LOC) — tables touched: `Model:SystemConfig; columns; promotion_campaigns`
- `backend/app/api/v1/governed_logic.py` (361 LOC) — tables touched: `Model:BusinessRuleDefinition; Model:FormulaDefinition; Model:PolicyDefinition; Model:WorkflowDefinit`
- `backend/app/api/v1/grn.py` (446 LOC) — tables touched: `Model:GoodsReceiptNote`
- `backend/app/api/v1/identity.py` (315 LOC) — tables touched: `Model:SmritiIdentityRegistry; Model:SmritiNumberingRegistry`
- `backend/app/api/v1/integration.py` (234 LOC) — tables touched: `Model:ConnectorRegistry; Model:IntegrationRegistry; Model:ProviderRegistry`
- `backend/app/api/v1/inventory.py` (1053 LOC) — tables touched: `Model:Item; Model:ItemBarcode; Model:ItemVariant; Model:Product; Model:StockMovement; Model:Warehous`
- `backend/app/api/v1/inventory_reports.py` (852 LOC) — tables touched: `Model:Product; Model:ProductBatchStock; Model:StockMovement; sales_returns; stock_adjustments`
- `backend/app/api/v1/kpi_registry.py` (334 LOC) — tables touched: `Model:KPIDefinition`
- *... (25 more in `01_files.csv` where `flags` contains `mixed concerns`)*

## 4. Duplicated Implementations (Code & Functional Overlaps)

### 4A. Confirmed Architectural / Functional Duplicates
| Capability | Location A | Location B / C | Overlap Notes |
|---|---|---|---|
| Retail / POS Billing Desk UI | `src/components/billing/BillingTerm.tsx` (7,458 LOC) | `src/components/billing/SmritiBillingStudio.tsx` (3,454 LOC); `src/core/services/BillingService.ts` (290 LOC) | Parallel billing desk implementations + quarantined legacy billing service |
| GRN Receiving UI | `src/components/purchase/GrnReceiptTab.tsx` (4,658 LOC) | `src/components/purchase/GrnDesktopTerminal.tsx` (4,311 LOC) | Parallel GRN entry screens duplicating PO/GRN resolution and inline math |
| Barcode & Label Printing UI | `src/components/barcode/PrintLabelsStudio.tsx` (3,921 LOC) | `src/components/barcode/TagLabelPrintingTa.tsx` (3,883 LOC); `src/components/barcode/VisualLabelDesign.tsx` (907 LOC) | Separate large label studios sharing policy/layout generation paths |
| E-Way Bill Backend Service | `backend/app/compliance/services/ewaybill_service.py` | `backend/app/services/eway_bill_service.py` | Identical exported symbol `EWayBillService` in two modules |
| Item Master Domain Facade vs Package | `backend/app/services/item_master_svc.py` | `backend/app/services/item/{barcode_resolver_svc,item_catalog_svc,item_pricing_svc,item_tracking_svc,variant_matrix_svc}.py` | Re-exports 6 overlapping service class symbols (`UniversalItemMasterService`, etc.) |
| Shell Sidebar & Focus Mode State | `src/components/shell/AppShell.tsx` (`railState`, `isFocusMode`) | `src/layout_engine/layout_store.tsx` (`toggleSidebar`); `src/contexts/WorkspaceContext.tsx` (`toggleFocusMode`) | Disconnected layout state stores — `ShortcutContext` `Alt+M`/`Alt+F` toggle `layout_store`/`WorkspaceContext`, not `AppShell` |
| Quarantined Frontend DB Repositories | `src/db/{postgres/PgRepos.ts,sqlite/SqliteRepositories.ts,indexeddb/IdbRepos.ts,memory/MemoryRepositories.ts}` | Canonical FastAPI `backend/app/repositories/*.py` | Excluded via `tsconfig.json:28-35` after Express retirement |

### 4B. Exported Symbol Duplications Across Modules (294 detected; top non-test groups)
- `.py:get_admin_jwt_token`: `scripts/audit_purchase_studio_headless.py`, `scripts/capture_po_recall_modify_recommend_headless.py`, `scripts/capture_po_sizewise_article_color_headless.py`, `scripts/capture_po_sizewise_edit_headless.py`, `scripts/capture_procurement_headless_evidence.py`, `scripts/capture_purchase_studio_headless.py`, `scripts/run_b2b_billing_headless_uat.py`, `scripts/run_hardened_e2e.py`, `scripts/run_headless_e2e.py`, `scripts/run_pos_promotions_ewaybill_headless_uat.py`, `scripts/verify_article_based_filtering_headless.py`, `scripts/verify_canonical_billing_studio_headless.py`, `scripts/verify_conditional_store_code_psv_headless.py`, `scripts/verify_po_commercial_terms_mapping_headless.py`, `scripts/verify_po_print_distortion_audit.py`, `scripts/verify_po_print_format_visual_headless.py`, `scripts/verify_po_sizewise_to_standard_headless.py`, `scripts/verify_remediation_phases_8_10_headless.py`, `scripts/verify_report_builder_ui_headless.py`
- `.py:clean_addr`: `backend/scripts/generate_green_column_o_eway_bills.py`, `backend/scripts/generate_ril_dispatch3_invoices.py`, `backend/scripts/generate_ril_dispatch_12102026_invoices.py`, `backend/scripts/generate_ril_dispatch_14092026_invoices.py`, `backend/scripts/generate_ril_dispatch_15092026_2_invoices.py`, `backend/scripts/generate_ril_dispatch_15092026_invoices.py`, `backend/scripts/generate_ril_dispatch_16092026_2nd_invoices.py`, `backend/scripts/generate_ril_dispatch_16092026_invoices.py`, `backend/scripts/generate_updated_eway_bills.py`, `backend/scripts/update_12_dispatch_invoices_10092026.py`, `backend/scripts/update_and_export_bill_150.py`, `backend/scripts/update_and_export_txaj_ty06.py`, `backend/scripts/update_invoices_167_to_171.py`
- `.py:InvoiceItemMock`: `backend/scripts/generate_ril_dispatch_12102026_invoices.py`, `backend/scripts/generate_ril_dispatch_14092026_invoices.py`, `backend/scripts/generate_ril_dispatch_15092026_2_invoices.py`, `backend/scripts/generate_ril_dispatch_15092026_invoices.py`, `backend/scripts/generate_ril_dispatch_16092026_2nd_invoices.py`, `backend/scripts/generate_ril_dispatch_16092026_invoices.py`, `backend/scripts/regenerate_updated_dispatch_pdfs.py`, `backend/scripts/update_dispatch_invoice_242.py`, `backend/scripts/update_invoice_182_po_reference.py`, `scripts/gen_batch2_inv.py`, `scripts/update_bill_136_sis_8319.py`, `scripts/update_bill_136_sis_tw07.py`
- `.py:InvoiceMock`: `backend/scripts/generate_ril_dispatch_12102026_invoices.py`, `backend/scripts/generate_ril_dispatch_14092026_invoices.py`, `backend/scripts/generate_ril_dispatch_15092026_2_invoices.py`, `backend/scripts/generate_ril_dispatch_15092026_invoices.py`, `backend/scripts/generate_ril_dispatch_16092026_2nd_invoices.py`, `backend/scripts/generate_ril_dispatch_16092026_invoices.py`, `backend/scripts/regenerate_updated_dispatch_pdfs.py`, `backend/scripts/update_dispatch_invoice_242.py`, `backend/scripts/update_invoice_182_po_reference.py`, `scripts/gen_batch2_inv.py`, `scripts/update_bill_136_sis_8319.py`, `scripts/update_bill_136_sis_tw07.py`
- `.py:copy_to_artifacts`: `scripts/capture_po_sizewise_article_color_headless.py`, `scripts/capture_po_sizewise_edit_headless.py`, `scripts/verify_article_based_filtering_headless.py`, `scripts/verify_canonical_billing_studio_headless.py`, `scripts/verify_conditional_store_code_psv_headless.py`, `scripts/verify_po_commercial_terms_mapping_headless.py`, `scripts/verify_po_sizewise_to_standard_headless.py`, `scripts/verify_remediation_phases_8_10_headless.py`
- `.py:clean_doc_no`: `scripts/ingest_live_purchase_orders_grn.py`, `scripts/process_vendor_purchase_import.py`, `scripts/reconcile_live_grn_dates.py`, `scripts/reconcile_live_po_dates.py`, `scripts/remediate_po_grn_canonical_numbers.py`, `scripts/remediate_po_grn_excel_dates.py`, `scripts/sync_live_grn_notes.py`
- `.py:register_subparser`: `backend/app/cli/commands/attendance_cmd.py`, `backend/app/cli/commands/db_cmd.py`, `backend/app/cli/commands/fleet_cmd.py`, `backend/app/cli/commands/governance_cmd.py`, `backend/app/cli/commands/health_cmd.py`, `backend/app/cli/commands/stock_cmd.py`, `backend/app/cli/commands/version_cmd.py`
- `.py:run_pipeline`: `backend/scripts/generate_ril_dispatch_12102026_invoices.py`, `backend/scripts/generate_ril_dispatch_14092026_invoices.py`, `backend/scripts/generate_ril_dispatch_15092026_2_invoices.py`, `backend/scripts/generate_ril_dispatch_15092026_invoices.py`, `backend/scripts/generate_ril_dispatch_16092026_2nd_invoices.py`, `backend/scripts/generate_ril_dispatch_16092026_invoices.py`
- `.py:log_console`: `scripts/audit_purchase_studio_headless.py`, `scripts/run_b2b_billing_headless_uat.py`, `scripts/run_hardened_e2e.py`, `scripts/run_headless_e2e.py`, `scripts/run_pos_promotions_ewaybill_headless_uat.py`
- `.py:log_request_failed`: `scripts/audit_purchase_studio_headless.py`, `scripts/run_b2b_billing_headless_uat.py`, `scripts/run_hardened_e2e.py`, `scripts/run_headless_e2e.py`, `scripts/run_pos_promotions_ewaybill_headless_uat.py`
- `.py:run_audit`: `backend/tools/verify_schema_parity_deep.py`, `scripts/audit_codebase_item_dependencies.py`, `scripts/audit_gate11d_read_reporting_consumers.py`, `scripts/audit_phase2_forensics.py`, `scripts/audit_retro_inv.py`
- `.py:run_verification`: `scripts/verify_customer_hierarchy_headless.py`, `scripts/verify_inward_landed_cost_engine.py`, `scripts/verify_ntier_customer_hierarchy_headless.py`, `scripts/verify_remediation_phases_8_10_headless.py`, `scripts/verify_report_builder_ui_headless.py`
- `.py:audit_database`: `scripts/audit_item_db.py`, `scripts/audit_item_master.py`, `scripts/deep_identity_audit.py`, `scripts/verify_inward_landed_cost_database_parity.py`
- `.py:clean_val`: `scripts/harmonize_itemmasters_by_article.py`, `scripts/list_all_blanks.py`, `scripts/resolve_all_blanks.py`, `scripts/sync_all_itemmaster_excel_to_live.py`
- `.py:BarcodeResolverService`: `backend/app/services/item/__init__.py`, `backend/app/services/item/barcode_resolver_svc.py`, `backend/app/services/item_master_svc.py`
- `.py:BaseDataBridgeAdapter`: `backend/app/services/databridge/__init__.py`, `backend/app/services/databridge/adapters/__init__.py`, `backend/app/services/databridge/adapters/base_adapter.py`
- `.py:BaseDataBridgeConnector`: `backend/app/services/databridge/__init__.py`, `backend/app/services/databridge/connectors/__init__.py`, `backend/app/services/databridge/connectors/base.py`
- `.py:DataBridgeBarcodeAdapter`: `backend/app/services/databridge/__init__.py`, `backend/app/services/databridge/adapters/__init__.py`, `backend/app/services/databridge/adapters/barcode_adapter.py`
- `.py:DataBridgeConnectorOrchestrator`: `backend/app/services/databridge/__init__.py`, `backend/app/services/databridge/connectors/__init__.py`, `backend/app/services/databridge/connectors/orchestrator.py`
- `.py:DataBridgeItemAdapter`: `backend/app/services/databridge/__init__.py`, `backend/app/services/databridge/adapters/__init__.py`, `backend/app/services/databridge/adapters/item_adapter.py`
- `.py:DataBridgePriceBookAdapter`: `backend/app/services/databridge/__init__.py`, `backend/app/services/databridge/adapters/__init__.py`, `backend/app/services/databridge/adapters/pricebook_adapter.py`
- `.py:DataBridgeVariantAdapter`: `backend/app/services/databridge/__init__.py`, `backend/app/services/databridge/adapters/__init__.py`, `backend/app/services/databridge/adapters/variant_adapter.py`
- `.py:EWayBillService`: `backend/app/compliance/__init__.py`, `backend/app/compliance/services/ewaybill_service.py`, `backend/app/services/eway_bill_service.py`
- `.py:ItemCatalogService`: `backend/app/services/item/__init__.py`, `backend/app/services/item/item_catalog_svc.py`, `backend/app/services/item_master_svc.py`
- `.py:ItemPricingService`: `backend/app/services/item/__init__.py`, `backend/app/services/item/item_pricing_svc.py`, `backend/app/services/item_master_svc.py`
- `.py:ItemTrackingService`: `backend/app/services/item/__init__.py`, `backend/app/services/item/item_tracking_svc.py`, `backend/app/services/item_master_svc.py`
- `.py:SAPB1Connector`: `backend/app/services/databridge/__init__.py`, `backend/app/services/databridge/connectors/__init__.py`, `backend/app/services/databridge/connectors/sap_b1_connector.py`
- `.py:ShopifyConnector`: `backend/app/services/databridge/__init__.py`, `backend/app/services/databridge/connectors/__init__.py`, `backend/app/services/databridge/connectors/shopify_connector.py`
- `.py:TallyPrimeConnector`: `backend/app/services/databridge/__init__.py`, `backend/app/services/databridge/connectors/__init__.py`, `backend/app/services/databridge/connectors/tally_connector.py`
- `.py:UnicommerceConnector`: `backend/app/services/databridge/__init__.py`, `backend/app/services/databridge/connectors/__init__.py`, `backend/app/services/databridge/connectors/unicommerce_connector.py`
- `.py:UniversalItemMasterService`: `backend/app/services/item/__init__.py`, `backend/app/services/item_master_svc.py`
- `.py:VariantMatrixService`: `backend/app/services/item/__init__.py`, `backend/app/services/item/variant_matrix_svc.py`, `backend/app/services/item_master_svc.py`
- `.py:clean_num`: `scripts/harmonize_itemmasters_by_article.py`, `scripts/resolve_all_blanks.py`, `scripts/sync_all_itemmaster_excel_to_live.py`
- `.py:get_columns`: `scripts/audit_item_db.py`, `scripts/audit_item_master.py`, `scripts/audit_tax_invoices.py`
- `.py:mock_create_index`: `scripts/execute_canonical_comparison.py`, `scripts/live_production_schema_matrix.py`, `scripts/rigorous_ecom_schema_comparator.py`
- `.py:mock_create_table`: `scripts/execute_canonical_comparison.py`, `scripts/live_production_schema_matrix.py`, `scripts/rigorous_ecom_schema_comparator.py`
- `.py:normalized_color`: `backend/scripts/import_20260902_store_invoices.py`, `backend/scripts/update_20260902_dispatch_25_invoices.py`, `backend/scripts/verify_dispatch_update_parity.py`
- `.py:number_to_indian_words`: `backend/app/services/invoice_pdf_service.py`, `backend/scripts/update_20260902_dispatch_25_invoices.py`, `scripts/export_all_pos_to_pdf.py`
- `.py:process_file`: `scripts/fix_jsx_tags.py`, `scripts/fix_tsc_errors.py`, `scripts/restore_imports.py`
- `.py:run_headless_capture`: `scripts/capture_advance_knockoff_headless_evidence.py`, `scripts/capture_procurement_headless_evidence.py`, `scripts/capture_vendor_360_advance_knockoff_headless.py`
