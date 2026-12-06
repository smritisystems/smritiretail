#!/usr/bin/env python3
"""
Repository guard for the PostgreSQL 18 freeze policy.
"""

from pathlib import Path
import re
import sys


ROOT = Path(__file__).resolve().parents[1]
ALLOWED_POSTGRES_IMAGES = {
    "postgres:18",
    "postgres:18-alpine",
    "postgres:18.7",
    "postgres:18.7-alpine",
}
POSTGRES_IMAGE_PATTERN = re.compile(
    r"(?<![A-Za-z0-9])postgres:(latest|\d+(?:-[A-Za-z0-9_.-]+)?)",
    re.IGNORECASE,
)
POSTGRES_CLIENT_PATTERN = re.compile(
    r"\bpostgresql-client(?:-([0-9]+))?\b",
    re.IGNORECASE,
)
SCAN_SUFFIXES = {
    ".yml",
    ".yaml",
    ".json",
    ".toml",
    ".tf",
    ".tfvars",
    ".py",
    ".sh",
    ".bat",
    ".ps1",
    ".md",
}
SKIP_PARTS = {".git", "node_modules", "venv", ".venv", "archive"}


def postgres_image_matches(text: str):
    return [match.group(1) for match in POSTGRES_IMAGE_PATTERN.finditer(text)]


def main() -> int:
    violations: list[str] = []

    for path in ROOT.rglob("*"):
        if not path.is_file() or path.suffix.lower() not in SCAN_SUFFIXES:
            continue
        if any(part in SKIP_PARTS for part in path.parts):
            continue
        try:
            text = path.read_text(encoding="utf-8")
        except (UnicodeDecodeError, OSError):
            continue

        for image in postgres_image_matches(text):
            full_image = f"postgres:{image}"
            if full_image not in ALLOWED_POSTGRES_IMAGES:
                rel = path.relative_to(ROOT)
                violations.append(f"{rel}: prohibited PostgreSQL image {full_image}")

        for match in POSTGRES_CLIENT_PATTERN.finditer(text):
            major = match.group(1)
            if major != "18":
                rel = path.relative_to(ROOT)
                violations.append(
                    f"{rel}: PostgreSQL client must be postgresql-client-18"
                )

    if violations:
        print("PostgreSQL 18 policy violations:")
        for violation in violations:
            print(f"- {violation}")
        return 1

    print("PostgreSQL 18 policy guard passed.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
