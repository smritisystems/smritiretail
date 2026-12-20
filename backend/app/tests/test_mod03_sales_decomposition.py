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
import pathlib

ROOT = pathlib.Path(__file__).resolve().parents[3]


def _read(rel_path: str) -> str:
    return (ROOT / rel_path).read_text(encoding="utf-8")


def _extract_service_imports(rel_path: str, tracked: set[str]) -> set[str]:
    tree = ast.parse(_read(rel_path), filename=rel_path)
    deps: set[str] = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.ImportFrom):
            mod = node.module or ""
            # Only match relative imports within backend/app/services (level == 1)
            # or explicit app.services.<mod> imports (never ..schemas.<mod> or ..models.<mod>).
            if node.level == 1 and mod in tracked:
                deps.add(mod)
            elif node.level == 0 and mod.startswith(("app.services.", "backend.app.services.")):
                tail = mod.split(".")[-1]
                if tail in tracked:
                    deps.add(tail)
            elif (node.level == 1 and not mod) or mod == "app.services":
                for alias in node.names:
                    if alias.name in tracked:
                        deps.add(alias.name)
    return deps


def test_sales_cycle4_broken_strict_dag():
    tracked = {
        "canonical_sales_writer",
        "customer_po",
        "sales",
        "source_billing",
        "customer_po_policy",
        "sales_invoice_ingress",
    }
    graph = {
        name: _extract_service_imports(f"backend/app/services/{name}.py", tracked) - {name}
        for name in tracked
    }

    # Verify DFS has zero cycles across the 6 modules
    visiting: set[str] = set()
    visited: set[str] = set()

    def dfs(node: str, path: list[str]) -> None:
        visiting.add(node)
        for nxt in graph[node]:
            assert nxt not in visiting, f"Circular import detected: {' -> '.join(path + [nxt])}"
            if nxt not in visited:
                dfs(nxt, path + [nxt])
        visiting.remove(node)
        visited.add(node)

    for module in tracked:
        if module not in visited:
            dfs(module, [module])

    # Explicit structural assertions
    assert "customer_po" not in graph["canonical_sales_writer"]
    assert "sales" not in graph["customer_po"]
    assert "sales" not in graph["source_billing"]
    assert "sales_invoice_ingress" in graph["customer_po"]
    assert "sales_invoice_ingress" in graph["source_billing"]


def test_sales_and_dispatch_routers_have_zero_direct_orm_calls():
    sqlalchemy_fns = {"select", "update", "delete", "insert"}
    session_methods = {"execute", "commit", "flush", "add"}
    for rel_path in ("backend/app/api/v1/sales.py", "backend/app/api/v1/dispatch_invoicing.py"):
        tree = ast.parse(_read(rel_path), filename=rel_path)
        hits = []
        for node in ast.walk(tree):
            if isinstance(node, ast.Call):
                fn = node.func
                if isinstance(fn, ast.Name) and fn.id in sqlalchemy_fns:
                    hits.append((node.lineno, fn.id))
                elif isinstance(fn, ast.Attribute) and fn.attr in session_methods:
                    if isinstance(fn.value, ast.Name) and fn.value.id in {"db", "session"}:
                        hits.append((node.lineno, f"{fn.value.id}.{fn.attr}"))
        assert not hits, f"Direct ORM/session calls found in {rel_path}: {hits}"


def test_sales_frontend_extracted_helpers_preserve_exports():
    studio_src = _read("src/components/SalesStudioTab.tsx")
    sofp_src = _read("src/components/sales/SalesOrderFormPremium.tsx")
    csv_helper_src = _read("src/components/sales/salesStudioCsvImport.ts")
    so_helper_src = _read("src/components/sales/salesOrderTypesAndHelpers.ts")

    assert "./sales/salesStudioCsvImport" in studio_src
    assert "export function parseCSV" in csv_helper_src
    assert "export function processParsedRows" in csv_helper_src

    assert "./salesOrderTypesAndHelpers" in sofp_src
    assert "export type {" in sofp_src and "SalesOrderFormData" in sofp_src
    assert "export const getSalesOrderSummary" in so_helper_src
