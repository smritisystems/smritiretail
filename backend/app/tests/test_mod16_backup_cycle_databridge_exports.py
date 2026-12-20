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

import pathlib

ROOT = pathlib.Path(__file__).resolve().parents[3]


def _read(rel_path: str) -> str:
    return (ROOT / rel_path).read_text(encoding="utf-8")


def test_backup_cycle3_broken_and_shared_catalog_identities():
    from app.core import backup_catalog, backup_engine
    from app.services import backup_restore_service

    engine_src = _read("backend/app/core/backup_engine.py")
    scheduler_src = _read("backend/app/core/backup_scheduler.py")
    service_src = _read("backend/app/services/backup_restore_service.py")

    assert "backup_restore_service" not in engine_src
    assert "BackupRestoreService" not in engine_src
    assert "backup_restore_service" not in scheduler_src
    assert "BackupRestoreService" not in scheduler_src
    assert "from ..core.backup_engine import MasterBackupEngine" in service_src

    assert backup_engine.format_bytes_pretty is backup_catalog.format_bytes_pretty
    assert backup_restore_service.format_bytes_pretty is backup_catalog.format_bytes_pretty
    assert backup_engine.format_backup_time is backup_catalog.format_backup_time
    assert backup_restore_service.format_backup_time is backup_catalog.format_backup_time
    assert backup_engine.SETTINGS_FILE == backup_catalog.SETTINGS_FILE
    assert backup_restore_service.SETTINGS_FILE == backup_catalog.SETTINGS_FILE
    assert backup_engine.BACKUP_PACKAGES_DIR == backup_restore_service.BACKUP_DIR


def test_databridge_init_does_not_duplicate_subpackage_exports():
    import app.services.databridge as db_pkg
    from app.services.databridge import adapters, connectors

    duplicate_names = {
        "BaseDataBridgeConnector",
        "TallyPrimeConnector",
        "ShopifyConnector",
        "SAPB1Connector",
        "UnicommerceConnector",
        "DataBridgeConnectorOrchestrator",
        "BaseDataBridgeAdapter",
        "DataBridgeItemAdapter",
        "DataBridgeVariantAdapter",
        "DataBridgeBarcodeAdapter",
        "DataBridgePriceBookAdapter",
    }

    pkg_exports = set(db_pkg.__all__)
    assert not (pkg_exports & duplicate_names)
    assert "DataBridgeService" in pkg_exports
    assert "DataBridgeConnectorOrchestrator" in set(connectors.__all__)
    assert "BaseDataBridgeAdapter" in set(adapters.__all__)
