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


def test_masters_router_has_zero_direct_orm_calls():
    sqlalchemy_fns = {"select", "update", "delete", "insert"}
    session_methods = {"execute", "commit", "flush", "add"}
    rel_path = "backend/app/api/v1/masters.py"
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


def test_doc_studio_and_f2_origin_contract():
    doc_src = _read("src/components/global/document/DocStudioScreen.tsx")
    engine_src = _read("src/components/global/document/docStudioEngine.ts")
    f2_src = _read("src/context/F2DispatcherContext.tsx")

    assert "./docStudioEngine.ts" in doc_src
    assert "apiFetchV1" not in doc_src
    assert "export function computeDocStudioTotals(" in engine_src
    assert "export async function lookupDocStudioProduct(" in engine_src
    assert "originFallbackLocatorRef" in f2_src
    assert "el.isConnected" in f2_src
