"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 6.31.0
Created      : 2026-09-16
Modified     : 2026-09-17
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Governance & DevOps Tooling
"""

import argparse
import json
import re
import sys
from datetime import date
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent

PACKAGE_JSON_PATH = ROOT_DIR / "package.json"
PACKAGE_LOCK_PATH = ROOT_DIR / "package-lock.json"
CONFIG_PY_PATH = ROOT_DIR / "backend" / "app" / "core" / "config.py"
FRONTEND_VERSION_PATH = ROOT_DIR / "src" / "config" / "version.ts"
CHANGELOG_PATH = ROOT_DIR / "CHANGELOG.md"

SEMVER_PATTERN = re.compile(r"^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$")
CHANGELOG_HEADING_PATTERN = re.compile(
    r"^#{2,3}\s*\[(\d+\.\d+\.\d+)\]", re.MULTILINE
)


def _read_text(path: Path) -> str:
    return path.read_bytes().decode("utf-8")


def _write_text(path: Path, content: str) -> None:
    path.write_bytes(content.encode("utf-8"))


def _require_semver(version: str) -> tuple[int, int, int]:
    match = SEMVER_PATTERN.fullmatch(version)
    if not match:
        raise ValueError(f"Version must be a semantic X.Y.Z value, got '{version}'.")
    return tuple(int(part) for part in match.groups())


def get_package_json_version() -> str:
    return json.loads(_read_text(PACKAGE_JSON_PATH)).get("version", "")


def get_package_lock_version() -> str:
    data = json.loads(_read_text(PACKAGE_LOCK_PATH))
    return data.get("packages", {}).get("", {}).get("version", "")


def get_package_lock_top_level_version() -> str:
    data = json.loads(_read_text(PACKAGE_LOCK_PATH))
    return data.get("version", "")


def get_config_py_version() -> str:
    content = _read_text(CONFIG_PY_PATH)
    match = re.search(r'VERSION:\s*str\s*=\s*["\']([^"\']+)["\']', content)
    return match.group(1) if match else ""


def get_frontend_version() -> str:
    content = _read_text(FRONTEND_VERSION_PATH)
    match = re.search(
        r'export\s+const\s+APP_VERSION\s*=\s*["\']([^"\']+)["\']',
        content,
    )
    return match.group(1) if match else ""


def get_changelog_version() -> str:
    match = CHANGELOG_HEADING_PATTERN.search(_read_text(CHANGELOG_PATH))
    return match.group(1) if match else ""


def set_package_json_version(new_version: str) -> None:
    content = _read_text(PACKAGE_JSON_PATH)
    data = json.loads(content)
    if "version" not in data:
        raise ValueError("package.json has no root version field.")
    updated, count = re.subn(
        r'(?m)^(\s*"version"\s*:\s*")[^"]+(")',
        rf"\g<1>{new_version}\g<2>",
        content,
        count=1,
    )
    if count != 1 or json.loads(updated).get("version") != new_version:
        raise ValueError("Could not safely update package.json version.")
    _write_text(PACKAGE_JSON_PATH, updated)


def set_package_lock_version(new_version: str) -> None:
    content = _read_text(PACKAGE_LOCK_PATH)
    data = json.loads(content)
    root_package = data.get("packages", {}).get("")
    if not isinstance(root_package, dict) or "version" not in root_package:
        raise ValueError("package-lock.json has no root packages[''] version.")

    updated, top_count = re.subn(
        r'(?m)^(\s*"version"\s*:\s*")[^"]+(")',
        rf"\g<1>{new_version}\g<2>",
        content,
        count=1,
    )
    packages_match = re.search(r'(?m)^\s*"packages"\s*:\s*\{\s*$', updated)
    if not packages_match:
        raise ValueError("Could not locate packages in package-lock.json.")
    root_match = re.search(
        r'(?m)^\s*"":\s*\{\s*$',
        updated[packages_match.end():],
    )
    if not root_match:
        raise ValueError("Could not locate root package in package-lock.json.")

    root_start = packages_match.end() + root_match.end()
    root_content = updated[root_start:]
    root_content, root_count = re.subn(
        r'(?m)^(\s*"version"\s*:\s*")[^"]+(")',
        rf"\g<1>{new_version}\g<2>",
        root_content,
        count=1,
    )
    updated = updated[:root_start] + root_content
    verified = json.loads(updated)
    if (
        top_count != 1
        or root_count != 1
        or verified.get("version") != new_version
        or verified.get("packages", {}).get("", {}).get("version") != new_version
    ):
        raise ValueError("Could not safely update package-lock.json version fields.")
    _write_text(PACKAGE_LOCK_PATH, updated)


def set_config_py_version(new_version: str) -> None:
    content = _read_text(CONFIG_PY_PATH)
    updated, count = re.subn(
        r'(VERSION:\s*str\s*=\s*["\'])[^"\']+(["\'])',
        rf"\g<1>{new_version}\g<2>",
        content,
        count=1,
    )
    if count != 1:
        raise ValueError("Could not safely update backend VERSION.")
    _write_text(CONFIG_PY_PATH, updated)


def set_frontend_version(new_version: str) -> None:
    content = _read_text(FRONTEND_VERSION_PATH)
    updated, app_count = re.subn(
        r'(export\s+const\s+APP_VERSION\s*=\s*["\'])[^"\']+(["\'])',
        rf"\g<1>{new_version}\g<2>",
        content,
        count=1,
    )
    updated, billing_count = re.subn(
        r'(export\s+const\s+ENTERPRISE_BILLING_SUITE_VERSION\s*=\s*["\'])[^"\']+(["\'])',
        rf"\g<1>{new_version}\g<2>",
        updated,
        count=1,
    )
    if app_count != 1 or billing_count != 1:
        raise ValueError("Could not safely update frontend version constants.")
    _write_text(FRONTEND_VERSION_PATH, updated)


def set_changelog_release(new_version: str, notes: str | None = None) -> None:
    content = _read_text(CHANGELOG_PATH)
    newline = "\r\n" if "\r\n" in content else "\n"
    note = "Version metadata bumped for release."
    if notes and notes.strip():
        note = " ".join(notes.split())
    entry = (
        f"## [{new_version}] - {date.today().isoformat()} - Release"
        f"{newline}{newline}### Changed{newline}- {note}{newline}{newline}"
    )
    _write_text(CHANGELOG_PATH, entry + content)


def synchronize_version_files(version: str) -> None:
    _require_semver(version)
    set_package_json_version(version)
    set_package_lock_version(version)
    set_config_py_version(version)
    set_frontend_version(version)


def bump_release_version(bump: str, notes: str | None = None) -> str:
    current_version = get_changelog_version()
    if not current_version:
        raise ValueError("CHANGELOG.md has no semantic version heading to bump from.")
    current = _require_semver(current_version)

    if bump in {"patch", "minor", "major"}:
        major, minor, patch = current
        if bump == "patch":
            new_version = f"{major}.{minor}.{patch + 1}"
        elif bump == "minor":
            new_version = f"{major}.{minor + 1}.0"
        else:
            new_version = f"{major + 1}.0.0"
    else:
        _require_semver(bump)
        new_version = bump

    if _require_semver(new_version) <= current:
        raise ValueError(
            f"Release version {new_version} must be greater than current changelog "
            f"version {current_version}."
        )

    synchronize_version_files(new_version)
    set_changelog_release(new_version, notes)
    return new_version


def collect_mismatches() -> list[str]:
    pkg_version = get_package_json_version()
    values = {
        "package.json": pkg_version,
        "package-lock.json top-level": get_package_lock_top_level_version(),
        "package-lock.json root package": get_package_lock_version(),
        "backend/app/core/config.py": get_config_py_version(),
        "src/config/version.ts": get_frontend_version(),
        "CHANGELOG.md": get_changelog_version(),
    }
    mismatches = []
    for name, version in values.items():
        if not SEMVER_PATTERN.fullmatch(version):
            mismatches.append(f"{name} has invalid semantic version '{version}'")
        elif version != pkg_version:
            mismatches.append(f"package.json ({pkg_version}) != {name} ({version})")
    return mismatches


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Validate or update the release-only application version."
    )
    action = parser.add_mutually_exclusive_group()
    action.add_argument(
        "--sync-from-changelog",
        action="store_true",
        help="Synchronize package, backend, and frontend to the latest changelog version.",
    )
    action.add_argument(
        "--bump",
        metavar="PATCH|MINOR|MAJOR|X.Y.Z",
        help="Create a release-only version bump and update all version anchors.",
    )
    parser.add_argument(
        "--notes",
        help="One-line release note for --bump (optional).",
    )
    args = parser.parse_args()

    try:
        if args.sync_from_changelog:
            changelog_version = get_changelog_version()
            if not changelog_version:
                raise ValueError("CHANGELOG.md has no semantic version heading.")
            synchronize_version_files(changelog_version)
            print(f"Synchronized version metadata to changelog release {changelog_version}.")
        elif args.bump:
            new_version = bump_release_version(args.bump.strip(), args.notes)
            print(f"Prepared release version {new_version}.")
        elif args.notes:
            raise ValueError("--notes can only be used with --bump.")

        print("--- SMRITI Version SSOT Inspection ---")
        print(f"package.json           : {get_package_json_version()}")
        print(f"package-lock.json      : {get_package_lock_top_level_version()}")
        print(f"package-lock root      : {get_package_lock_version()}")
        print(f"backend/core/config.py : {get_config_py_version()}")
        print(f"src/config/version.ts  : {get_frontend_version()}")
        print(f"CHANGELOG.md (head)    : {get_changelog_version()}")

        mismatches = collect_mismatches()
        if mismatches:
            print("\n[FAIL] Version drift detected:")
            for mismatch in mismatches:
                print(f"  - {mismatch}")
            sys.exit(1)
        print(
            f"\n[PASS] Version SSOT consistent across all five anchors: "
            f"{get_package_json_version()}"
        )
    except (OSError, ValueError, json.JSONDecodeError) as error:
        print(f"[ERROR] {error}", file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
