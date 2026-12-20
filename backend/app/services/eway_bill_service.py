"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 7.2.0
Created      : 2026-08-22
Modified     : 2026-12-20
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Internal
@SmritiCapability(entity="compliance", capability="compliance.ewaybill", role="COMPATIBILITY", canonicalOwner="backend/app/compliance/services/ewaybill_service.py")

Backward-compatible thin alias for the canonical EWayBillService in
app.compliance.services.ewaybill_service.
"""

from app.compliance.services.ewaybill_service import (
    EWayBillService,
    GSTIN_CHARS,
    GSTIN_REGEX,
    VALID_GST_STATE_CODES,
    compute_gstin_checksum,
    is_valid_gstin_checksum,
)

__all__ = [
    "EWayBillService",
    "GSTIN_CHARS",
    "GSTIN_REGEX",
    "VALID_GST_STATE_CODES",
    "compute_gstin_checksum",
    "is_valid_gstin_checksum",
]
