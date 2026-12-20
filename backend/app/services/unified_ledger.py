"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 7.2.0
Created      : 2026-08-23
Modified     : 2026-12-20
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Internal
@SmritiCapability(entity="accounting", capability="accounting.unified_ledger", role="CANONICAL")
"""

from .reconciliation_svc import ReconciliationMixin
from .trial_balance import TrialBalanceMixin
from .voucher_posting import DEFAULT_CHART_OF_ACCOUNTS, VoucherPostingMixin, logger

# Re-export canonical service helpers & mixin delegates
__all__ = [
    "DEFAULT_CHART_OF_ACCOUNTS",
    "ReconciliationMixin",
    "TrialBalanceMixin",
    "UnifiedAccountingLedgerService",
    "VoucherPostingMixin",
    "logger",
]


class UnifiedAccountingLedgerService(
    VoucherPostingMixin,
    TrialBalanceMixin,
    ReconciliationMixin,
):
    """
    Authoritative Double-Entry General Ledger Engine Facade.
    Guarantees strict double-entry balance invariants (Debit == Credit),
    Chart of Accounts lifecycle, automated document postings, reconciliation,
    and financial statements via modular accounting mixins.
    """
