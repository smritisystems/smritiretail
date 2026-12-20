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


def test_deps_and_security_matrix_cycle1_broken():
    from app.api.deps import TenantContext as DepsTenantContext
    from app.core.security_matrix import TenantContext as SecurityTenantContext
    from app.core.tenant_context import TenantContext as LeafTenantContext

    assert DepsTenantContext is LeafTenantContext
    assert SecurityTenantContext is LeafTenantContext

    sec_src = _read("backend/app/core/security_matrix.py")
    assert "from ..api.deps" not in sec_src
    assert "from .tenant_context import TenantContext" in sec_src


def test_lifecycle_handlers_decoupled_from_eager_domain_imports():
    handler_dir = ROOT / "backend/app/services/lifecycle/handlers"
    for path in sorted(handler_dir.glob("*.py")):
        if path.name == "__init__.py":
            continue
        tree = ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
        for node in tree.body:
            if isinstance(node, ast.ImportFrom):
                mod = node.module or ""
                assert not mod.startswith("app.services."), (
                    f"Eager top-level domain import '{mod}' in {path.name}; use LifecycleRegistry.resolve_service"
                )
                assert mod != "app.api.deps", (
                    f"Handler {path.name} imports app.api.deps; use app.core.tenant_context"
                )


def test_lifecycle_registry_service_override_resolution():
    from app.services.lifecycle.registry import LifecycleRegistry

    sentinel = object()
    key = "_test_sentinel_domain_service"
    try:
        LifecycleRegistry.register_service(key, sentinel)
        assert LifecycleRegistry.resolve_service(key, "nonexistent.module", "Missing") is sentinel
    finally:
        LifecycleRegistry._services.pop(key, None)
