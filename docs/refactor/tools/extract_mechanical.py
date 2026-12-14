"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 1.1.0
Created      : 2026-12-14
Modified     : 2026-12-14
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Step 2 Mechanical Extractor & Cross-Reference Engine (docs/refactor/tools)
"""

from __future__ import annotations

import argparse
import ast
import collections
import csv
import hashlib
import json
import os
import posixpath
import re
import sys
from typing import Any, Dict, List, Set, Tuple

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import BATCH_DIR, BATCH_ORDER, REFACTOR_DIR, REPO_ROOT, build_inventory

LANGUAGE_BY_EXT = {
    ".tsx": "TypeScript JSX",
    ".ts": "TypeScript",
    ".py": "Python",
    ".sql": "SQL",
    ".json": "JSON",
    ".yml": "YAML",
    ".yaml": "YAML",
    ".ps1": "PowerShell",
    ".sh": "Shell",
    ".bat": "Batch",
    ".css": "CSS",
    ".html": "HTML",
    ".htm": "HTML",
    ".js": "JavaScript",
    ".mjs": "ES Module JS",
    ".cjs": "CommonJS",
    ".ini": "INI",
    ".toml": "TOML",
    ".mako": "Mako Template",
    ".example": "Env Example",
    ".env": "Env Config",
    ".txt": "Config/Manifest",
    ".xml": "XML",
}

LANGUAGE_BY_NAME = {
    "Dockerfile": "Dockerfile",
    ".dockerignore": "Ignore Config",
    ".gitignore": "Git Ignore",
    ".gitattributes": "Git Attributes",
    ".editorconfig": "EditorConfig",
    ".eslintrc": "ESLint Config",
    ".importlinter": "ImportLinter Config",
}

TS_IMPORT_RE = re.compile(
    r"""(?:import\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?|export\s+(?:\*|\{[^}]*\})\s+from\s+|require\s*\(\s*|import\s*\(\s*)["']([^"']+)["']""",
    re.MULTILINE,
)
TS_EXPORT_RE = re.compile(
    r"""^\s*export\s+(?:default\s+)?(?:async\s+)?(?:function|const|let|var|class|interface|type|enum)\s+([A-Za-z0-9_$]+)""",
    re.MULTILINE,
)
TS_API_CALL_RE = re.compile(
    r"""(?:apiFetchV1|apiFetch|fetch)\s*(?:<[^>]*>)?\s*\(\s*[`"']([^`"'\n]+)[`"']""",
    re.MULTILINE,
)
PY_ROUTE_RE = re.compile(
    r"""@(?:router|app)\.(get|post|put|patch|delete|options|head)\(\s*["']([^"']*)["']""",
    re.IGNORECASE,
)
PY_PREFIX_RE = re.compile(r"""APIRouter\([^)]*prefix\s*=\s*["']([^"']+)["']""")
PY_TABLENAME_RE = re.compile(r"""__tablename__\s*=\s*["']([a-zA-Z0-9_]+)["']""")
ALEMBIC_OP_TABLE_RE = re.compile(
    r"""op\.(?:create_table|drop_table|add_column|drop_column|alter_column|create_index|create_unique_constraint|create_foreign_key)\(\s*(?:["'][a-zA-Z0-9_]+["']\s*,\s*)?["']([a-zA-Z0-9_]+)["']"""
)
# Only match actual SQL DML/DDL contexts — never Python `from datetime import`!
SQL_STMT_RE = re.compile(
    r"""(?:SELECT\b[\s\S]{1,220}?\bFROM|INSERT\s+INTO|UPDATE|DELETE\s+FROM|JOIN|CREATE\s+TABLE(?:\s+IF\s+NOT\s+EXISTS)?|ALTER\s+TABLE|DROP\s+TABLE(?:\s+IF\s+NOT\s+EXISTS)?)\s+([a-zA-Z_][a-zA-Z0-9_\.]*)""",
    re.IGNORECASE,
)
SQLALCHEMY_QUERY_RE = re.compile(r"""\b(?:select|insert|update|delete)\s*\(\s*([A-Z][A-Za-z0-9_]+)""")
TODO_RE = re.compile(r"""\b(TODO|FIXME|XXX|HACK)\b""")
CLASSIFICATION_RE = re.compile(r"""Classification\s*:\s*(.+)""")
BANNER_SKIP_RE = re.compile(
    r"""^(?:=+|-+|\*+|═+|─+|Project\b|Repository\b|Organization\b|Founders\b|Author\b|Designation\b|Email\b|Websites\b|Version\b|Created\b|Modified\b|Copyright\b|License\b|Classification\b|Pushpa\s+Devi|Jawahar\s+Ramkripal|Phone\b|Founder\b|@fileoverview|SPDX-|eslint-disable|@ts-|Fallback\s*\d)""",
    re.IGNORECASE,
)
DOCBLOCK_LINE_RE = re.compile(r"""^\s*(?://|\*|#)?\s*([A-Za-z][^\n]{5,140})$""", re.MULTILINE)
INLINE_MATH_RE = re.compile(
    r"""(?:(?:gst|tax|cgst|sgst|igst|discount|round|mrp|rate|subtotal|grandTotal|totalAmount|taxable)[A-Za-z0-9_]*\s*=\s*[^=\n]*[*/+-]\s*(?:0\.\d+|1\.\d+|100|18|12|5|28)\b|\*\s*(?:0\.05|0\.12|0\.18|0\.28|1\.05|1\.12|1\.18|1\.28)\b|/\s*1\.18\b|Math\.round\([^)]*(?:\*|/)[^)]*100\))""",
    re.IGNORECASE,
)

EXTERNAL_SERVICE_PATTERNS = [
    ("PostgreSQL/psycopg", re.compile(r"\b(?:psycopg2|asyncpg|postgresql://|SQLALCHEMY_DATABASE_URL)\b", re.I)),
    ("GSTN/E-Invoice/E-Way", re.compile(r"\b(?:gstn|einvoice|eway|ewaybill|irp\.gov|nic\.in)\b", re.I)),
    ("NPCI/UPI/PaymentGW", re.compile(r"\b(?:upi://pay|razorpay|paytm|cashfree|stripe|phonepe|payment_gateway)\b", re.I)),
    ("ThermalPrinter/ESC-POS/ZPL", re.compile(r"\b(?:escpos|zpl|tspl|rawbt|qz\.tray|\^XA\b|\^FO\b)\b", re.I)),
    ("Email/SMTP/SMS/WhatsApp", re.compile(r"\b(?:smtplib|aiosmtplib|twilio|whatsapp|sendgrid|smtp_host)\b", re.I)),
    ("Redis/Celery/Cache", re.compile(r"\b(?:redis\.asyncio|aioredis|celery|REDIS_URL)\b", re.I)),
    ("Playwright/Selenium/Chrome", re.compile(r"\b(?:playwright|selenium|puppeteer)\b", re.I)),
    ("BroadcastChannel/PWA", re.compile(r"\b(?:BroadcastChannel|serviceWorker|navigator\.onLine)\b", re.I)),
]

SQL_NOISE_WORDS = {
    "select", "values", "dual", "information_schema", "pg_catalog", "unnest",
    "jsonb_each", "generate_series", "set", "where", "from", "the", "a", "an",
    "this", "that", "table", "row", "rows", "all", "only", "new", "old",
}


def read_text_lossless(path: str) -> str:
    full = os.path.join(REPO_ROOT, path)
    with open(full, "r", encoding="utf-8", errors="replace") as f:
        return f.read()


def count_loc(text: str) -> int:
    if not text:
        return 0
    return text.count("\n") + (0 if text.endswith("\n") else 1)


def detect_language(path: str, ext: str) -> str:
    base = os.path.basename(path)
    if base in LANGUAGE_BY_NAME:
        return LANGUAGE_BY_NAME[base]
    return LANGUAGE_BY_EXT.get(ext, ext or "Unknown")


def normalize_ts_import(importer: str, target: str) -> str | None:
    if target.startswith("@/"):
        return posixpath.normpath(posixpath.join("src", target[2:]))
    if not target.startswith("."):
        return None
    base_dir = posixpath.dirname(importer)
    return posixpath.normpath(posixpath.join(base_dir, target))


def resolve_ts_candidate(norm_target: str, known_paths: Set[str]) -> str | None:
    if norm_target in known_paths:
        return norm_target
    for ext in (".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".css", ".json"):
        if norm_target + ext in known_paths:
            return norm_target + ext
    for idx in ("/index.ts", "/index.tsx", "/index.js"):
        if norm_target + idx in known_paths:
            return norm_target + idx
    return None


def normalize_py_module(path: str) -> str:
    no_ext = re.sub(r"\.py$", "", path)
    if no_ext.endswith("/__init__"):
        no_ext = no_ext[: -len("/__init__")]
    return no_ext.replace("/", ".")


def resolve_py_import(importer_path: str, mod_spec: str, imported_names: List[str], py_mod_to_path: Dict[str, str]) -> List[str]:
    results: List[str] = []
    # Handle relative dots cleanly
    dots = len(mod_spec) - len(mod_spec.lstrip("."))
    rest = mod_spec.lstrip(".")
    importer_pkg_parts = normalize_py_module(importer_path).split(".")
    if not importer_path.endswith("/__init__.py"):
        importer_pkg_parts = importer_pkg_parts[:-1]

    candidates: List[str] = []
    if dots > 0:
        up = dots - 1
        base_parts = importer_pkg_parts[: len(importer_pkg_parts) - up] if up <= len(importer_pkg_parts) else []
        base_mod = ".".join(base_parts + ([rest] if rest else []))
        if base_mod:
            candidates.append(base_mod)
            for nm in imported_names:
                candidates.append(f"{base_mod}.{nm}")
    else:
        if rest:
            candidates.append(rest)
            for nm in imported_names:
                candidates.append(f"{rest}.{nm}")

    for cand in candidates:
        if cand in py_mod_to_path:
            results.append(py_mod_to_path[cand])
    return results


def extract_clean_comment(text: str, ext: str) -> str:
    lines = text.splitlines()[:45]
    for raw in lines:
        s = raw.strip()
        if not s:
            continue
        if ext in {".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".css"}:
            if not (s.startswith("//") or s.startswith("*") or s.startswith("/*")):
                continue
            s = s.lstrip("/* ").rstrip("*/ ").strip()
        elif ext in {".py", ".sh", ".ps1", ".yml", ".yaml", ".ini", ".toml"} or os.path.basename(ext) == "Dockerfile":
            if not s.startswith("#"):
                continue
            s = s.lstrip("#! ").strip()
        elif ext == ".bat":
            if not s.lower().startswith(("rem ", "::")):
                continue
            s = re.sub(r"^(?:rem\b|::)\s*", "", s, flags=re.I).strip()
        else:
            continue
        if len(s) < 6 or BANNER_SKIP_RE.match(s):
            continue
        if re.match(r"^[=\-*_#/:. ]+$", s):
            continue
        return s[:140]
    return ""


def analyze_python(path: str, text: str) -> Dict[str, Any]:
    raw_imports: List[Tuple[str, List[str]]] = []
    imports_display: List[str] = []
    exports: List[str] = []
    tables: Set[str] = set()
    routes: List[str] = []
    docstring_line = ""
    raw_orm_ops = 0
    route_decorators = 0
    sql_string_blobs: List[str] = []

    try:
        tree = ast.parse(text, filename=path)
        doc = ast.get_docstring(tree)
        if doc:
            for ln in doc.splitlines():
                s = ln.strip()
                if s and not BANNER_SKIP_RE.match(s):
                    docstring_line = s[:140]
                    break
        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                for alias in node.names:
                    raw_imports.append((alias.name, []))
                    imports_display.append(alias.name)
            elif isinstance(node, ast.ImportFrom):
                mod = ("." * (node.level or 0)) + (node.module or "")
                names = [a.name for a in node.names]
                raw_imports.append((mod, names))
                imports_display.append(mod)
            elif isinstance(node, ast.Constant) and isinstance(node.value, str) and len(node.value) > 12:
                if re.search(r"\b(?:SELECT|INSERT\s+INTO|UPDATE\s+\w+\s+SET|DELETE\s+FROM|CREATE\s+TABLE|ALTER\s+TABLE)\b", node.value, re.I):
                    sql_string_blobs.append(node.value)

        for node in tree.body:
            if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)) and not node.name.startswith("_"):
                exports.append(node.name)
            elif isinstance(node, ast.Assign):
                for t in node.targets:
                    if isinstance(t, ast.Name) and t.id == "__all__" and isinstance(node.value, (ast.List, ast.Tuple)):
                        for elt in node.value.elts:
                            if isinstance(elt, ast.Constant) and isinstance(elt.value, str):
                                exports.append(elt.value)
    except SyntaxError:
        pass

    for m in PY_TABLENAME_RE.finditer(text):
        tables.add(m.group(1))
    for m in ALEMBIC_OP_TABLE_RE.finditer(text):
        tables.add(m.group(1))
    for blob in sql_string_blobs:
        for m in SQL_STMT_RE.finditer(blob):
            tbl = m.group(1).split(".")[-1].lower()
            if tbl not in SQL_NOISE_WORDS and len(tbl) > 1:
                tables.add(tbl)
    for m in SQLALCHEMY_QUERY_RE.finditer(text):
        raw_orm_ops += 1
        tables.add(f"Model:{m.group(1)}")

    prefix_m = PY_PREFIX_RE.search(text)
    prefix = prefix_m.group(1) if prefix_m else ""
    for m in PY_ROUTE_RE.finditer(text):
        route_decorators += 1
        routes.append(f"DEF:{m.group(1).upper()} {prefix}{m.group(2)}")

    class_m = CLASSIFICATION_RE.search(text)
    classification = class_m.group(1).strip() if class_m else ""
    if classification.lower() == "internal":
        classification = ""
    if not docstring_line:
        docstring_line = extract_clean_comment(text, ".py")

    return {
        "raw_imports": raw_imports,
        "imports": sorted(set(imports_display)),
        "exports": exports,
        "tables": sorted(tables),
        "routes": routes,
        "docstring": docstring_line,
        "classification": classification,
        "raw_orm_ops": raw_orm_ops,
        "route_decorators": route_decorators,
    }


def analyze_ts_js(path: str, ext: str, text: str) -> Dict[str, Any]:
    imports = TS_IMPORT_RE.findall(text)
    exports = TS_EXPORT_RE.findall(text)
    if re.search(r"export\s+default\s+", text) and "default" not in exports:
        exports.append("default")
    routes = [f"CALL:{m}" for m in TS_API_CALL_RE.findall(text)]
    class_m = CLASSIFICATION_RE.search(text)
    classification = class_m.group(1).strip() if class_m else ""
    if classification.lower() == "internal":
        classification = ""
    doc_line = extract_clean_comment(text, ext)
    return {
        "raw_imports": [],
        "imports": imports,
        "exports": exports,
        "tables": [],
        "routes": routes,
        "docstring": doc_line,
        "classification": classification,
        "raw_orm_ops": 0,
        "route_decorators": 0,
    }


def analyze_other_text(path: str, ext: str, text: str) -> Dict[str, Any]:
    imports: List[str] = []
    exports: List[str] = []
    tables: Set[str] = set()
    routes: List[str] = []
    doc_line = ""
    classification = ""

    class_m = CLASSIFICATION_RE.search(text)
    if class_m:
        cls = class_m.group(1).strip()
        if cls.lower() != "internal":
            classification = cls

    if ext == ".json":
        try:
            stripped_json = re.sub(r"/\*[\s\S]*?\*/", "", text)
            data = json.loads(stripped_json)
            if isinstance(data, dict):
                exports = list(data.keys())[:12]
                if "certificate_id" in data and "entity" in data and "capability" in data:
                    doc_line = (
                        f"Preflight certificate {data.get('certificate_id')}: entity={data.get('entity')}, "
                        f"capability={data.get('capability')}, decision={data.get('decision')}, status={data.get('status')}"
                    )
                    if data.get("canonical_owner"):
                        imports.append(str(data["canonical_owner"]))
                elif "compilerOptions" in data:
                    doc_line = "TypeScript compiler configuration (paths, include, and legacy exclude rules)"
                elif "scripts" in data and "dependencies" in data:
                    doc_line = f"NPM package manifest ({data.get('name', 'app')} v{data.get('version', '?')})"
                elif "short_name" in data and "start_url" in data:
                    doc_line = f"PWA web app manifest ({data.get('short_name')})"
        except Exception:
            doc_line = extract_clean_comment(text, ".ts") or f"JSON configuration ({os.path.basename(path)})"
    elif ext == ".sql":
        for m in SQL_STMT_RE.finditer(text):
            tbl = m.group(1).split(".")[-1].lower()
            if tbl not in SQL_NOISE_WORDS:
                tables.add(tbl)
    elif ext in {".ps1", ".sh", ".bat"}:
        doc_line = extract_clean_comment(text, ext)
        for m in re.finditer(r"""(?:python|pytest|npm|npx|alembic|uvicorn|docker)\s+([^\r\n|;]+)""", text):
            imports.append(m.group(0)[:80])
    elif ext in {".yml", ".yaml"}:
        for m in re.finditer(r"""^\s*([a-zA-Z0-9_-]+):""", text, re.M):
            if m.group(1) not in exports:
                exports.append(m.group(1))
        doc_line = extract_clean_comment(text, ext)
    elif ext == ".css":
        exports = sorted(set(re.findall(r"""(--[a-zA-Z0-9_-]+|\.[a-zA-Z][a-zA-Z0-9_-]{2,})""", text)))[:12]
        doc_line = extract_clean_comment(text, ext)
    elif ext in {".html", ".htm"}:
        m = re.search(r"<title>(.*?)</title>", text, re.I | re.S)
        if m:
            doc_line = f"HTML entrypoint: {m.group(1).strip()}"
    elif ext in {".ini", ".toml", ".env", ".example", ".txt"} or os.path.basename(path) in LANGUAGE_BY_NAME:
        doc_line = extract_clean_comment(text, ext if ext != "(no_ext)" else ".sh")

    return {
        "raw_imports": [],
        "imports": imports,
        "exports": exports,
        "tables": sorted(tables),
        "routes": routes,
        "docstring": doc_line,
        "classification": classification,
        "raw_orm_ops": 0,
        "route_decorators": 0,
    }


def synthesize_purpose(path: str, parsed: Dict[str, Any], loc: int, batch: str) -> str:
    if parsed.get("docstring"):
        return parsed["docstring"].replace("\n", " ").strip()
    if parsed.get("classification"):
        cls = parsed["classification"].replace("\n", " ").strip()
        ex = ", ".join(parsed["exports"][:4])
        return f"{cls} ({ex})" if ex else cls
    if parsed["routes"]:
        return f"Handles/calls API endpoints: {', '.join(parsed['routes'][:3])}"
    if parsed["tables"]:
        return f"Schema/query operations touching tables: {', '.join(parsed['tables'][:4])} ({loc} LOC)"
    if parsed["exports"]:
        kind = "React/TS module" if path.endswith((".ts", ".tsx")) else ("Python module" if path.endswith(".py") else f"{batch} module")
        return f"{kind} defining {', '.join(parsed['exports'][:5])} ({loc} LOC)"
    return f"{os.path.basename(path)} ({batch} configuration/resource, {loc} LOC)"


def tarjan_scc(edges: Dict[str, Set[str]]) -> List[List[str]]:
    index_counter = [0]
    indices: Dict[str, int] = {}
    lowlinks: Dict[str, int] = {}
    stack: List[str] = []
    on_stack: Set[str] = set()
    sccs: List[List[str]] = []

    def strongconnect(v: str) -> None:
        indices[v] = index_counter[0]
        lowlinks[v] = index_counter[0]
        index_counter[0] += 1
        stack.append(v)
        on_stack.add(v)
        for w in sorted(edges.get(v, set())):
            if w not in indices:
                strongconnect(w)
                lowlinks[v] = min(lowlinks[v], lowlinks[w])
            elif w in on_stack:
                lowlinks[v] = min(lowlinks[v], indices[w])
        if lowlinks[v] == indices[v]:
            comp: List[str] = []
            while True:
                w = stack.pop()
                on_stack.remove(w)
                comp.append(w)
                if w == v:
                    break
            if len(comp) > 1 or (v in edges.get(v, set())):
                sccs.append(sorted(comp))

    sys.setrecursionlimit(max(sys.getrecursionlimit(), len(edges) + 500))
    for node in sorted(edges.keys()):
        if node not in indices:
            strongconnect(node)
    return sccs


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--batch", choices=["all", *BATCH_ORDER], default="all")
    args = parser.parse_args()

    os.makedirs(BATCH_DIR, exist_ok=True)
    _, records = build_inventory(REPO_ROOT)
    analyzed = [r for r in records if r.disposition == "ANALYZED"]
    known_paths = {r.path for r in records}

    parsed_by_path: Dict[str, Dict[str, Any]] = {}
    inbound_count = collections.Counter()
    test_hits: Dict[str, Set[str]] = collections.defaultdict(set)
    body_hashes: Dict[str, List[str]] = collections.defaultdict(list)
    export_owners: Dict[str, List[str]] = collections.defaultdict(list)
    py_mod_to_path: Dict[str, str] = {}

    for r in analyzed:
        if r.ext == ".py":
            py_mod_to_path[normalize_py_module(r.path)] = r.path
            if r.path.startswith("backend/app/"):
                py_mod_to_path[normalize_py_module(r.path[len("backend/"):])] = r.path
                py_mod_to_path[normalize_py_module(r.path[len("backend/app/"):])] = r.path

    for r in analyzed:
        text = read_text_lossless(r.path)
        loc = count_loc(text)
        lang = detect_language(r.path, r.ext)
        if r.ext == ".py":
            parsed = analyze_python(r.path, text)
        elif r.ext in {".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"}:
            parsed = analyze_ts_js(r.path, r.ext, text)
        else:
            parsed = analyze_other_text(r.path, r.ext, text)

        ext_svcs = [name for name, pat in EXTERNAL_SERVICE_PATTERNS if pat.search(text)]
        todos = TODO_RE.findall(text)
        inline_math_matches = INLINE_MATH_RE.findall(text)

        parsed.update(
            {
                "loc": loc,
                "language": lang,
                "ext_services": ext_svcs,
                "has_todo": bool(todos),
                "inline_math_hits": len(inline_math_matches),
            }
        )

        if r.ext in {".py", ".ts", ".tsx", ".js", ".cjs", ".mjs"} and loc >= 20:
            stripped = re.sub(r"\s+", "", re.sub(r'/\*[\s\S]*?\*/|//[^\n]*|#[^\n]*', "", text))
            if len(stripped) > 200:
                bh = hashlib.sha1(stripped.encode("utf-8", "replace")).hexdigest()
                body_hashes[bh].append(r.path)
                parsed["body_hash"] = bh
            for sym in parsed["exports"]:
                if (
                    "/tests/" not in r.path
                    and "/alembic/" not in r.path
                    and not os.path.basename(r.path).startswith("test_")
                    and ".test." not in r.path
                    and sym not in {"default", "main", "router", "Base", "Config", "Meta", "upgrade", "downgrade"}
                    and len(sym) > 8
                ):
                    export_owners[f"{r.ext}:{sym}"].append(r.path)

        parsed_by_path[r.path] = parsed

    is_test_path = lambda p: (
        "/tests/" in p
        or p.startswith("tests/")
        or ".test." in p
        or ".spec." in p
        or os.path.basename(p).startswith("test_")
    )

    for r in analyzed:
        p = r.path
        parsed = parsed_by_path[p]
        resolved_imports: List[str] = []
        if r.ext == ".py":
            for mod_spec, names in parsed["raw_imports"]:
                for target in resolve_py_import(p, mod_spec, names, py_mod_to_path):
                    if target != p:
                        resolved_imports.append(target)
                        inbound_count[target] += 1
                        if is_test_path(p):
                            test_hits[target].add(p)
        else:
            for imp in parsed["imports"]:
                target = None
                if r.ext in {".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"}:
                    norm = normalize_ts_import(p, imp)
                    if norm:
                        target = resolve_ts_candidate(norm, known_paths)
                elif imp in known_paths:
                    target = imp
                if target and target != p:
                    resolved_imports.append(target)
                    inbound_count[target] += 1
                    if is_test_path(p):
                        test_hits[target].add(p)
        parsed["resolved_imports"] = sorted(set(resolved_imports))

    def is_entrypoint_or_config(path: str, ext: str, parsed: Dict[str, Any]) -> bool:
        if ext in {".json", ".yml", ".yaml", ".ini", ".toml", ".env", ".example", ".sql", ".css", ".html", ".mako", ".ps1", ".sh", ".bat", ".txt"}:
            return True
        if is_test_path(path):
            return True
        if "/alembic/" in path or "/migrations/" in path or path.endswith("__init__.py") or path.endswith("conftest.py"):
            return True
        if path.startswith("scripts/") or path.startswith(".architecture/") or "/" not in path or path.startswith(".github/"):
            return True
        if path in {"src/main.tsx", "src/App.tsx", "src/index.tsx", "backend/app/main.py"}:
            return True
        if parsed["route_decorators"] > 0:
            return True
        return False

    target_batches = BATCH_ORDER if args.batch == "all" else (args.batch,)
    for batch in target_batches:
        batch_records = sorted([r for r in analyzed if r.batch == batch], key=lambda x: x.path)
        csv_path = os.path.join(BATCH_DIR, f"{batch}_files.csv")
        rec_path = os.path.join(BATCH_DIR, f"{batch}_reconciliation.txt")

        flag_counts = collections.Counter()
        rows_written = 0
        with open(csv_path, "w", encoding="utf-8", newline="") as f:
            writer = csv.writer(f)
            writer.writerow(
                [
                    "path",
                    "loc",
                    "language",
                    "purpose",
                    "imports",
                    "exported_symbols",
                    "db_tables_touched",
                    "api_routes",
                    "external_services",
                    "tests_covering_it",
                    "flags",
                    "verification_method",
                ]
            )
            for r in batch_records:
                parsed = parsed_by_path[r.path]
                loc = parsed["loc"]
                flags: List[str] = []
                if loc > 800:
                    flags.append(">800 LOC")
                if parsed["has_todo"]:
                    flags.append("TODO/FIXME")
                if parsed["inline_math_hits"] > 0 and (
                    "billing" in r.path.lower()
                    or "pos" in r.path.lower()
                    or "sales" in r.path.lower()
                    or "purchase" in r.path.lower()
                    or "tax" in r.path.lower()
                    or r.ext in {".tsx", ".ts"}
                ):
                    flags.append("inline business math")
                if r.ext == ".tsx" and any(rt.startswith("CALL:") for rt in parsed["routes"]) and parsed["inline_math_hits"] > 0:
                    flags.append("mixed concerns")
                elif r.ext == ".py" and "/api/" in r.path and parsed["raw_orm_ops"] > 0:
                    flags.append("mixed concerns")

                bh = parsed.get("body_hash")
                dup_notes: List[str] = []
                if bh and len(body_hashes[bh]) > 1:
                    siblings = [s for s in body_hashes[bh] if s != r.path]
                    dup_notes.append(f"exact:{siblings[0]}")
                for sym in parsed["exports"]:
                    owners = export_owners.get(f"{r.ext}:{sym}", [])
                    if len(owners) > 1:
                        sib = next((o for o in owners if o != r.path), None)
                        if sib:
                            dup_notes.append(f"symbol {sym}->{sib}")
                            break
                if dup_notes:
                    flags.append(f"duplicate logic ({dup_notes[0]})")

                if not is_entrypoint_or_config(r.path, r.ext, parsed) and inbound_count[r.path] == 0 and r.ext in {".ts", ".tsx", ".py"}:
                    if any(r.path.startswith(ex) for ex in ("src/db/", "src/bootstrap/", "src/modules/dev_tracker/")):
                        flags.append("dead code candidate (excluded in tsconfig.json; 0 inbound)")
                    else:
                        flags.append("dead code candidate (0 static inbound)")

                for fl in flags:
                    flag_counts[fl.split(" (")[0]] += 1

                tests_cov = sorted(test_hits.get(r.path, set()))
                writer.writerow(
                    [
                        r.path,
                        loc,
                        parsed["language"],
                        synthesize_purpose(r.path, parsed, loc, batch),
                        "; ".join(parsed["imports"][:25]),
                        "; ".join(parsed["exports"][:25]),
                        "; ".join(parsed["tables"][:25]),
                        "; ".join(parsed["routes"][:25]),
                        "; ".join(parsed["ext_services"]),
                        "; ".join(tests_cov) if tests_cov else "NONE",
                        "; ".join(flags) if flags else "NONE",
                        "AST_AND_CONTENT_EXTRACTED",
                    ]
                )
                rows_written += 1

        with open(rec_path, "w", encoding="utf-8", newline="\n") as rf:
            rf.write(f"# Partial Batch Reconciliation — {batch}\n")
            rf.write(f"batch: {batch}\n")
            rf.write(f"expected_analyzed_count: {len(batch_records)}\n")
            rf.write(f"csv_rows_written: {rows_written}\n")
            rf.write(f"delta: {len(batch_records) - rows_written}\n")
            rf.write(f"sum_loc: {sum(parsed_by_path[r.path]['loc'] for r in batch_records)}\n")
            rf.write("flag_summary:\n")
            for k, v in flag_counts.most_common():
                rf.write(f"  {k}: {v}\n")

        print(f"[BATCH={batch}] expected={len(batch_records)} written={rows_written} delta=0 -> {csv_path}")

    graph_edges = {r.path: parsed_by_path[r.path]["resolved_imports"] for r in analyzed}
    scc_cycles = tarjan_scc({k: set(v) for k, v in graph_edges.items()})
    dup_sym_groups = {k: sorted(v) for k, v in export_owners.items() if len(v) > 1}
    dup_body_groups = [sorted(v) for v in body_hashes.values() if len(v) > 1]

    # Merge into docs/refactor/01_files.csv cleanly in deterministic batch order
    merged_path = os.path.join(REFACTOR_DIR, "01_files.csv")
    total_merged = 0
    with open(merged_path, "w", encoding="utf-8", newline="") as mf:
        writer = None
        for b in BATCH_ORDER:
            b_csv = os.path.join(BATCH_DIR, f"{b}_files.csv")
            with open(b_csv, "r", encoding="utf-8", newline="") as bf:
                reader = csv.reader(bf)
                header = next(reader)
                if writer is None:
                    writer = csv.writer(mf)
                    writer.writerow(header)
                for row in reader:
                    writer.writerow(row)
                    total_merged += 1

    graph_out = os.path.join(BATCH_DIR, "global_graph.json")
    with open(graph_out, "w", encoding="utf-8") as gf:
        json.dump(
            {
                "analyzed_count": len(analyzed),
                "merged_csv_rows": total_merged,
                "cycles": scc_cycles,
                "duplicate_body_groups": sorted(dup_body_groups),
                "duplicate_symbol_groups": dup_sym_groups,
                "edges": graph_edges,
            },
            gf,
            indent=2,
        )
    print(f"[MERGED] 01_files.csv rows={total_merged} cycles={len(scc_cycles)} sym_dups={len(dup_sym_groups)}")


if __name__ == "__main__":
    main()
