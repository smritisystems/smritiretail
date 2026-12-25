"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 7.4.0
Created      : 2026-12-25
Modified     : 2026-12-25
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Internal — Payment Mode Master Schema, Ownership & Migration Tests
"""

import sys
from decimal import Decimal
from pathlib import Path

workspace_root = Path(__file__).resolve().parents[2]
backend_dir = workspace_root / "backend"
for p in [str(workspace_root), str(backend_dir)]:
    if p not in sys.path:
        sys.path.insert(0, p)

from app.api.v1.payment_modes import PaymentModeCreateRequest, _VALID_PARENTS
from app.db.ownership import TABLE_OWNERSHIP, TableOwner
from app.models.payment_mode import PaymentMode


def test_payment_modes_table_ownership_and_model():
    """Verify payment_modes is tenant-owned and carries required Shoper 9 parity columns."""
    assert TABLE_OWNERSHIP["payment_modes"] == TableOwner.TENANT
    cols = set(PaymentMode.__table__.columns.keys())
    for required in {
        "code",
        "name",
        "parent_tender_type",
        "shoper_pay_mode_type",
        "is_enabled",
        "is_default",
        "allow_in_pos",
        "allow_in_b2b",
        "allow_in_refund",
        "count_as_cash_sale",
        "serial_no_applicable",
        "percentage_of_bill_cap",
        "min_amount",
        "max_amount",
        "mdr_pct",
        "acquirer_name",
        "requires_submission",
        "requires_realisation",
        "mask_digits",
        "capture_fields_json",
    }:
        assert required in cols


def test_payment_mode_create_request_validation():
    """Validate PaymentModeCreateRequest accepts MDR, caps, and capture fields cleanly."""
    assert {"CASH", "CARD", "UPI", "GIFT_VOUCHER", "LOYALTY", "ON_ACCOUNT"}.issubset(_VALID_PARENTS)
    req = PaymentModeCreateRequest(
        code="HDFC_EDC",
        name="HDFC Bank Card EDC",
        parent_tender_type="CARD",
        shoper_pay_mode_type=2,
        mdr_pct=Decimal("1.75"),
        acquirer_name="HDFC Bank",
        requires_submission=True,
        requires_realisation=True,
        mask_digits=4,
    )
    assert req.code == "HDFC_EDC"
    assert req.mdr_pct == Decimal("1.75")
    assert req.mask_digits == 4
