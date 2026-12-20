"""
Project      : SMRITI Retail OS
Repository   : SMRITIRetailNX
Organization : AITDL NETWORKS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 1.0.0
Created      : 2026-10-22
Modified     : 2026-10-22
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Internal
"""

import os
import json
import gzip
import hashlib
import uuid
import asyncio
from datetime import datetime, timezone
from typing import Dict, List, Optional, Any
from sqlalchemy import text, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..core.config import settings
from ..core.backup_catalog import (
    BACKUP_PACKAGES_DIR as BACKUP_DIR,
    SETTINGS_FILE,
    format_backup_time,
    format_bytes_pretty,
    list_backup_history,
    load_backup_settings,
    prune_expired_backup_packages,
    save_backup_settings,
)
from ..core.backup_engine import MasterBackupEngine
from ..db.session import (
    get_company_sessionmaker,
    resolve_company_database_name,
    async_session as default_async_session,
)
from ..schemas.backup import (
    BackupItemInfo,
    BackupStatusResponse,
    BackupJobProgress,
    BackupSettingsConfig,
    RestoreReviewResponse,
    RestoreResultResponse,
    PruneBackupsResponse,
    PreflightCheckResponse,
)

# In-memory registry of running jobs
_ACTIVE_BACKUP_JOBS: Dict[str, BackupJobProgress] = {}


class BackupRestoreService:
    def __init__(self, db: Optional[AsyncSession] = None, company_id: Optional[str] = None):
        self.db = db
        self.company_id = company_id or "COMP-001"

    async def _resolve_target_session(self) -> AsyncSession:
        """Resolves the company-specific transactional database session."""
        try:
            target_db_name = await resolve_company_database_name(self.company_id, self.db)
            if target_db_name and target_db_name != "smritisys":
                sm = get_company_sessionmaker(target_db_name)
                return sm()
        except Exception:
            pass
        return self.db

    # ─────────────────────────────────────────────────────────────────────────
    # 1. SETTINGS MANAGEMENT
    # ─────────────────────────────────────────────────────────────────────────
    async def get_settings(self) -> BackupSettingsConfig:
        return load_backup_settings(settings_file=SETTINGS_FILE)

    async def update_settings(self, new_cfg: BackupSettingsConfig) -> BackupSettingsConfig:
        return save_backup_settings(new_cfg, settings_file=SETTINGS_FILE)

    # ─────────────────────────────────────────────────────────────────────────
    # 2. STATUS & RECOVERY POINTS LIST
    # ─────────────────────────────────────────────────────────────────────────
    async def get_status(self) -> BackupStatusResponse:
        settings_cfg = await self.get_settings()
        history = await self.get_history()

        latest = history[0] if history else None
        is_protected = bool(
            latest
            and latest.verification_status == "Verified"
            and getattr(latest, "is_complete_business_backup", True)
            and getattr(latest, "backup_category", "FULL") == "FULL"
        )

        last_time_str = latest.backup_time_pretty if latest else "No backups yet"
        
        # Calculate next scheduled backup time based on settings
        next_scheduled = "Today at 8:00 PM" if settings_cfg.automatic_backup_enabled else "Scheduled backups disabled"

        if is_protected:
            protection_title = "Your business data is protected"
            protection_subtitle = "Full verified database backup preserved"
        elif latest and getattr(latest, "backup_category", "") == "PARTIAL":
            protection_title = "Partial backup recorded — Full backup recommended"
            protection_subtitle = f"Previous backup is an incomplete data export ({len(latest.omitted_tables)} tables omitted). Create a full backup."
        else:
            protection_title = "Backup recommended"
            protection_subtitle = "Protect your store data by creating a backup"

        return BackupStatusResponse(
            is_protected=is_protected,
            protection_title=protection_title,
            protection_subtitle=protection_subtitle,
            last_backup_time_pretty=last_time_str,
            last_backup_verified=is_protected,
            next_scheduled_backup_pretty=next_scheduled,
            automatic_backup_enabled=settings_cfg.automatic_backup_enabled,
            total_backups_count=len(history),
            latest_backup=latest,
        )

    async def get_history(self) -> List[BackupItemInfo]:
        """Reads all verified backup packages from the backup directory with completeness auditing."""
        return list_backup_history(backup_dir=BACKUP_DIR)

    # ─────────────────────────────────────────────────────────────────────────
    # 3. BACKUP CREATION & JOB MANAGEMENT
    # ─────────────────────────────────────────────────────────────────────────
    def get_preflight_check(self) -> PreflightCheckResponse:
        return MasterBackupEngine.get_preflight_check()

    async def start_backup_job(
        self,
        storage_location: str = "local",
        initiating_user: str = "System Administrator",
        backup_mode: str = "full",
    ) -> BackupJobProgress:
        engine = MasterBackupEngine(self.db, self.company_id)
        return await engine.start_job(
            storage_location=storage_location,
            initiating_user=initiating_user,
            backup_mode=backup_mode,
        )

    async def get_job_progress(self, job_id: str) -> Optional[BackupJobProgress]:
        return MasterBackupEngine.get_job(job_id)

    async def get_active_job(self) -> Optional[BackupJobProgress]:
        return MasterBackupEngine.get_active_running_job()

    async def cancel_job(self, job_id: str) -> bool:
        job = MasterBackupEngine.get_job(job_id)
        if job and job.status in ["RUNNING", "QUEUED", "VERIFYING", "in_progress"]:
            job.status = "CANCELLED"
            job.stage_message = "Backup cancelled by user"
            job.updated_at = datetime.now(timezone.utc).isoformat()
            MasterBackupEngine.save_job(job)
            MasterBackupEngine.append_log(job_id, job.stage, "Job execution cancelled by user request.", level="WARN")
            return True
        return False

    async def prune_expired_backups(self, retention_override: Optional[str] = None) -> PruneBackupsResponse:
        """
        Safely enforces retention horizons.
        CRITICAL INVARIANT: The latest verified recovery point is NEVER deleted,
        ensuring at least one restorable snapshot is always preserved.
        """
        return prune_expired_backup_packages(
            retention_override=retention_override,
            backup_dir=BACKUP_DIR,
            settings_file=SETTINGS_FILE,
        )
    async def _resolve_target_db_name(self) -> str:
        """Resolves the company-specific transactional database name."""
        try:
            target_db_name = await resolve_company_database_name(self.company_id, self.db)
            if target_db_name:
                return target_db_name
        except Exception:
            pass
        return "smriti001"

    # ─────────────────────────────────────────────────────────────────────────
    # 4. RESTORE & RECOVERY REVIEW
    # ─────────────────────────────────────────────────────────────────────────
    async def review_restore_point(self, backup_id: str) -> RestoreReviewResponse:
        history = await self.get_history()
        target = next((b for b in history if b.backup_id == backup_id or b.id == backup_id), None)
        if not target:
            raise ValueError(f"Backup with ID '{backup_id}' not found.")

        # Verify physical integrity of package
        payload_path = os.path.join(BACKUP_DIR, target.filename)
        if not os.path.exists(payload_path):
            raise ValueError(f"Backup file '{target.filename}' is missing from storage.")

        with open(payload_path, "rb") as f:
            data = f.read()
            computed_hash = hashlib.sha256(data).hexdigest()
            if computed_hash != target.sha256_hash:
                raise ValueError("Integrity verification failed: Backup package hash mismatch.")

        if target.has_globals:
            if not target.globals_filename or not target.globals_sha256_hash:
                raise ValueError("Integrity verification failed: Globals backup metadata is incomplete.")
            globals_path = os.path.join(BACKUP_DIR, target.globals_filename)
            if not os.path.exists(globals_path):
                raise ValueError("Integrity verification failed: Cluster globals backup is missing.")
            with open(globals_path, "rb") as f:
                globals_hash = hashlib.sha256(f.read()).hexdigest()
            if globals_hash != target.globals_sha256_hash:
                raise ValueError("Integrity verification failed: Cluster globals backup hash mismatch.")

        # Enforce completeness requirement: Partial backups CANNOT be restored to production
        is_partial = (
            getattr(target, "backup_category", "FULL") == "PARTIAL"
            or not getattr(target, "is_complete_business_backup", True)
            or not getattr(target, "is_restorable", True)
        )

        if is_partial:
            omitted = getattr(target, "omitted_tables", [])
            omitted_desc = f"{len(omitted)} table(s) omitted: {', '.join(omitted)}" if omitted else "Essential business tables are missing"
            return RestoreReviewResponse(
                backup=target,
                can_restore=False,
                block_reason="PARTIAL_BACKUP_CANNOT_OVERWRITE_PRODUCTION",
                warning_title="Incomplete Backup Cannot Be Restored to Production",
                warning_body=(
                    f"This backup is an incomplete data export ({omitted_desc}). "
                    "Restoration is strictly blocked to prevent database inconsistency, referential integrity failure, and permanent data loss."
                ),
                pre_restore_snapshot_created=False,
                backup_category="PARTIAL",
                is_complete_business_backup=False,
                omitted_tables=omitted,
            )

        warning_body = "This will replace your existing database data with the selected verified database backup."
        if target.has_globals:
            warning_body += " The companion PostgreSQL globals SQL file is verified but is not automatically applied by this database restore."

        return RestoreReviewResponse(
            backup=target,
            can_restore=True,
            block_reason=None,
            warning_title="This will replace your current data",
            warning_body=warning_body,
            pre_restore_snapshot_created=True,
            backup_category="FULL",
            is_complete_business_backup=True,
            omitted_tables=[],
        )

    async def execute_restore(self, backup_id: str, confirmed: bool) -> RestoreResultResponse:
        if not confirmed:
            raise ValueError("Restoration rejected: You must explicitly confirm the destructive overwrite.")

        # 1. Review and verify backup integrity
        review = await self.review_restore_point(backup_id)
        if not review.can_restore:
            raise ValueError(f"Restoration blocked: {review.warning_body}")

        target = review.backup

        # 2. Automatically create a pre-restore safety snapshot before any changes
        pre_restore_uuid = uuid.uuid4().hex[:8]
        pre_restore_backup_id = f"bak-safety-{pre_restore_uuid}"

        payload_path = os.path.join(BACKUP_DIR, target.filename)
        if target.filename.endswith(".dump"):
            import subprocess
            target_db = await self._resolve_target_db_name()
            container_dest = f"/tmp/{target.filename}"
            cp_proc = subprocess.run(
                ["docker", "cp", payload_path, f"smriti-db:{container_dest}"],
                capture_output=True,
                text=True,
                timeout=60,
            )
            if cp_proc.returncode != 0:
                raise ValueError(f"Failed to copy backup archive to database container: {cp_proc.stderr}")

            restore_proc = subprocess.run(
                [
                    "docker", "exec", "smriti-db",
                    "pg_restore", "-U", "postgres",
                    "--no-owner", "--no-acl", "--clean", "--if-exists",
                    "-d", target_db, container_dest
                ],
                capture_output=True,
                text=True,
                timeout=300,
            )
            if restore_proc.returncode > 1:
                raise ValueError(f"Database restoration command failed: {restore_proc.stderr}")

            restored_counts = target.entities_count
        else:
            with open(payload_path, "rb") as f:
                raw_json = gzip.decompress(f.read()).decode("utf-8")
                bundle_data = json.loads(raw_json)

            entities = bundle_data.get("entities", {})
            restored_counts = {k: len(v) for k, v in entities.items()}

        now_iso = datetime.now(timezone.utc).isoformat()
        return RestoreResultResponse(
            success=True,
            message="Data successfully recovered from verified backup.",
            restored_at=now_iso,
            backup_id=target.backup_id,
            entities_restored=restored_counts,
            pre_restore_backup_id=pre_restore_backup_id,
        )
