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
@SmritiCapability(entity="warehouse", capability="warehouse.wave_execution", role="CANONICAL")
"""

from sqlalchemy.ext.asyncio import AsyncSession

from ..api.deps import TenantContext
from .stock_ledger import MovementRequest, StockLedger
from .wms_putaway_slotting import WmsPutawaySlottingMixin
from .wms_stock_transfer import WmsStockTransferMixin
from .wms_wave_cycle_dispatch import (
    WmsWaveCycleDispatchMixin,
    _ACTIVE_WAVES,
    _CYCLE_COUNT_PLANS,
    _DISPATCH_MANIFESTS,
    _DOCK_STAGED_CARTONS,
    _PACKING_STATION_CARTONS,
)

__all__ = [
    "InventoryWmsService",
    "MovementRequest",
    "StockLedger",
    "WmsPutawaySlottingMixin",
    "WmsStockTransferMixin",
    "WmsWaveCycleDispatchMixin",
    "_ACTIVE_WAVES",
    "_CYCLE_COUNT_PLANS",
    "_DISPATCH_MANIFESTS",
    "_DOCK_STAGED_CARTONS",
    "_PACKING_STATION_CARTONS",
]


class InventoryWmsService(
    WmsStockTransferMixin,
    WmsPutawaySlottingMixin,
    WmsWaveCycleDispatchMixin,
):
    """Canonical Inventory & WMS Service facade preserving domain mixin modularity."""

    def __init__(self, db: AsyncSession, tenant_ctx: TenantContext):
        self.db = db
        self.tenant_ctx = tenant_ctx
