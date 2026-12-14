"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 1.0.0
Created      : 2026-12-14
Modified     : 2026-12-14
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Phase 0 Repository Inventory & Classification Rules
"""

from __future__ import annotations

import os
import subprocess
from dataclasses import dataclass
from typing import List, Tuple

REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
REFACTOR_DIR = os.path.join(REPO_ROOT, "docs", "refactor")
BATCH_DIR = os.path.join(REFACTOR_DIR, "batches")

BATCH_ORDER = ("src", "backend", "scripts", ".architecture", "other")

BINARY_MEDIA_OFFICE_EXTS = {
    ".gif",
    ".png",
    ".jpg",
    ".jpeg",
    ".webp",
    ".ico",
    ".mp4",
    ".svg",
    ".woff",
    ".woff2",
    ".ttf",
    ".xlsx",
    ".xls",
    ".pdf",
    ".pptx",
    ".docx",
    ".exe",
    ".blf",
    ".prn",
    ".chm",
    ".chw",
    ".hhc",
    ".hhk",
    ".glo",
    ".brs",
    ".lng",
}

TEXT_DOC_SNAPSHOT_EXTS = {
    ".md",
    ".csv",
    ".tsv",
    ".txt",
}

KEEP_TXT_FILES = {
    "backend/requirements.txt",
    "backend/dev.txt",
    "backend/production.txt",
}

STATIC_ARTIFACT_ROOTS = (
    "artifacts/",
    "audit/",
    "reports/",
    "Manuals/",
    "myImages/",
    "TT/",
    "backend/archive/",
    "backend/artifacts/",
    "backend/app/logs/",
    "backend/docs/",
)

LEGAL_ROOT_NAMES = {"COPYING", "NOTICE"}


@dataclass(frozen=True)
class InventoryRecord:
    path: str
    top_dir: str
    batch: str
    ext: str
    disposition: str  # ANALYZED | EXCLUDED | UNCLASSIFIED | NOT_ANALYZED
    category: str
    reason: str


def git_ls_files(repo_root: str = REPO_ROOT) -> List[str]:
    """Return exact zero-delimited UTF-8 list of all git-tracked files."""
    raw = subprocess.check_output(
        ["git", "-c", "core.quotePath=false", "ls-files", "-z"],
        cwd=repo_root,
    )
    return [item.decode("utf-8", "replace") for item in raw.split(b"\0") if item]


def get_batch(path: str) -> str:
    top = path.split("/", 1)[0] if "/" in path else "(root)"
    return top if top in {"src", "backend", "scripts", ".architecture"} else "other"


def get_top_dir(path: str) -> str:
    return path.split("/", 1)[0] if "/" in path else "(root)"


def get_ext(path: str) -> str:
    _, ext = os.path.splitext(path)
    return ext.lower() if ext else "(no_ext)"


def classify_inventory_item(path: str) -> InventoryRecord:
    """Deterministic disposition for every tracked file in git ls-files."""
    top_dir = get_top_dir(path)
    batch = get_batch(path)
    ext = get_ext(path)
    base = os.path.basename(path)

    # 1. Legacy vendor decompiled help dump (shoper9 / shoper9pos)
    if top_dir in {"shoper9", "shoper9pos"}:
        return InventoryRecord(
            path=path,
            top_dir=top_dir,
            batch=batch,
            ext=ext,
            disposition="EXCLUDED",
            category="LEGACY_VENDOR_HELP_DUMP",
            reason="Decompiled Shoper9 RoboHelp/CHM help dump (static HTML, GIF, CHM metadata); not SMRITI runtime code",
        )

    # 2. Lockfile
    if base == "package-lock.json":
        return InventoryRecord(
            path=path,
            top_dir=top_dir,
            batch=batch,
            ext=ext,
            disposition="EXCLUDED",
            category="LOCKFILE",
            reason="Deterministic npm lockfile; dependency graph summarized from package.json",
        )

    # 3. Binary / media / spreadsheet / print binaries
    if ext in BINARY_MEDIA_OFFICE_EXTS:
        return InventoryRecord(
            path=path,
            top_dir=top_dir,
            batch=batch,
            ext=ext,
            disposition="EXCLUDED",
            category="BINARY_MEDIA_OFFICE_PRINT_ASSET",
            reason=f"Binary, media, office, or raw printer asset ({ext}); not executable source/config",
        )

    # 4. Dependency txt manifests inside backend/ MUST be analyzed
    if path in KEEP_TXT_FILES:
        return InventoryRecord(
            path=path,
            top_dir=top_dir,
            batch=batch,
            ext=ext,
            disposition="ANALYZED",
            category="DEPENDENCY_MANIFEST",
            reason="Python package dependency manifest",
        )

    # 5. Legal root docs
    if path in LEGAL_ROOT_NAMES:
        return InventoryRecord(
            path=path,
            top_dir=top_dir,
            batch=batch,
            ext=ext,
            disposition="EXCLUDED",
            category="DOCUMENTATION_AND_LEGAL",
            reason="Static copyright/legal text",
        )

    # 6. .gitkeep placeholder
    if base == ".gitkeep":
        return InventoryRecord(
            path=path,
            top_dir=top_dir,
            batch=batch,
            ext=ext,
            disposition="EXCLUDED",
            category="REPO_PLACEHOLDER",
            reason="Empty Git directory tracking placeholder",
        )

    # 7. Historical/audit/log snapshots inside static artifact dirs
    if any(path.startswith(prefix) for prefix in STATIC_ARTIFACT_ROOTS):
        return InventoryRecord(
            path=path,
            top_dir=top_dir,
            batch=batch,
            ext=ext,
            disposition="EXCLUDED",
            category="AUDIT_ARCHIVE_LOG_SNAPSHOT",
            reason="Static historical archive, audit output, log, or statutory vault artifact",
        )

    # 8. Pure markdown/text/csv/tsv documentation & exported reports (except runtime code)
    if ext in TEXT_DOC_SNAPSHOT_EXTS:
        return InventoryRecord(
            path=path,
            top_dir=top_dir,
            batch=batch,
            ext=ext,
            disposition="EXCLUDED",
            category="DOCUMENTATION_OR_DATA_SNAPSHOT",
            reason=f"Documentation markdown, log text, or CSV/TSV export snapshot ({ext})",
        )

    # 8b. Runtime Shoper9 parameter & canonical-mapping blueprints consumed by system_parameter.py & v1472
    if path.startswith("docs/legacy_blueprints/shoper9/") and ext == ".json":
        return InventoryRecord(
            path=path,
            top_dir=top_dir,
            batch=batch,
            ext=ext,
            disposition="ANALYZED",
            category="RUNTIME_BLUEPRINT_DATA",
            reason="Generated by scripts/shoper9_blueprint_parser.py and loaded at runtime by backend/app/services/system_parameter.py and v1472 migration",
        )

    # 9. Non-executable documentation exports inside docs/ (HTML presentations, legacy blueprints, mocks)
    if top_dir == "docs" and ext in {".html", ".htm", ".json", ".sql"}:
        return InventoryRecord(
            path=path,
            top_dir=top_dir,
            batch=batch,
            ext=ext,
            disposition="EXCLUDED",
            category="DOCUMENTATION_AND_LEGACY_BLUEPRINT",
            reason=f"Archived documentation SQL, JSON reference blueprint, or presentation HTML under docs/ ({ext})",
        )

    # 10. Root diagnostic/mock HTML & dry-run JSON/UX audit artifacts
    if path in {
        "invoice_TT2026-2027-138.html",
        "sales_order_stitch_mock.html",
        "legacy_products_dry_run_report.json",
        "UX_FIELD_GOVERNANCE_AUDIT.json",
    }:
        return InventoryRecord(
            path=path,
            top_dir=top_dir,
            batch=batch,
            ext=ext,
            disposition="EXCLUDED",
            category="GENERATED_AUDIT_OR_MOCK_HTML",
            reason="Generated governance/dry-run report or static HTML invoice/stitch mock",
        )

    # Everything else (all src/, backend/ runtime+alembic+tests+configs, scripts/, .architecture/, CI, root scripts/configs, tests/)
    return InventoryRecord(
        path=path,
        top_dir=top_dir,
        batch=batch,
        ext=ext,
        disposition="ANALYZED",
        category="SOURCE_CONFIG_OR_CERTIFICATE",
        reason="In-scope source, test, CI, script, config, or .architecture certificate",
    )


def build_inventory(repo_root: str = REPO_ROOT) -> Tuple[List[str], List[InventoryRecord]]:
    raw_paths = git_ls_files(repo_root)
    records = [classify_inventory_item(p) for p in raw_paths]
    return raw_paths, records
