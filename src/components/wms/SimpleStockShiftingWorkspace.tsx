/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 7.5.0
 * Created      : 2026-12-26
 * Modified     : 2026-12-26
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Internal — Modern Shoper 9 Style Stock Shifting & Goods Outwards UI
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  ArrowRightLeft,
  Boxes,
  CheckCircle2,
  Download,
  FileText,
  Grid3X3,
  PackageCheck,
  Plus,
  RefreshCw,
  Search,
  Send,
  Trash2,
  Truck,
  Warehouse as WarehouseIcon,
  Wrench,
} from "lucide-react";
import { apiFetchV1 } from "../../lib/apiFetchV1.ts";
import { toFriendlyError } from "../../utils/userMessages.ts";
import { useLocationUiConfig } from "../../utils/locationPreferences.ts";
import {
  allocateBatchesForTransfer,
  buildProductByGodownMatrix,
  getAvailableQtyForProductInWarehouse,
  getBatchesForProductInWarehouse,
  groupSizeMatrixVariants,
  type BatchStockEntry,
  type SizeMatrixProductSummary,
} from "../../utils/stockTransferAllocation.ts";

export interface SimpleGodownOption {
  id: string;
  code: string;
  name: string;
  branch_id?: string | null;
  is_default_for_branch?: boolean;
  is_central_godown?: boolean;
  is_transit?: boolean;
  is_active?: boolean;
}

export interface SimpleTransferItemDto {
  id?: string;
  product_id: string;
  batch_no: string;
  quantity: number;
  unit_cost?: number;
}

export interface SimpleStockTransferDto {
  id: string;
  transfer_no: string;
  source_warehouse_id: string;
  dest_warehouse_id: string;
  status: string;
  dispatch_date?: string;
  receipt_date?: string;
  created_at?: string;
  notes?: string;
  items: SimpleTransferItemDto[];
}

export type SimpleShiftingViewTab = "shifting" | "outwards" | "balance";

interface StagedLine {
  key: string;
  productId: string;
  sku: string;
  productName: string;
  size?: string | null;
  color?: string | null;
  batchNo: string;
  qty: number;
  availableInSource: number;
  unitCost: number;
}

export interface SimpleStockShiftingWorkspaceProps {
  warehouses: SimpleGodownOption[];
  batchStocks: BatchStockEntry[];
  transfers: SimpleStockTransferDto[];
  loading: boolean;
  initialMode?: "shifting" | "outwards" | "outwards-sizewise";
  onRefresh: () => void;
  onViewChallan: (transferId: string) => void;
  onViewEwayBill: (transferId: string) => void;
  onOpenEnterpriseWms: () => void;
  onNotification?: (
    title: string,
    message: string,
    type?: "success" | "error" | "info" | "warning"
  ) => void;
}

function normalizeProductSummary(raw: any): SizeMatrixProductSummary {
  return {
    id: String(raw.id),
    sku: raw.sku ?? null,
    barcode: raw.barcode ?? null,
    name: String(raw.name || raw.sku || raw.id),
    brand: raw.brand ?? null,
    category: raw.category ?? null,
    style_code: raw.style_code ?? raw.styleCode ?? null,
    color: raw.color ?? raw.shade ?? null,
    size: raw.size ?? null,
    purchase_price:
      raw.purchase_price != null ? Number(raw.purchase_price) : null,
    mrp: raw.mrp != null ? Number(raw.mrp) : null,
  };
}

export const SimpleStockShiftingWorkspace: React.FC<
  SimpleStockShiftingWorkspaceProps
> = ({
  warehouses,
  batchStocks,
  transfers,
  loading,
  initialMode = "shifting",
  onRefresh,
  onViewChallan,
  onViewEwayBill,
  onOpenEnterpriseWms,
  onNotification,
}) => {
  const locationUi = useLocationUiConfig();
  const caption = locationUi.locationCaption || "Godown";

  const activeWarehouses = useMemo(
    () =>
      warehouses.filter(
        (w) => w.is_active !== false && w.is_transit !== true
      ),
    [warehouses]
  );

  const [activeTab, setActiveTab] = useState<SimpleShiftingViewTab>(() =>
    initialMode === "outwards" ? "outwards" : "shifting"
  );
  const [sizeWiseMode, setSizeWiseMode] = useState<boolean>(
    initialMode === "outwards-sizewise"
  );
  const [transferExecutionMode, setTransferExecutionMode] = useState<
    "INSTANT_SHIFT" | "CHALLAN_IN_TRANSIT"
  >(() => (initialMode === "shifting" ? "INSTANT_SHIFT" : "CHALLAN_IN_TRANSIT"));

  // Sync when menu item changes between Shifting / Goods Outwards / Size-wise
  useEffect(() => {
    if (initialMode === "outwards") {
      setActiveTab("outwards");
      setSizeWiseMode(false);
      setTransferExecutionMode("CHALLAN_IN_TRANSIT");
    } else if (initialMode === "outwards-sizewise") {
      setActiveTab("shifting");
      setSizeWiseMode(true);
      setTransferExecutionMode("CHALLAN_IN_TRANSIT");
    } else {
      setActiveTab("shifting");
      setSizeWiseMode(false);
      setTransferExecutionMode("INSTANT_SHIFT");
    }
  }, [initialMode]);

  const [sourceWhId, setSourceWhId] = useState<string>("");
  const [destWhId, setDestWhId] = useState<string>("");
  const [remarks, setRemarks] = useState<string>("");
  const [submitting, setSubmitting] = useState<boolean>(false);

  // Catalog & Search State
  const [catalogProducts, setCatalogProducts] = useState<SizeMatrixProductSummary[]>([]);
  const [itemSearchQuery, setItemSearchQuery] = useState<string>("");
  const [searchResults, setSearchResults] = useState<SizeMatrixProductSummary[]>([]);
  const [searchingCatalog, setSearchingCatalog] = useState<boolean>(false);
  const [selectedProduct, setSelectedProduct] = useState<SizeMatrixProductSummary | null>(null);
  const [selectedBatchNo, setSelectedBatchNo] = useState<string>("");
  const [entryQty, setEntryQty] = useState<number>(1);
  const [stagedLines, setStagedLines] = useState<StagedLine[]>([]);

  // Size Matrix Qty Map: productId -> qty
  const [matrixQtys, setMatrixQtys] = useState<Record<string, number>>({});
  const [matrixQuery, setMatrixQuery] = useState<string>("");

  // History / Balance Filters
  const [transferStatusFilter, setTransferStatusFilter] = useState<string>("ALL");
  const [balanceWhFilter, setBalanceWhFilter] = useState<string>("ALL");
  const [balanceQuery, setBalanceQuery] = useState<string>("");
  const [balanceViewMode, setBalanceViewMode] = useState<"matrix" | "batches">("matrix");

  const searchInputRef = useRef<HTMLInputElement>(null);

  // Auto-select Source & Destination godowns cleanly
  useEffect(() => {
    if (activeWarehouses.length === 0) return;
    setSourceWhId((prev) =>
      prev && activeWarehouses.some((w) => w.id === prev)
        ? prev
        : activeWarehouses[0].id
    );
    setDestWhId((prev) => {
      if (prev && activeWarehouses.some((w) => w.id === prev) && prev !== sourceWhId) {
        return prev;
      }
      const fallback = activeWarehouses.find(
        (w) => w.id !== (sourceWhId || activeWarehouses[0].id)
      );
      return fallback ? fallback.id : activeWarehouses[0].id;
    });
  }, [activeWarehouses, sourceWhId]);

  // Preload initial catalog items once so instant search & Size Matrix work offline/cached
  const loadInitialCatalog = useCallback(async () => {
    try {
      const res: any = await apiFetchV1("/inventory/?page=1&page_size=100");
      const rawItems = Array.isArray(res) ? res : res?.items || [];
      setCatalogProducts(rawItems.map(normalizeProductSummary));
    } catch {
      // ignore initial catalog load failure; live search handles queries
    }
  }, []);

  useEffect(() => {
    void loadInitialCatalog();
  }, [loadInitialCatalog]);

  // Debounced live product/barcode search
  useEffect(() => {
    const q = itemSearchQuery.trim();
    if (!q) {
      setSearchResults([]);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      setSearchingCatalog(true);
      try {
        const res = await apiFetchV1<any[]>(
          `/inventory/search?q=${encodeURIComponent(q)}&limit=12`
        );
        if (!cancelled && Array.isArray(res)) {
          setSearchResults(res.map(normalizeProductSummary));
        }
      } catch {
        if (!cancelled) {
          const lower = q.toLowerCase();
          setSearchResults(
            catalogProducts
              .filter((p) =>
                [p.name, p.sku, p.barcode, p.style_code]
                  .filter(Boolean)
                  .some((v) => String(v).toLowerCase().includes(lower))
              )
              .slice(0, 12)
          );
        }
      } finally {
        if (!cancelled) setSearchingCatalog(false);
      }
    }, 180);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [itemSearchQuery, catalogProducts]);

  const productNameMap = useMemo(() => {
    const m = new Map<string, SizeMatrixProductSummary>();
    for (const p of catalogProducts) m.set(p.id, p);
    for (const p of searchResults) m.set(p.id, p);
    return m;
  }, [catalogProducts, searchResults]);

  const warehouseLabel = useCallback(
    (whId?: string) => {
      if (!whId) return "—";
      const found = warehouses.find((w) => w.id === whId);
      return found ? `${found.name} (${found.code})` : whId;
    },
    [warehouses]
  );

  const selectedProductBatches = useMemo(() => {
    if (!selectedProduct || !sourceWhId) return [];
    return getBatchesForProductInWarehouse(
      selectedProduct.id,
      sourceWhId,
      batchStocks
    );
  }, [selectedProduct, sourceWhId, batchStocks]);

  useEffect(() => {
    if (selectedProductBatches.length > 0) {
      setSelectedBatchNo(selectedProductBatches[0].batch_no);
    } else {
      setSelectedBatchNo("");
    }
  }, [selectedProductBatches]);

  const stageProductQty = useCallback(
    (
      product: SizeMatrixProductSummary,
      requestedQty: number,
      preferredBatch?: string
    ) => {
      if (!sourceWhId) {
        onNotification?.(
          "Select Source",
          `Please choose the source ${caption} first.`,
          "warning"
        );
        return false;
      }
      if (requestedQty <= 0) return false;

      const alloc = allocateBatchesForTransfer(
        product.id,
        sourceWhId,
        requestedQty,
        batchStocks,
        preferredBatch || undefined
      );

      if (alloc.totalAvailable <= 0) {
        onNotification?.(
          "No Stock in Source",
          `${product.name} has 0 available units in ${warehouseLabel(sourceWhId)}.`,
          "error"
        );
        return false;
      }
      if (alloc.shortfall > 0) {
        onNotification?.(
          "Insufficient Stock",
          `Only ${alloc.totalAvailable} units of ${product.name} available in ${warehouseLabel(sourceWhId)} (requested ${requestedQty}).`,
          "error"
        );
        return false;
      }

      setStagedLines((prev) => {
        const next = [...prev];
        for (const line of alloc.lines) {
          const lineKey = `${line.product_id}::${line.batch_no}`;
          const existingIdx = next.findIndex((item) => item.key === lineKey);
          if (existingIdx >= 0) {
            const combined = next[existingIdx].qty + line.quantity;
            if (combined > alloc.totalAvailable) {
              onNotification?.(
                "Stock Limit Reached",
                `Combined quantity (${combined}) exceeds available stock (${alloc.totalAvailable}) for ${product.name}.`,
                "warning"
              );
              return prev;
            }
            next[existingIdx] = {
              ...next[existingIdx],
              qty: combined,
            };
          } else {
            next.push({
              key: lineKey,
              productId: product.id,
              sku: product.sku || product.barcode || product.id,
              productName: product.name,
              size: product.size,
              color: product.color,
              batchNo: line.batch_no,
              qty: line.quantity,
              availableInSource: alloc.totalAvailable,
              unitCost: line.unit_cost || Number(product.purchase_price || 0),
            });
          }
        }
        return next;
      });
      return true;
    },
    [sourceWhId, batchStocks, caption, warehouseLabel, onNotification]
  );

  const handleAddSelectedProduct = () => {
    if (!selectedProduct) {
      onNotification?.(
        "Select Item",
        "Scan a barcode or pick an item from search results first.",
        "info"
      );
      return;
    }
    const ok = stageProductQty(selectedProduct, entryQty, selectedBatchNo);
    if (ok) {
      setSelectedProduct(null);
      setItemSearchQuery("");
      setSearchResults([]);
      setEntryQty(1);
      setSelectedBatchNo("");
      searchInputRef.current?.focus();
    }
  };

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      const q = itemSearchQuery.trim().toLowerCase();
      const exactMatch =
        searchResults.find(
          (p) =>
            p.barcode?.toLowerCase() === q ||
            p.sku?.toLowerCase() === q ||
            p.id.toLowerCase() === q
        ) || (searchResults.length === 1 ? searchResults[0] : null);
      if (exactMatch) {
        const added = stageProductQty(exactMatch, 1);
        if (added) {
          setItemSearchQuery("");
          setSearchResults([]);
          setSelectedProduct(null);
        }
      }
    }
  };

  // Size-wise groups combining catalog + search results
  const sizeMatrixGroups = useMemo(() => {
    const merged = Array.from(productNameMap.values());
    return groupSizeMatrixVariants(merged, matrixQuery).slice(0, 20);
  }, [productNameMap, matrixQuery]);

  const handleAddMatrixQuantities = () => {
    let addedCount = 0;
    const entries = Object.entries(matrixQtys).filter(([, qty]) => qty > 0);
    if (entries.length === 0) {
      onNotification?.(
        "No Quantities Entered",
        "Enter at least one size quantity before adding.",
        "info"
      );
      return;
    }
    for (const [productId, qty] of entries) {
      const prod = productNameMap.get(productId);
      if (prod && stageProductQty(prod, qty)) {
        addedCount += 1;
      }
    }
    if (addedCount > 0) {
      setMatrixQtys({});
      onNotification?.(
        "Sizes Added",
        `Added ${addedCount} size variant(s) to the transfer list.`,
        "success"
      );
    }
  };

  const handleExecuteTransfer = async () => {
    if (!sourceWhId || !destWhId) {
      onNotification?.(
        "Select Locations",
        `Both source and destination ${caption} are required.`,
        "error"
      );
      return;
    }
    if (sourceWhId === destWhId) {
      onNotification?.(
        "Invalid Selection",
        `Source and destination ${caption} cannot be the same.`,
        "error"
      );
      return;
    }
    if (stagedLines.length === 0) {
      onNotification?.(
        "Empty List",
        "Add at least one item before submitting.",
        "warning"
      );
      return;
    }

    setSubmitting(true);
    try {
      const idempotencyKey = `SHIFT-UI-${Date.now()}`;
      const created = await apiFetchV1<SimpleStockTransferDto>("/wms/transfers", {
        method: "POST",
        headers: { "Idempotency-Key": idempotencyKey },
        body: JSON.stringify({
          source_warehouse_id: sourceWhId,
          dest_warehouse_id: destWhId,
          notes:
            remarks.trim() ||
            (transferExecutionMode === "INSTANT_SHIFT"
              ? `Instant Stock Shift (${warehouseLabel(sourceWhId)} -> ${warehouseLabel(destWhId)})`
              : `Goods Outward Transfer (${warehouseLabel(sourceWhId)} -> ${warehouseLabel(destWhId)})`),
          items: stagedLines.map((line) => ({
            product_id: line.productId,
            batch_no: line.batchNo,
            quantity: line.qty,
            unit_cost: line.unitCost,
          })),
        }),
      });

      const dispatched = await apiFetchV1<SimpleStockTransferDto>(
        `/wms/transfers/${created.id}/dispatch`,
        { method: "POST", body: JSON.stringify({}) }
      );

      if (transferExecutionMode === "INSTANT_SHIFT") {
        await apiFetchV1<SimpleStockTransferDto>(
          `/wms/transfers/${dispatched.id}/receive`,
          {
            method: "POST",
            body: JSON.stringify({
              receipt_details: (dispatched.items || []).map((it) => ({
                item_id: it.id,
                quantity_received: Number(it.quantity),
                quantity_shortage: 0,
                quantity_damaged: 0,
              })),
            }),
          }
        );
        onNotification?.(
          "Stock Shifted",
          `${created.transfer_no}: ${stagedLines.length} item(s) shifted immediately from ${warehouseLabel(sourceWhId)} to ${warehouseLabel(destWhId)}.`,
          "success"
        );
      } else {
        onNotification?.(
          "Goods Dispatched",
          `${created.transfer_no}: Stock dispatched and marked IN_TRANSIT to ${warehouseLabel(destWhId)}.`,
          "success"
        );
      }

      setStagedLines([]);
      setRemarks("");
      onRefresh();
    } catch (err: any) {
      onNotification?.("Transfer Failed", toFriendlyError(err), "error");
    } finally {
      setSubmitting(false);
    }
  };

  const handleReceivePending = async (transfer: SimpleStockTransferDto) => {
    setSubmitting(true);
    try {
      await apiFetchV1(`/wms/transfers/${transfer.id}/receive`, {
        method: "POST",
        body: JSON.stringify({
          receipt_details: (transfer.items || []).map((it) => ({
            item_id: it.id,
            quantity_received: Number(it.quantity),
            quantity_shortage: 0,
            quantity_damaged: 0,
          })),
        }),
      });
      onNotification?.(
        "Stock Received",
        `${transfer.transfer_no} received into ${warehouseLabel(transfer.dest_warehouse_id)}.`,
        "success"
      );
      onRefresh();
    } catch (err: any) {
      onNotification?.("Receive Failed", toFriendlyError(err), "error");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDispatchDraft = async (transferId: string) => {
    setSubmitting(true);
    try {
      await apiFetchV1(`/wms/transfers/${transferId}/dispatch`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      onNotification?.(
        "Dispatched",
        "Transfer marked IN_TRANSIT and source stock deducted.",
        "success"
      );
      onRefresh();
    } catch (err: any) {
      onNotification?.("Dispatch Failed", toFriendlyError(err), "error");
    } finally {
      setSubmitting(false);
    }
  };

  const totalStagedQty = useMemo(
    () => stagedLines.reduce((sum, l) => sum + l.qty, 0),
    [stagedLines]
  );

  const filteredTransfers = useMemo(() => {
    if (transferStatusFilter === "ALL") return transfers;
    return transfers.filter((t) => t.status === transferStatusFilter);
  }, [transfers, transferStatusFilter]);

  const filteredBalanceRows = useMemo(() => {
    const q = balanceQuery.trim().toLowerCase();
    return batchStocks.filter((b) => {
      if (balanceWhFilter !== "ALL" && b.warehouse_id !== balanceWhFilter) {
        return false;
      }
      if (!q) return true;
      const prod = productNameMap.get(b.product_id);
      return (
        b.product_id.toLowerCase().includes(q) ||
        b.batch_no.toLowerCase().includes(q) ||
        (prod?.name || "").toLowerCase().includes(q) ||
        (prod?.sku || "").toLowerCase().includes(q) ||
        (prod?.barcode || "").toLowerCase().includes(q)
      );
    });
  }, [batchStocks, balanceWhFilter, balanceQuery, productNameMap]);

  const godownMatrixRows = useMemo(
    () =>
      buildProductByGodownMatrix(
        batchStocks,
        activeWarehouses,
        productNameMap,
        balanceQuery
      ),
    [batchStocks, activeWarehouses, productNameMap, balanceQuery]
  );

  return (
    <div
      className="flex flex-col h-full bg-theme-base text-theme-body font-sans overflow-hidden"
      data-testid="simple-stock-shifting-workspace"
    >
      {/* Top Bar */}
      <div className="px-5 py-3 bg-theme-surface-1 border-b border-theme-divider flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3">
          <div className="p-2 rounded-xl bg-sky-500/10 border border-sky-500/20 text-sky-400">
            <ArrowRightLeft className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-theme-text-primary flex items-center gap-2">
              <span>Stock Shifting &amp; Goods Outwards</span>
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-sky-500/10 text-sky-400 border border-sky-500/20 font-semibold">
                Simple Retail Mode
              </span>
            </h2>
            <p className="text-[11px] text-theme-muted">
              Fast {caption.toLowerCase()}-to-{caption.toLowerCase()} shifting, size-wise outward entry, and live {caption.toLowerCase()} balance
            </p>
          </div>
        </div>

        {/* Sub-Tabs */}
        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex bg-theme-surface-2 p-1 rounded-xl border border-theme-divider">
            <button
              type="button"
              data-testid="simple-tab-shifting"
              onClick={() => setActiveTab("shifting")}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-all ${
                activeTab === "shifting"
                  ? "bg-sky-600 text-white shadow-xs"
                  : "text-theme-muted hover:text-theme-body"
              }`}
            >
              <ArrowRightLeft className="w-3.5 h-3.5" />
              Stock Shifting
            </button>
            <button
              type="button"
              data-testid="simple-tab-outwards"
              onClick={() => setActiveTab("outwards")}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-all ${
                activeTab === "outwards"
                  ? "bg-sky-600 text-white shadow-xs"
                  : "text-theme-muted hover:text-theme-body"
              }`}
            >
              <Truck className="w-3.5 h-3.5" />
              Goods Outwards ({transfers.length})
            </button>
            <button
              type="button"
              data-testid="simple-tab-balance"
              onClick={() => setActiveTab("balance")}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-all ${
                activeTab === "balance"
                  ? "bg-sky-600 text-white shadow-xs"
                  : "text-theme-muted hover:text-theme-body"
              }`}
            >
              <Boxes className="w-3.5 h-3.5" />
              Stock by {caption}
            </button>
          </div>

          <button
            type="button"
            onClick={onRefresh}
            className="p-2 rounded-lg bg-theme-surface-2 border border-theme-divider hover:bg-theme-surface-hover text-theme-body cursor-pointer"
            title="Refresh stock and transfers"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
          </button>

          <button
            type="button"
            data-testid="open-enterprise-wms-btn"
            onClick={onOpenEnterpriseWms}
            className="px-3 py-1.5 rounded-lg bg-theme-surface-2 hover:bg-theme-surface-hover border border-theme-divider text-[11px] font-semibold text-theme-muted hover:text-theme-body flex items-center gap-1.5 cursor-pointer"
            title="Switch to full Warehouse Management Console (Bins, Wave Picking, Dock Doors)"
          >
            <Wrench className="w-3.5 h-3.5" />
            Enterprise WMS
          </button>
        </div>
      </div>

      {/* Main Content */}
      <div className="flex-1 overflow-y-auto p-5">
        {activeTab === "shifting" && (
          <div className="space-y-4 max-w-6xl mx-auto">
            {/* Shoper-Style Header Card: From -> To + Options */}
            <div className="bg-theme-surface-1 border border-theme-divider rounded-xl p-4 space-y-3">
              <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                <div className="md:col-span-3">
                  <label className="block text-[11px] font-semibold text-theme-muted mb-1">
                    From {caption} (Source)
                  </label>
                  <select
                    data-testid="simple-source-warehouse"
                    value={sourceWhId}
                    onChange={(e) => {
                      setSourceWhId(e.target.value);
                      setStagedLines([]);
                    }}
                    className="w-full bg-theme-surface-2 border border-theme-divider rounded-lg px-2.5 py-2 text-xs font-semibold text-theme-body focus:outline-none focus:border-sky-500"
                  >
                    {activeWarehouses.map((w) => (
                      <option key={w.id} value={w.id}>
                        [{w.code}] {w.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="hidden md:flex md:col-span-1 justify-center pb-2 text-sky-400">
                  <ArrowRight className="w-5 h-5" />
                </div>

                <div className="md:col-span-3">
                  <label className="block text-[11px] font-semibold text-theme-muted mb-1">
                    To {caption} (Destination)
                  </label>
                  <select
                    data-testid="simple-dest-warehouse"
                    value={destWhId}
                    onChange={(e) => setDestWhId(e.target.value)}
                    className="w-full bg-theme-surface-2 border border-theme-divider rounded-lg px-2.5 py-2 text-xs font-semibold text-theme-body focus:outline-none focus:border-sky-500"
                  >
                    {activeWarehouses.map((w) => (
                      <option key={w.id} value={w.id}>
                        [{w.code}] {w.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="md:col-span-3">
                  <label className="block text-[11px] font-semibold text-theme-muted mb-1">
                    Movement Type
                  </label>
                  <div className="flex rounded-lg bg-theme-surface-2 p-0.5 border border-theme-divider text-[11px]">
                    <button
                      type="button"
                      onClick={() => setTransferExecutionMode("INSTANT_SHIFT")}
                      className={`flex-1 py-1.5 rounded-md font-semibold cursor-pointer transition-all ${
                        transferExecutionMode === "INSTANT_SHIFT"
                          ? "bg-emerald-600 text-white"
                          : "text-theme-muted hover:text-theme-body"
                      }`}
                    >
                      Instant Shift
                    </button>
                    <button
                      type="button"
                      onClick={() => setTransferExecutionMode("CHALLAN_IN_TRANSIT")}
                      className={`flex-1 py-1.5 rounded-md font-semibold cursor-pointer transition-all ${
                        transferExecutionMode === "CHALLAN_IN_TRANSIT"
                          ? "bg-amber-600 text-white"
                          : "text-theme-muted hover:text-theme-body"
                      }`}
                    >
                      Branch Challan
                    </button>
                  </div>
                </div>

                <div className="md:col-span-2 flex items-center justify-end">
                  <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-theme-surface-2 border border-theme-divider cursor-pointer text-xs font-semibold select-none">
                    <input
                      type="checkbox"
                      data-testid="toggle-size-wise-entry"
                      checked={sizeWiseMode}
                      onChange={(e) => setSizeWiseMode(e.target.checked)}
                      className="rounded border-theme-divider text-sky-500"
                    />
                    <Grid3X3 className="w-3.5 h-3.5 text-sky-400" />
                    <span>Size-wise</span>
                  </label>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-12 gap-3 pt-1">
                <div className="md:col-span-8">
                  <input
                    type="text"
                    value={remarks}
                    onChange={(e) => setRemarks(e.target.value)}
                    placeholder={`Remarks / Slip Reference (optional — e.g. Move top-selling sizes to ${caption})`}
                    className="w-full bg-theme-surface-2 border border-theme-divider rounded-lg px-3 py-1.5 text-xs text-theme-body focus:outline-none focus:border-sky-500"
                  />
                </div>
                {locationUi.allowCurrStockEditInShifting && (
                  <div className="md:col-span-4 flex items-center justify-end text-[11px] text-emerald-400 font-medium">
                    <PackageCheck className="w-3.5 h-3.5 mr-1.5" />
                    Live {caption} stock checks enabled (`AllowCurrStockEditinShifting`)
                  </div>
                )}
              </div>
            </div>

            {/* Entry Section: Barcode Scan OR Size-wise Matrix */}
            {!sizeWiseMode ? (
              <div className="bg-theme-surface-1 border border-theme-divider rounded-xl p-4 space-y-3">
                <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                  <div className="md:col-span-6 relative">
                    <label className="block text-[11px] font-semibold text-theme-muted mb-1">
                      Scan Barcode or Search Item Name / Style / SKU
                    </label>
                    <div className="relative">
                      <Search className="w-4 h-4 text-theme-muted absolute left-3 top-2.5" />
                      <input
                        ref={searchInputRef}
                        type="text"
                        data-testid="simple-item-search-input"
                        value={itemSearchQuery}
                        onChange={(e) => {
                          setItemSearchQuery(e.target.value);
                          setSelectedProduct(null);
                        }}
                        onKeyDown={handleSearchKeyDown}
                        placeholder="Scan barcode + Enter, or type item name / SKU..."
                        className="w-full bg-theme-surface-2 border border-theme-divider rounded-lg pl-9 pr-3 py-2 text-xs text-theme-body focus:outline-none focus:border-sky-500"
                      />
                    </div>
                    {itemSearchQuery.trim() && !selectedProduct && (
                      <div className="absolute z-30 left-0 right-0 mt-1 max-h-60 overflow-y-auto bg-theme-surface-1 border border-theme-divider rounded-xl shadow-xl divide-y divide-theme-divider/50">
                        {searchingCatalog ? (
                          <div className="p-3 text-xs text-theme-muted">Searching catalog...</div>
                        ) : searchResults.length === 0 ? (
                          <div className="p-3 text-xs text-theme-muted">No matching items found.</div>
                        ) : (
                          searchResults.map((prod) => {
                            const avail = getAvailableQtyForProductInWarehouse(
                              prod.id,
                              sourceWhId,
                              batchStocks
                            );
                            return (
                              <button
                                key={prod.id}
                                type="button"
                                onClick={() => {
                                  setSelectedProduct(prod);
                                  setItemSearchQuery(
                                    `${prod.name}${prod.size ? ` (${prod.size})` : ""}`
                                  );
                                }}
                                className="w-full text-left px-3 py-2 hover:bg-theme-surface-hover flex items-center justify-between gap-2 text-xs cursor-pointer"
                              >
                                <div className="min-w-0">
                                  <p className="font-semibold text-theme-text-primary truncate">
                                    {prod.name}
                                  </p>
                                  <p className="text-[10px] text-theme-muted font-mono">
                                    SKU: {prod.sku || "—"} · Size: {prod.size || "—"} · Shade: {prod.color || "—"}
                                  </p>
                                </div>
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold font-mono shrink-0 ${
                                    avail > 0
                                      ? "bg-emerald-500/10 text-emerald-400 border border-emerald-500/20"
                                      : "bg-rose-500/10 text-rose-400 border border-rose-500/20"
                                  }`}
                                >
                                  Avail: {avail}
                                </span>
                              </button>
                            );
                          })
                        )}
                      </div>
                    )}
                  </div>

                  <div className="md:col-span-3">
                    <label className="block text-[11px] font-semibold text-theme-muted mb-1">
                      Batch (Auto-Selected FEFO)
                    </label>
                    <select
                      value={selectedBatchNo}
                      onChange={(e) => setSelectedBatchNo(e.target.value)}
                      disabled={selectedProductBatches.length === 0}
                      className="w-full bg-theme-surface-2 border border-theme-divider rounded-lg px-2.5 py-2 text-xs font-mono text-theme-body focus:outline-none focus:border-sky-500"
                    >
                      {selectedProductBatches.length === 0 ? (
                        <option value="">Auto-pick on item select</option>
                      ) : (
                        selectedProductBatches.map((b) => (
                          <option key={b.id} value={b.batch_no}>
                            {b.batch_no} (Avail: {b.available_quantity})
                          </option>
                        ))
                      )}
                    </select>
                  </div>

                  <div className="md:col-span-1">
                    <label className="block text-[11px] font-semibold text-theme-muted mb-1">
                      Qty
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={entryQty}
                      onChange={(e) => setEntryQty(Math.max(1, Number(e.target.value) || 1))}
                      className="w-full bg-theme-surface-2 border border-theme-divider rounded-lg px-2.5 py-2 text-xs font-mono text-theme-body focus:outline-none focus:border-sky-500"
                    />
                  </div>

                  <div className="md:col-span-2">
                    <button
                      type="button"
                      data-testid="simple-add-line-btn"
                      onClick={handleAddSelectedProduct}
                      className="w-full py-2 px-3 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-all"
                    >
                      <Plus className="w-4 h-4" />
                      Add Item
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              /* Shoper 9 Size-Wise Entry Grid */
              <div className="bg-theme-surface-1 border border-theme-divider rounded-xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-xs font-bold text-theme-text-primary flex items-center gap-1.5">
                      <Grid3X3 className="w-4 h-4 text-sky-400" />
                      Size-wise Transfer Grid (Style × Color × Size)
                    </h3>
                    <p className="text-[11px] text-theme-muted">
                      Type quantities under each size directly and add all sizes in one click
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={matrixQuery}
                      onChange={(e) => setMatrixQuery(e.target.value)}
                      placeholder="Filter style, brand, color..."
                      className="bg-theme-surface-2 border border-theme-divider rounded-lg px-3 py-1.5 text-xs text-theme-body focus:outline-none focus:border-sky-500"
                    />
                    <button
                      type="button"
                      data-testid="add-size-matrix-btn"
                      onClick={handleAddMatrixQuantities}
                      className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add Entered Sizes
                    </button>
                  </div>
                </div>

                <div className="max-h-64 overflow-y-auto space-y-2.5">
                  {sizeMatrixGroups.length === 0 ? (
                    <div className="text-center py-6 text-xs text-theme-muted">
                      No styles matching filter in catalog.
                    </div>
                  ) : (
                    sizeMatrixGroups.map((group) => (
                      <div
                        key={group.key}
                        className="border border-theme-divider rounded-lg p-3 bg-theme-surface-2/40 space-y-2"
                      >
                        <div className="flex items-center justify-between text-xs">
                          <div className="font-bold text-theme-text-primary">
                            {group.title}{" "}
                            <span className="text-theme-muted font-normal">
                              · {group.brand} · Shade: {group.color}
                            </span>
                          </div>
                          <span className="text-[10px] font-mono text-theme-muted">
                            {group.styleCode}
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {group.variants.map(({ product, sizeLabel }) => {
                            const avail = getAvailableQtyForProductInWarehouse(
                              product.id,
                              sourceWhId,
                              batchStocks
                            );
                            const val = matrixQtys[product.id] || 0;
                            return (
                              <div
                                key={product.id}
                                className="flex flex-col items-center bg-theme-surface-1 border border-theme-divider rounded-lg p-1.5 min-w-[74px]"
                              >
                                <span className="text-[10px] font-bold text-theme-text-primary">
                                  {sizeLabel}
                                </span>
                                <span
                                  className={`text-[9px] font-mono mb-1 ${
                                    avail > 0 ? "text-emerald-400" : "text-theme-muted"
                                  }`}
                                >
                                  Avail: {avail}
                                </span>
                                <input
                                  type="number"
                                  min={0}
                                  max={avail > 0 ? avail : undefined}
                                  disabled={avail <= 0}
                                  value={val || ""}
                                  placeholder="0"
                                  onChange={(e) => {
                                    const num = Math.max(0, Number(e.target.value) || 0);
                                    setMatrixQtys((prev) => ({
                                      ...prev,
                                      [product.id]: num,
                                    }));
                                  }}
                                  className="w-14 text-center bg-theme-surface-2 border border-theme-divider rounded px-1 py-0.5 text-xs font-mono text-theme-body disabled:opacity-40"
                                />
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {/* Staged Transfer Grid */}
            <div className="bg-theme-surface-1 border border-theme-divider rounded-xl overflow-hidden">
              <div className="px-4 py-2.5 bg-theme-surface-2/60 border-b border-theme-divider flex items-center justify-between text-xs">
                <span className="font-bold text-theme-text-primary">
                  Items to {transferExecutionMode === "INSTANT_SHIFT" ? "Shift" : "Send"} ({stagedLines.length} lines · {totalStagedQty} units)
                </span>
                {stagedLines.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setStagedLines([])}
                    className="text-rose-400 hover:underline text-[11px] cursor-pointer"
                  >
                    Clear All
                  </button>
                )}
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-theme-divider text-theme-muted bg-theme-surface-2/30">
                      <th className="py-2 px-3">#</th>
                      <th className="py-2 px-3">Item / SKU</th>
                      <th className="py-2 px-3">Size / Shade</th>
                      <th className="py-2 px-3">Batch</th>
                      <th className="py-2 px-3 text-right">Source Avail</th>
                      <th className="py-2 px-3 text-right">Transfer Qty</th>
                      <th className="py-2 px-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-theme-divider/40">
                    {stagedLines.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-8 text-center text-theme-muted">
                          Scan a barcode or search an item above to start shifting stock.
                        </td>
                      </tr>
                    ) : (
                      stagedLines.map((line, idx) => (
                        <tr key={line.key} className="hover:bg-theme-surface-hover/30">
                          <td className="py-2 px-3 font-mono text-theme-muted">{idx + 1}</td>
                          <td className="py-2 px-3">
                            <div className="font-semibold text-theme-text-primary">
                              {line.productName}
                            </div>
                            <div className="text-[10px] font-mono text-theme-muted">
                              {line.sku}
                            </div>
                          </td>
                          <td className="py-2 px-3 text-theme-muted">
                            {line.size || "—"} / {line.color || "—"}
                          </td>
                          <td className="py-2 px-3 font-mono text-indigo-400">{line.batchNo}</td>
                          <td className="py-2 px-3 text-right font-mono text-emerald-400">
                            {line.availableInSource}
                          </td>
                          <td className="py-2 px-3 text-right font-mono font-bold">
                            {line.qty}
                          </td>
                          <td className="py-2 px-3 text-right">
                            <button
                              type="button"
                              onClick={() =>
                                setStagedLines((prev) =>
                                  prev.filter((l) => l.key !== line.key)
                                )
                              }
                              className="p-1 text-rose-400 hover:text-rose-300 cursor-pointer"
                              title="Remove line"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              <div className="px-4 py-3 bg-theme-surface-2/50 border-t border-theme-divider flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs text-theme-muted">
                  From <strong className="text-theme-body">{warehouseLabel(sourceWhId)}</strong>{" "}
                  → To <strong className="text-theme-body">{warehouseLabel(destWhId)}</strong>
                </div>
                <button
                  type="button"
                  data-testid="simple-execute-transfer-btn"
                  disabled={submitting || stagedLines.length === 0 || sourceWhId === destWhId}
                  onClick={handleExecuteTransfer}
                  className="px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-white text-xs font-bold flex items-center gap-2 cursor-pointer transition-all"
                >
                  <Send className="w-3.5 h-3.5" />
                  {submitting
                    ? "Processing..."
                    : transferExecutionMode === "INSTANT_SHIFT"
                    ? "Shift Stock Now (Instant)"
                    : "Dispatch Goods Challan"}
                </button>
              </div>
            </div>
          </div>
        )}

        {activeTab === "outwards" && (
          <div className="space-y-4 max-w-6xl mx-auto">
            <div className="flex flex-wrap items-center justify-between gap-2 bg-theme-surface-1 border border-theme-divider rounded-xl p-3">
              <div className="flex items-center gap-1.5 flex-wrap">
                {[
                  { id: "ALL", label: "All Transfers" },
                  { id: "IN_TRANSIT", label: "In Transit (Pending Receipt)" },
                  { id: "DRAFT", label: "Draft (Ready to Dispatch)" },
                  { id: "RECEIVED", label: "Received" },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setTransferStatusFilter(tab.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                      transferStatusFilter === tab.id
                        ? "bg-sky-600 text-white"
                        : "bg-theme-surface-2 text-theme-muted hover:text-theme-body"
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => {
                  setTransferExecutionMode("CHALLAN_IN_TRANSIT");
                  setActiveTab("shifting");
                }}
                className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                New Goods Outward / Transfer
              </button>
            </div>

            {filteredTransfers.length === 0 ? (
              <div className="bg-theme-surface-1 border border-theme-divider rounded-xl p-10 text-center text-xs text-theme-muted">
                No goods outwards or transfer entries found for this filter.
              </div>
            ) : (
              <div className="space-y-2.5">
                {filteredTransfers.map((t) => (
                  <div
                    key={t.id}
                    className="bg-theme-surface-1 border border-theme-divider rounded-xl p-4 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold font-mono text-sky-400">
                          {t.transfer_no}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                            t.status === "RECEIVED"
                              ? "bg-emerald-500/10 text-emerald-400 border border-emerald-500/20"
                              : t.status === "IN_TRANSIT"
                              ? "bg-amber-500/10 text-amber-400 border border-amber-500/20"
                              : "bg-slate-500/10 text-slate-400 border border-slate-500/20"
                          }`}
                        >
                          {t.status}
                        </span>
                      </div>
                      <p className="text-xs text-theme-body font-medium">
                        {warehouseLabel(t.source_warehouse_id)} →{" "}
                        {warehouseLabel(t.dest_warehouse_id)}
                      </p>
                      <p className="text-[11px] text-theme-muted">
                        {(t.items || []).length} line(s) ·{" "}
                        {(t.items || []).reduce((s, i) => s + Number(i.quantity || 0), 0)}{" "}
                        units{t.notes ? ` · ${t.notes}` : ""}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        type="button"
                        onClick={() => onViewChallan(t.id)}
                        className="px-2.5 py-1.5 rounded-lg bg-theme-surface-2 hover:bg-theme-surface-hover border border-theme-divider text-xs font-semibold text-indigo-400 flex items-center gap-1 cursor-pointer"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        Challan
                      </button>
                      <button
                        type="button"
                        onClick={() => onViewEwayBill(t.id)}
                        className="px-2.5 py-1.5 rounded-lg bg-theme-surface-2 hover:bg-theme-surface-hover border border-theme-divider text-xs font-semibold text-emerald-400 flex items-center gap-1 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        E-Way JSON
                      </button>
                      {t.status === "DRAFT" && (
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() => handleDispatchDraft(t.id)}
                          className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                        >
                          <Truck className="w-3.5 h-3.5" />
                          Dispatch
                        </button>
                      )}
                      {t.status === "IN_TRANSIT" && (
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() => handleReceivePending(t)}
                          className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Receive Stock
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {activeTab === "balance" && (
          <div className="space-y-4 max-w-6xl mx-auto">
            <div className="bg-theme-surface-1 border border-theme-divider rounded-xl p-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 flex-1 min-w-[220px]">
                <Search className="w-4 h-4 text-theme-muted" />
                <input
                  type="text"
                  value={balanceQuery}
                  onChange={(e) => setBalanceQuery(e.target.value)}
                  placeholder={`Search item, SKU, or batch across ${caption.toLowerCase()}s...`}
                  className="w-full max-w-sm bg-theme-surface-2 border border-theme-divider rounded-lg px-3 py-1.5 text-xs text-theme-body focus:outline-none focus:border-sky-500"
                />
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <div className="flex rounded-lg bg-theme-surface-2 p-0.5 border border-theme-divider text-[11px]">
                  <button
                    type="button"
                    data-testid="balance-mode-matrix"
                    onClick={() => setBalanceViewMode("matrix")}
                    className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                      balanceViewMode === "matrix"
                        ? "bg-sky-600 text-white"
                        : "text-theme-muted hover:text-theme-body"
                    }`}
                  >
                    By {caption} Matrix
                  </button>
                  <button
                    type="button"
                    data-testid="balance-mode-batches"
                    onClick={() => setBalanceViewMode("batches")}
                    className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                      balanceViewMode === "batches"
                        ? "bg-sky-600 text-white"
                        : "text-theme-muted hover:text-theme-body"
                    }`}
                  >
                    Batch Details
                  </button>
                </div>
                {balanceViewMode === "batches" && (
                  <>
                    <WarehouseIcon className="w-4 h-4 text-theme-muted" />
                    <select
                      value={balanceWhFilter}
                      onChange={(e) => setBalanceWhFilter(e.target.value)}
                      className="bg-theme-surface-2 border border-theme-divider rounded-lg px-3 py-1.5 text-xs text-theme-body focus:outline-none focus:border-sky-500"
                    >
                      <option value="ALL">All {caption}s ({activeWarehouses.length})</option>
                      {activeWarehouses.map((w) => (
                        <option key={w.id} value={w.id}>
                          [{w.code}] {w.name}
                        </option>
                      ))}
                    </select>
                  </>
                )}
              </div>
            </div>

            <div className="bg-theme-surface-1 border border-theme-divider rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                {balanceViewMode === "matrix" ? (
                  <table className="w-full text-left text-xs" data-testid="godown-stock-matrix-table">
                    <thead>
                      <tr className="bg-theme-surface-2/60 border-b border-theme-divider text-theme-muted">
                        <th className="py-2.5 px-3">Item / SKU</th>
                        <th className="py-2.5 px-3">Size</th>
                        <th className="py-2.5 px-3 text-right">Total Avail</th>
                        {activeWarehouses.slice(0, 8).map((w) => (
                          <th key={w.id} className="py-2.5 px-3 text-right whitespace-nowrap" title={w.name}>
                            {w.code}
                          </th>
                        ))}
                        <th className="py-2.5 px-3 text-right">Est. Value</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-theme-divider/40">
                      {godownMatrixRows.length === 0 ? (
                        <tr>
                          <td
                            colSpan={4 + Math.min(activeWarehouses.length, 8)}
                            className="py-8 text-center text-theme-muted"
                          >
                            No stock balances matching filter criteria.
                          </td>
                        </tr>
                      ) : (
                        godownMatrixRows.map((row) => (
                          <tr key={row.productId} className="hover:bg-theme-surface-hover/30">
                            <td className="py-2 px-3">
                              <div className="font-semibold text-theme-body">{row.productName}</div>
                              <div className="text-[10px] font-mono text-theme-muted">{row.sku}</div>
                            </td>
                            <td className="py-2 px-3 text-theme-muted">{row.size}</td>
                            <td className="py-2 px-3 text-right font-mono font-bold text-emerald-400">
                              {row.totalAvailable.toFixed(0)}
                            </td>
                            {activeWarehouses.slice(0, 8).map((w) => {
                              const qty = row.byWarehouse[w.id] || 0;
                              return (
                                <td
                                  key={w.id}
                                  className={`py-2 px-3 text-right font-mono ${
                                    qty > 0 ? "text-theme-body font-semibold" : "text-theme-muted/50"
                                  }`}
                                >
                                  {qty.toFixed(0)}
                                </td>
                              );
                            })}
                            <td className="py-2 px-3 text-right font-mono">
                              ₹{row.totalValue.toFixed(2)}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                ) : (
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="bg-theme-surface-2/60 border-b border-theme-divider text-theme-muted">
                        <th className="py-2.5 px-3">{caption}</th>
                        <th className="py-2.5 px-3">Item / Product</th>
                        <th className="py-2.5 px-3">Batch</th>
                        <th className="py-2.5 px-3 text-right">On Hand</th>
                        <th className="py-2.5 px-3 text-right">Reserved</th>
                        <th className="py-2.5 px-3 text-right">Available</th>
                        <th className="py-2.5 px-3 text-right">Cost Rate</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-theme-divider/40">
                      {filteredBalanceRows.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="py-8 text-center text-theme-muted">
                            No stock balances matching filter criteria.
                          </td>
                        </tr>
                      ) : (
                        filteredBalanceRows.map((row) => {
                          const prod = productNameMap.get(row.product_id);
                          return (
                            <tr key={row.id} className="hover:bg-theme-surface-hover/30">
                              <td className="py-2 px-3 font-medium text-theme-text-primary">
                                {warehouseLabel(row.warehouse_id)}
                              </td>
                              <td className="py-2 px-3">
                                <div className="font-semibold text-theme-body">
                                  {prod?.name || row.product_id}
                                </div>
                                {prod?.sku && (
                                  <div className="text-[10px] font-mono text-theme-muted">
                                    {prod.sku}
                                    {prod.size ? ` · Size ${prod.size}` : ""}
                                  </div>
                                )}
                              </td>
                              <td className="py-2 px-3 font-mono text-indigo-400">
                                {row.batch_no}
                              </td>
                              <td className="py-2 px-3 text-right font-mono">
                                {Number(row.quantity).toFixed(2)}
                              </td>
                              <td className="py-2 px-3 text-right font-mono text-amber-400">
                                {Number(row.reserved_quantity).toFixed(2)}
                              </td>
                              <td className="py-2 px-3 text-right font-mono font-bold text-emerald-400">
                                {Number(row.available_quantity).toFixed(2)}
                              </td>
                              <td className="py-2 px-3 text-right font-mono">
                                ₹{Number(row.purchase_rate || 0).toFixed(2)}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
