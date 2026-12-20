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

import hashlib
import json
import os
from datetime import datetime, timezone
from typing import List, Optional

from ..schemas.backup import (
    BackupItemInfo,
    BackupSettingsConfig,
    PruneBackupsResponse,
)

# Standard directory layout under backend/backups
BACKUP_ROOT_DIR = os.path.join(
    os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))),
    "backups",
)
BACKUP_PACKAGES_DIR = os.path.join(BACKUP_ROOT_DIR, "packages")
BACKUP_JOBS_DIR = os.path.join(BACKUP_ROOT_DIR, "jobs")
BACKUP_LOGS_DIR = os.path.join(BACKUP_ROOT_DIR, "logs")
SETTINGS_FILE = os.path.join(BACKUP_PACKAGES_DIR, "smriti_backup_settings.json")

for _backup_dir in (BACKUP_ROOT_DIR, BACKUP_PACKAGES_DIR, BACKUP_JOBS_DIR, BACKUP_LOGS_DIR):
    os.makedirs(_backup_dir, exist_ok=True)


RETENTION_DAYS_MAP = {
    "1_month": 30,
    "30_days": 30,
    "3_months": 90,
    "90_days": 90,
    "6_months": 180,
    "180_days": 180,
    "1_year": 365,
    "365_days": 365,
}


def format_bytes_pretty(size_bytes: int) -> str:
    """Format a byte size into human-readable B/KB/MB/GB strings."""
    if size_bytes < 1024:
        return f"{size_bytes} B"
    if size_bytes < 1024 * 1024:
        return f"{size_bytes / 1024:.1f} KB"
    if size_bytes < 1024 * 1024 * 1024:
        return f"{size_bytes / (1024 * 1024):.0f} MB"
    return f"{size_bytes / (1024 * 1024 * 1024):.2f} GB"


def format_backup_time(dt: datetime) -> str:
    """Format a UTC timestamp relative to today/yesterday for backup displays."""
    now = datetime.now(timezone.utc)
    if dt.date() == now.date():
        return f"Today, {dt.strftime('%I:%M %p').lstrip('0')}"
    if (now.date() - dt.date()).days == 1:
        return f"Yesterday, {dt.strftime('%I:%M %p').lstrip('0')}"
    return dt.strftime("%d %b %Y, %I:%M %p").lstrip("0")


def load_backup_settings(settings_file: str = SETTINGS_FILE) -> BackupSettingsConfig:
    """Read backup configuration JSON or return retail default settings."""
    if os.path.exists(settings_file):
        try:
            with open(settings_file, "r", encoding="utf-8") as f:
                data = json.load(f)
                return BackupSettingsConfig(**data)
        except Exception:
            pass
    return BackupSettingsConfig(
        automatic_backup_enabled=True,
        backup_frequency="daily",
        storage_location="local",
        retention_period="3_months",
        gdrive_connected=False,
        onedrive_connected=False,
        last_updated_at=datetime.now(timezone.utc).isoformat(),
    )


def save_backup_settings(
    new_cfg: BackupSettingsConfig,
    settings_file: str = SETTINGS_FILE,
) -> BackupSettingsConfig:
    """Persist backup configuration JSON with an updated timestamp."""
    new_cfg.last_updated_at = datetime.now(timezone.utc).isoformat()
    with open(settings_file, "w", encoding="utf-8") as f:
        json.dump(new_cfg.model_dump(), f, indent=2)
    return new_cfg


def list_backup_history(backup_dir: str = BACKUP_PACKAGES_DIR) -> List[BackupItemInfo]:
    """Read verified backup manifests from disk, newest first, applying completeness audits."""
    items: List[BackupItemInfo] = []
    if not os.path.exists(backup_dir):
        return items

    for fname in os.listdir(backup_dir):
        if not fname.endswith(".manifest.json"):
            continue
        manifest_path = os.path.join(backup_dir, fname)
        try:
            with open(manifest_path, "r", encoding="utf-8") as f:
                data = json.load(f)
                if data.get("backup_type") == "LOGICAL_EXPORT" or data.get("filename", "").endswith(".json.gz"):
                    data["backup_category"] = "PARTIAL"
                    data["backup_type"] = "LOGICAL_EXPORT"
                    data["is_complete_business_backup"] = False
                    data["is_restorable"] = False
                    data["completeness_status"] = "Partial"
                    data["verification_status"] = "Partial"
                    data["has_schema"] = False
                    data["has_indexes"] = False
                    data["has_sequences"] = False
                    data["has_globals"] = False
                payload_path = os.path.join(backup_dir, data.get("filename", ""))
                if not os.path.exists(payload_path):
                    continue
                if data.get("has_globals"):
                    globals_filename = data.get("globals_filename")
                    globals_hash = data.get("globals_sha256_hash")
                    globals_path = os.path.join(backup_dir, globals_filename or "")
                    try:
                        with open(globals_path, "rb") as globals_file:
                            globals_valid = (
                                bool(globals_hash)
                                and hashlib.sha256(globals_file.read()).hexdigest() == globals_hash
                            )
                    except OSError:
                        globals_valid = False
                    if not globals_valid:
                        data["backup_category"] = "FAILED"
                        data["is_complete_business_backup"] = False
                        data["is_restorable"] = False
                        data["completeness_status"] = "Failed"
                        data["verification_status"] = "Failed"
                        data["file_integrity_status"] = "Failed"
                if "backup_category" not in data:
                    entities = data.get("entities_count", {})
                    zero_entities = [k for k, v in entities.items() if v == 0]
                    nonzero_entities = [
                        f"{k.replace('_', ' ').title()} ({v:,})"
                        for k, v in entities.items()
                        if v > 0
                    ]
                    is_dump = data.get("filename", "").endswith(".dump")
                    if not is_dump and zero_entities:
                        data["backup_category"] = "PARTIAL"
                        data["backup_type"] = "LOGICAL_EXPORT"
                        data["is_complete_business_backup"] = False
                        data["is_restorable"] = False
                        data["completeness_status"] = "Partial"
                        data["verification_status"] = "Partial"
                        data["omitted_tables"] = zero_entities
                        data["data_included"] = (
                            ", ".join(nonzero_entities)
                            if nonzero_entities
                            else "No entities extracted"
                        )
                        data["has_schema"] = False
                        data["has_indexes"] = False
                        data["has_sequences"] = False
                    else:
                        data["backup_category"] = "FULL"
                        data["backup_type"] = "FULL_DATABASE_BACKUP" if is_dump else "LOGICAL_EXPORT"
                        data["is_complete_business_backup"] = True
                        data["is_restorable"] = True
                        data["completeness_status"] = "Complete"
                        data["omitted_tables"] = []
                items.append(BackupItemInfo(**data))
        except Exception:
            continue

    items.sort(key=lambda x: x.created_at, reverse=True)
    return items


def prune_expired_backup_packages(
    retention_override: Optional[str] = None,
    backup_dir: str = BACKUP_PACKAGES_DIR,
    settings_file: str = SETTINGS_FILE,
) -> PruneBackupsResponse:
    """
    Prune expired backup manifests and payloads while unconditionally preserving
    the newest recovery point.
    """
    settings_cfg = load_backup_settings(settings_file=settings_file)
    retention = retention_override or settings_cfg.retention_period
    max_days = RETENTION_DAYS_MAP.get(retention)
    history = list_backup_history(backup_dir=backup_dir)

    if not history:
        return PruneBackupsResponse(
            pruned_count=0,
            freed_bytes=0,
            freed_bytes_pretty="0 B",
            pruned_backup_ids=[],
            preserved_backup_id=None,
            message="No backups exist to prune.",
        )

    preserved_latest = history[0]
    candidates = history[1:]

    if max_days is None:
        return PruneBackupsResponse(
            pruned_count=0,
            freed_bytes=0,
            freed_bytes_pretty="0 B",
            pruned_backup_ids=[],
            preserved_backup_id=preserved_latest.backup_id,
            message=f"Retention policy '{retention}' preserves all backups.",
        )

    now_utc = datetime.now(timezone.utc)
    pruned_ids: List[str] = []
    freed_bytes = 0

    for item in candidates:
        try:
            item_dt = datetime.fromisoformat(item.created_at.replace("Z", "+00:00"))
            age_days = (now_utc - item_dt).total_seconds() / 86400.0
            if age_days > max_days:
                payload_path = os.path.join(backup_dir, item.filename)
                if os.path.exists(payload_path):
                    os.remove(payload_path)
                if item.has_globals and item.globals_filename:
                    globals_path = os.path.join(backup_dir, item.globals_filename)
                    if os.path.exists(globals_path):
                        os.remove(globals_path)
                manifest_path = os.path.join(backup_dir, f"{item.filename}.manifest.json")
                if os.path.exists(manifest_path):
                    os.remove(manifest_path)

                pruned_ids.append(item.backup_id)
                freed_bytes += item.backup_size_bytes
        except Exception:
            continue

    freed_pretty = format_bytes_pretty(freed_bytes)
    return PruneBackupsResponse(
        pruned_count=len(pruned_ids),
        freed_bytes=freed_bytes,
        freed_bytes_pretty=freed_pretty,
        pruned_backup_ids=pruned_ids,
        preserved_backup_id=preserved_latest.backup_id,
        message=f"Pruned {len(pruned_ids)} backup(s) older than {max_days} days. Freed {freed_pretty}.",
    )
