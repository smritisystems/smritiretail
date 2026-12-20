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


def test_billing_and_pos_routers_have_zero_direct_orm_calls():
    sqlalchemy_fns = {"select", "update", "delete", "insert"}
    session_methods = {"execute", "commit", "flush", "add"}
    for rel_path in ("backend/app/api/v1/billing.py", "backend/app/api/v1/pos.py"):
        tree = ast.parse(_read(rel_path), filename=rel_path)
        hits = []
        for node in ast.walk(tree):
            if isinstance(node, ast.Call):
                fn = node.func
                if isinstance(fn, ast.Name) and fn.id in sqlalchemy_fns:
                    hits.append((node.lineno, fn.id))
                elif isinstance(fn, ast.Attribute) and fn.attr in session_methods:
                    if isinstance(fn.value, ast.Name) and fn.value.id in {"db", "session", "control_db"}:
                        hits.append((node.lineno, f"{fn.value.id}.{fn.attr}"))
        assert not hits, f"Direct ORM/session calls found in {rel_path}: {hits}"


def test_billing_calculation_adapter_shared_and_reexported():
    adapter_src = _read("src/components/billing/billingCalculationAdapter.ts")
    term_src = _read("src/components/billing/BillingTerm.tsx")
    studio_src = _read("src/components/billing/SmritiBillingStudio.tsx")

    assert "export function computeBillingTotals(" in adapter_src
    assert "export function recomputeBillingCartForCustomer(" in adapter_src
    assert "export function mapSalesFactorsToAdjustmentRows(" in adapter_src

    assert "./billingCalculationAdapter.ts" in term_src
    assert "export { DEFAULT_TRANSPORTER_ROWS, DEFAULT_ADDON_ROWS, mapSalesFactorsToAdjustmentRows }" in term_src
    assert "resolveLiveShiftRegisterState(shifts, profiles)" in term_src
    assert '"REG-01 · Shift Active"' not in term_src

    assert "./billingCalculationAdapter.ts" in studio_src
    assert "export { computeBillingTotals }" in studio_src
