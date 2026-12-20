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
Classification: Internal — MOD-08 Unified Ledger Decomposition & Invariant Tests
"""

import ast
import asyncio
from datetime import date
from decimal import Decimal
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest
from fastapi import HTTPException

from app.services.reconciliation_svc import ReconciliationMixin
from app.services.trial_balance import TrialBalanceMixin
from app.services.unified_ledger import (
    DEFAULT_CHART_OF_ACCOUNTS,
    UnifiedAccountingLedgerService,
    logger,
)
from app.services.voucher_posting import VoucherPostingMixin


SERVICES_DIR = Path(__file__).resolve().parent.parent / "services"


def _scalar_result(first_val=None):
    scalars = MagicMock()
    scalars.first.return_value = first_val
    res = MagicMock()
    res.scalars.return_value = scalars
    res.scalar_one_or_none.return_value = first_val
    return res


def test_unified_ledger_facade_composes_three_mixins_with_no_duplicates():
    assert issubclass(UnifiedAccountingLedgerService, VoucherPostingMixin)
    assert issubclass(UnifiedAccountingLedgerService, TrialBalanceMixin)
    assert issubclass(UnifiedAccountingLedgerService, ReconciliationMixin)
    assert len(DEFAULT_CHART_OF_ACCOUNTS) == 41
    assert logger.name == "smriti.unified_ledger"

    method_owners = {}
    for fname in ("voucher_posting.py", "trial_balance.py", "reconciliation_svc.py"):
        tree = ast.parse((SERVICES_DIR / fname).read_text(encoding="utf-8"))
        for node in tree.body:
            if isinstance(node, ast.ClassDef):
                seen = []
                for item in node.body:
                    if isinstance(item, (ast.FunctionDef, ast.AsyncFunctionDef)):
                        assert item.name not in seen, f"Duplicate method {item.name} in {fname}"
                        assert item.name not in method_owners, (
                            f"Method {item.name} duplicated across {method_owners[item.name]} and {fname}"
                        )
                        seen.append(item.name)
                        method_owners[item.name] = fname

    assert len(method_owners) == 48
    for expected in (
        "post_journal_voucher",
        "post_sales_invoice_to_gl",
        "post_supplier_advance_knockoff_to_gl",
        "get_trial_balance",
        "get_profit_and_loss",
        "get_vendor_statement_of_account",
        "dispatch_outbox_event",
        "auto_reconcile_bank_statement",
        "calculate_unrealized_fx_revaluation",
    ):
        assert hasattr(UnifiedAccountingLedgerService, expected)


def test_currency_validation_and_minimum_two_lines_invariant():
    assert UnifiedAccountingLedgerService.validate_currency_code(" inr ") == "INR"
    with pytest.raises(HTTPException) as bad_curr:
        UnifiedAccountingLedgerService.validate_currency_code("US")
    assert bad_curr.value.status_code == 400
    assert "SMRITI-VAL-002" in bad_curr.value.detail

    db = AsyncMock()
    db.execute = AsyncMock(return_value=_scalar_result(None))
    with pytest.raises(HTTPException) as one_line:
        asyncio.run(
            UnifiedAccountingLedgerService.post_journal_voucher(
                session=db,
                company_id="COMP-001",
                voucher_type="JOURNAL",
                voucher_date=date(2026, 12, 20),
                lines=[{"account_id": "acc_1", "debit_amount": Decimal("100.00"), "credit_amount": Decimal("0.00")}],
            )
        )
    assert one_line.value.status_code == 400
    assert "SMRITI-GL-002" in one_line.value.detail


def test_post_journal_voucher_enforces_double_entry_balance_and_period_lock():
    db = AsyncMock()
    # Period open (None), followed by unbalanced lines
    db.execute = AsyncMock(return_value=_scalar_result(None))
    with pytest.raises(HTTPException) as unbal:
        asyncio.run(
            UnifiedAccountingLedgerService.post_journal_voucher(
                session=db,
                company_id="COMP-001",
                voucher_type="JOURNAL",
                voucher_date=date(2026, 12, 20),
                lines=[
                    {"account_id": "acc_1020", "debit_amount": Decimal("500.00"), "credit_amount": Decimal("0.00")},
                    {"account_id": "acc_3010", "debit_amount": Decimal("0.00"), "credit_amount": Decimal("400.00")},
                ],
                auto_stage_outbox=False,
            )
        )
    assert unbal.value.status_code == 400
    assert "SMRITI-GL-001" in unbal.value.detail

    # Hard-locked fiscal period rejects posting cleanly
    locked_period = SimpleNamespace(period_name="December 2026", status="HARD_LOCKED")
    db_locked = AsyncMock()
    db_locked.execute = AsyncMock(return_value=_scalar_result(locked_period))
    with pytest.raises(HTTPException) as lock_exc:
        asyncio.run(
            UnifiedAccountingLedgerService.assert_fiscal_period_open(
                session=db_locked,
                company_id="COMP-001",
                voucher_date=date(2026, 12, 20),
            )
        )
    assert lock_exc.value.status_code == 400
    assert "SMRITI-GL-006" in lock_exc.value.detail


def test_assert_voucher_immutable_blocks_posted_voucher():
    db = AsyncMock()
    db.execute = AsyncMock(return_value=_scalar_result(SimpleNamespace(id="jv_1", is_posted=True)))
    with pytest.raises(HTTPException) as exc:
        asyncio.run(UnifiedAccountingLedgerService.assert_voucher_immutable(db, "jv_1", "COMP-001"))
    assert exc.value.status_code == 400
    assert "SMRITI-GL-015" in exc.value.detail
