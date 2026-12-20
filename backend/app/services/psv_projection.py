"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 7.2.0
Created      : 2026-08-14
Modified     : 2026-12-20
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Internal
@SmritiCapability(entity="stock_movement", capability="warehouse.wave_planning", role="CANONICAL")
"""

from .psv_floor_suite import PSVFloorSuiteService
from .psv_projection_core import (
    PSVProjectionCoreMixin,
    PSV_REQUIRE_BARCODE_SCAN_PARAM,
    _psv_barcode_scan_required,
    _psv_receipt_request_hash,
    _registered_barcodes_for_line,
)
from .psv_reconciliation_svc import PSVReconciliationMixin

__all__ = [
    "PSVFloorSuiteService",
    "PSVProjectionCoreMixin",
    "PSVProjectionService",
    "PSVReconciliationMixin",
    "PSV_REQUIRE_BARCODE_SCAN_PARAM",
    "_psv_barcode_scan_required",
    "_psv_receipt_request_hash",
    "_registered_barcodes_for_line",
]


class PSVProjectionService(
    PSVProjectionCoreMixin,
    PSVReconciliationMixin,
):
    """
    PSV Optional Visibility Projection Engine Facade in SMRITI Retail OS.
    Operates strictly as a non-authoritative shadow visibility layer.
    """
