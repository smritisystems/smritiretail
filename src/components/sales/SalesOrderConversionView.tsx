/**
 * Project      : SMRITI Retail OS
 * Module       : Sales Order Conversion Workbench
 * Author       : Jawahar Ramkripal Mallah <AITDL-Architect>
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 1.0.0
 * Created      : 2026-12-26
 * Modified     : 2026-12-26
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Internal
 */

import React, { useEffect, useMemo, useState } from "react";
import { ArrowRight, CheckCircle2, AlertCircle, Loader2, Layers } from "lucide-react";
import { apiFetchV1, getTenantCompanyContext } from "../../lib/apiFetchV1.ts";
import { fetchActiveDispatchWarehouses, pickDefaultDispatchWarehouse } from "../../utils/dispatchWarehouse.ts";
import { formatCurrency } from "../../utils/formatters.ts";
import type { PreparedSource, SelectedSourceBilling } from "../billing/modals/SourceBillingSelectionModal.tsx";
import type { SalesOrderRecord } from "./SalesOrderSuiteTypes.ts";

interface Props {
  orders: SalesOrderRecord[];
  initialOrderId?: string | null;
  onRefresh: () => Promise<void> | void;
  onPushToBilling?: (selection: SelectedSourceBilling) => void;
  onNotification?: (title: string, msg: string, type?: "success" | "error" | "info") => void;
}

export const SalesOrderConversionView: React.FC<Props> = ({
  orders,
  initialOrderId,
  onRefresh,
  onPushToBilling,
  onNotification,
}) => {
  const eligibleOrders = useMemo(
    () =>
      orders.filter((o) => {
        const st = String(o.status || "").toUpperCase();
        const fs = String(o.fulfillment_status || "UNFULFILLED").toUpperCase();
        return !["CANCELLED", "CLOSED", "REJECTED", "COMPLETED", "DRAFT"].includes(st) && fs !== "FULLY_BILLED" && Number(o.pending_qty || 0) > 0;
      }),
    [orders],
  );

  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    initialOrderId ? [initialOrderId] : eligibleOrders[0] ? [eligibleOrders[0].id] : [],
  );
  const [prepared, setPrepared] = useState<(PreparedSource & {
    advance_available_total?: number | string;
    allow_rate_edit_on_conversion?: boolean;
    allow_extra_items_with_recall?: boolean;
  }) | null>(null);
  const [commitEnabled, setCommitEnabled] = useState(false);
  const [loadingPrepare, setLoadingPrepare] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [quantities, setQuantities] = useState<Record<string, string>>({});
  const [rateOverrides, setRateOverrides] = useState<Record<string, string>>({});
  const [settlementMode, setSettlementMode] = useState<"CASH" | "CREDIT">("CASH");
  const [dispatchWarehouseId, setDispatchWarehouseId] = useState<string | null>(null);

  useEffect(() => {
    if (initialOrderId) {
      setSelectedIds([initialOrderId]);
    }
  }, [initialOrderId]);

  useEffect(() => {
    void apiFetchV1<{ commit_enabled: boolean }>("/billing/sources/capabilities")
      .then((res) => setCommitEnabled(Boolean(res?.commit_enabled)))
      .catch(() => setCommitEnabled(false));
    const branchId = getTenantCompanyContext()?.branchId;
    void fetchActiveDispatchWarehouses().then((list) => {
      const def = pickDefaultDispatchWarehouse(list, branchId);
      if (def?.id) setDispatchWarehouseId(def.id);
    });
  }, []);

  useEffect(() => {
    if (selectedIds.length === 0) {
      setPrepared(null);
      return;
    }
    let active = true;
    setLoadingPrepare(true);
    setError(null);
    const body =
      selectedIds.length === 1
        ? { source_type: "SALES_ORDER", source_document_id: selectedIds[0] }
        : { source_type: "SALES_ORDER", source_document_ids: selectedIds };

    void apiFetchV1<any>("/billing/sources/prepare", {
      method: "POST",
      body: JSON.stringify(body),
    })
      .then((res) => {
        if (!active) return;
        setPrepared(res);
        const qMap: Record<string, string> = {};
        const rMap: Record<string, string> = {};
        for (const line of res?.lines || []) {
          const rem = Number(line.remaining_quantity || 0);
          const stock = line.stock_on_hand == null ? rem : Number(line.stock_on_hand);
          qMap[line.source_line_id] = line.eligible && rem > 0 ? String(Math.min(rem, Math.max(0, stock || rem))) : "0";
          rMap[line.source_line_id] = String(Number(line.unit_price || 0).toFixed(2));
        }
        setQuantities(qMap);
        setRateOverrides(rMap);
      })
      .catch((err) => {
        if (active) {
          setPrepared(null);
          setError(err instanceof Error ? err.message : "Could not prepare selected order(s).");
        }
      })
      .finally(() => {
        if (active) setLoadingPrepare(false);
      });

    return () => {
      active = false;
    };
  }, [selectedIds.join(",")]);

  const toggleOrder = (ord: SalesOrderRecord) => {
    setError(null);
    if (selectedIds.includes(ord.id)) {
      setSelectedIds((prev) => prev.filter((id) => id !== ord.id));
      return;
    }
    if (selectedIds.length >= 20) {
      setError("Maximum 20 Sales Orders can be consolidated into one invoice.");
      return;
    }
    const existingCustomer = orders.find((x) => x.id === selectedIds[0])?.customer_id;
    if (existingCustomer && ord.customer_id && existingCustomer !== ord.customer_id) {
      setSelectedIds([ord.id]);
      return;
    }
    setSelectedIds((prev) => [...prev, ord.id]);
  };

  const allowRateEdit = Boolean(prepared?.allow_rate_edit_on_conversion);
  const advanceAvailable = Number(prepared?.advance_available_total || 0);

  const summary = useMemo(() => {
    let gross = 0;
    let totalQty = 0;
    let selectedLines = 0;
    for (const line of prepared?.lines || []) {
      if (!line.eligible) continue;
      const q = Number(quantities[line.source_line_id] || 0);
      if (!Number.isFinite(q) || q <= 0) continue;
      const rate = allowRateEdit ? Number(rateOverrides[line.source_line_id] || line.unit_price || 0) : Number(line.unit_price || 0);
      const discPct = Number(line.discount_percent || 0);
      const gst = Number(line.gst_rate || 0);
      const taxable = q * rate * (1 - discPct / 100);
      gross += taxable * (1 + gst / 100);
      totalQty += q;
      selectedLines += 1;
    }
    const advApplied = Math.min(advanceAvailable, gross);
    return {
      gross,
      advApplied,
      netPayable: Math.max(0, gross - advApplied),
      totalQty,
      selectedLines,
    };
  }, [prepared, quantities, rateOverrides, allowRateEdit, advanceAvailable]);

  const buildSelection = (): SelectedSourceBilling | null => {
    if (!prepared) return null;
    const lines = (prepared.lines || [])
      .filter((l) => l.eligible)
      .flatMap((l) => {
        const qty = Number(quantities[l.source_line_id] || 0);
        if (!Number.isFinite(qty) || qty <= 0 || qty > Number(l.remaining_quantity)) return [];
        return [{
          sourceLineId: l.source_line_id,
          sourceDocumentId: l.source_document_id || selectedIds[0] || "",
          quantity: qty,
        }];
      });
    if (lines.length === 0) return null;
    return {
      sourceType: "SALES_ORDER",
      documentId: prepared.source_document_id || selectedIds[0] || "",
      documentIds: selectedIds,
      documentNumber: prepared.source_document_number || `${selectedIds.length} Orders`,
      lines,
      prepared,
      commitEnabled,
    };
  };

  const handleDirectCommit = async () => {
    const selection = buildSelection();
    if (!selection || !prepared) {
      setError("Select at least one eligible line with positive conversion quantity.");
      return;
    }
    setCommitting(true);
    setError(null);
    try {
      const consolidated = selectedIds.length > 1;
      const body = {
        source_type: "SALES_ORDER",
        ...(consolidated ? { source_document_ids: selectedIds } : { source_document_id: selectedIds[0] }),
        apply_advance_deposit: true,
        lines: selection.lines.map((l) => ({
          ...(consolidated ? { source_document_id: l.sourceDocumentId } : {}),
          source_line_id: l.sourceLineId,
          quantity: l.quantity,
          ...(allowRateEdit ? { unit_price: Number(rateOverrides[l.sourceLineId] || 0) } : {}),
        })),
        invoice: {
          customer_id: prepared.customer_id,
          customer_name: prepared.customer_name,
          po_reference: prepared.po_reference || undefined,
          dispatch_from_location_id: dispatchWarehouseId || undefined,
          warehouse_id: dispatchWarehouseId || undefined,
          payment_mode: settlementMode,
          paid_amount: settlementMode === "CASH" ? summary.netPayable.toFixed(2) : "0.00",
          status: "Submitted",
        },
      };
      const res = await apiFetchV1<{ invoice_no: string; advance_adjusted_total?: number | string }>(
        "/billing/sources/commit",
        {
          method: "POST",
          headers: { "Idempotency-Key": `conv-${Date.now()}-${Math.random().toString(36).slice(2, 8)}` },
          body: JSON.stringify(body),
        },
      );
      onNotification?.(
        "Sales Order Converted",
        `Generated Invoice ${res.invoice_no}${Number(res.advance_adjusted_total || 0) > 0 ? ` (Advance Adjusted: ${formatCurrency(Number(res.advance_adjusted_total))})` : ""}.`,
        "success",
      );
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Conversion failed.");
    } finally {
      setCommitting(false);
    }
  };

  return (
    <div className="space-y-3">
      {error && (
        <div className="flex items-center gap-2 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
        {/* Left: Eligible Orders */}
        <div className="lg:col-span-5 rounded-lg border border-slate-200 bg-white overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-3 py-2.5">
            <span className="text-xs font-bold text-slate-800">1. Select Pending Orders (Same Customer)</span>
            <span className="rounded bg-blue-50 border border-blue-200 px-2 py-0.5 text-[10px] font-bold text-blue-700">
              {selectedIds.length} Selected
            </span>
          </div>
          <div className="max-h-[520px] overflow-y-auto">
            {eligibleOrders.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                No Confirmed / Partially Billed orders have pending quantities to convert.
              </div>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-[10px] uppercase text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="px-2.5 py-2 w-8">Sel</th>
                    <th className="px-2.5 py-2">Order #</th>
                    <th className="px-2.5 py-2">Customer</th>
                    <th className="px-2.5 py-2 text-right">Pend Qty</th>
                    <th className="px-2.5 py-2 text-right">Adv Held</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {eligibleOrders.map((o) => {
                    const checked = selectedIds.includes(o.id);
                    return (
                      <tr
                        key={o.id}
                        onClick={() => toggleOrder(o)}
                        className={`cursor-pointer ${checked ? "bg-blue-50/70" : "hover:bg-slate-50"}`}
                      >
                        <td className="px-2.5 py-2">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => {}}
                            aria-label={`Select order ${o.order_no}`}
                          />
                        </td>
                        <td className="px-2.5 py-2 font-mono font-semibold text-blue-700">{o.order_no}</td>
                        <td className="px-2.5 py-2">
                          <div className="font-medium text-slate-900">{o.customer_name}</div>
                          <div className="text-[10px] text-slate-500">{o.customer_gstin || "B2C"}</div>
                        </td>
                        <td className="px-2.5 py-2 text-right font-mono font-semibold">{Number(o.pending_qty || 0)}</td>
                        <td className="px-2.5 py-2 text-right font-mono text-emerald-700">
                          {formatCurrency(Number(o.advance_available_total || 0))}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>

        {/* Right: Prepared Lines & Advance Adjustment */}
        <div className="lg:col-span-7 rounded-lg border border-slate-200 bg-white flex flex-col overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-3 py-2.5">
            <div className="flex items-center gap-2">
              <Layers className="h-4 w-4 text-slate-600" />
              <span className="text-xs font-bold text-slate-800">2. Conversion Quantities &amp; Advance Adjustment</span>
            </div>
            <div className="flex items-center gap-2">
              <span className={`rounded border px-2 py-0.5 text-[10px] font-bold uppercase ${commitEnabled ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-amber-200 bg-amber-50 text-amber-700"}`}>
                {commitEnabled ? "Source Commit Enabled" : "Commit Disabled (Env)"}
              </span>
              {allowRateEdit && (
                <span className="rounded border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[10px] font-bold uppercase text-indigo-700">
                  Rate Edit Allowed
                </span>
              )}
            </div>
          </div>

          <div className="flex-1 overflow-x-auto min-h-[260px]">
            {loadingPrepare ? (
              <div className="flex items-center justify-center gap-2 py-16 text-xs text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin" />
                Preparing order lines &amp; checking live stock...
              </div>
            ) : !prepared ? (
              <div className="py-16 text-center text-xs text-slate-500">
                Select one or more pending Sales Orders on the left to review conversion quantities.
              </div>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-[10px] uppercase text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="px-2.5 py-2">Source SO</th>
                    <th className="px-2.5 py-2">SKU / Item</th>
                    <th className="px-2.5 py-2 text-right">On Hand</th>
                    <th className="px-2.5 py-2 text-right">Remaining</th>
                    <th className="px-2.5 py-2 text-right">Bill Now</th>
                    <th className="px-2.5 py-2 text-right">Rate (₹)</th>
                    <th className="px-2.5 py-2 text-right">Line Net</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {(prepared.lines || []).map((line) => {
                    const rem = Number(line.remaining_quantity || 0);
                    const qty = Number(quantities[line.source_line_id] || 0);
                    const rate = allowRateEdit ? Number(rateOverrides[line.source_line_id] || line.unit_price || 0) : Number(line.unit_price || 0);
                    const lineNet = qty * rate * (1 - Number(line.discount_percent || 0) / 100) * (1 + Number(line.gst_rate || 0) / 100);
                    return (
                      <tr key={line.source_line_id} className={!line.eligible ? "bg-slate-50 opacity-60" : "hover:bg-slate-50"}>
                        <td className="px-2.5 py-2 font-mono text-[11px]">{line.source_document_number || prepared.source_document_number}</td>
                        <td className="px-2.5 py-2">
                          <div className="font-mono font-semibold text-slate-900">{line.code}</div>
                          <div className="text-[11px] text-slate-500">{line.name}{line.size ? ` · Sz ${line.size}` : ""}</div>
                          {!line.eligible && line.reason && <div className="text-[10px] text-rose-600">{line.reason}</div>}
                        </td>
                        <td className="px-2.5 py-2 text-right font-mono">{line.stock_on_hand ?? "—"}</td>
                        <td className="px-2.5 py-2 text-right font-mono">{rem}</td>
                        <td className="px-2.5 py-2 text-right">
                          <input
                            type="number"
                            min="0"
                            max={rem}
                            step="1"
                            disabled={!line.eligible}
                            value={quantities[line.source_line_id] ?? "0"}
                            onChange={(e) => setQuantities((prev) => ({ ...prev, [line.source_line_id]: e.target.value }))}
                            className="w-16 h-7 rounded border border-slate-300 px-1.5 text-right font-mono text-xs"
                          />
                        </td>
                        <td className="px-2.5 py-2 text-right">
                          <input
                            type="number"
                            step="0.01"
                            readOnly={!allowRateEdit}
                            value={rateOverrides[line.source_line_id] ?? String(Number(line.unit_price || 0).toFixed(2))}
                            onChange={(e) => setRateOverrides((prev) => ({ ...prev, [line.source_line_id]: e.target.value }))}
                            className={`w-20 h-7 rounded border border-slate-300 px-1.5 text-right font-mono text-xs ${!allowRateEdit ? "bg-slate-100 text-slate-600" : "bg-white"}`}
                          />
                        </td>
                        <td className="px-2.5 py-2 text-right font-mono font-semibold">{formatCurrency(lineNet)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>

          <div className="border-t border-slate-200 bg-slate-50 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-slate-600 space-y-0.5">
              <div>Selected Lines: <strong>{summary.selectedLines}</strong> · Qty: <strong className="font-mono">{summary.totalQty}</strong></div>
              <div className="text-[11px] text-emerald-700 flex items-center gap-1">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Active reservations &amp; advance deposits adjust atomically on commit
              </div>
            </div>
            <div className="flex items-center gap-4">
              <div className="text-right text-xs">
                <div className="text-slate-500">Gross: <span className="font-mono font-semibold text-slate-900">{formatCurrency(summary.gross)}</span></div>
                <div className="text-emerald-700">Less Advance: <span className="font-mono font-semibold">-{formatCurrency(summary.advApplied)}</span></div>
                <div className="text-sm font-bold text-blue-700">Net Balance: <span className="font-mono">{formatCurrency(summary.netPayable)}</span></div>
              </div>
              <div className="flex items-center gap-2">
                <select
                  aria-label="Conversion Balance Tender"
                  value={settlementMode}
                  onChange={(e) => setSettlementMode(e.target.value as "CASH" | "CREDIT")}
                  className="h-9 rounded-md border border-slate-300 bg-white px-2 text-xs font-semibold text-slate-800"
                >
                  <option value="CASH">Balance: Cash</option>
                  <option value="CREDIT">Balance: Credit</option>
                </select>
                {onPushToBilling && (
                  <button
                    type="button"
                    disabled={!prepared || summary.selectedLines === 0}
                    onClick={() => {
                      const sel = buildSelection();
                      if (sel) onPushToBilling(sel);
                    }}
                    className="inline-flex items-center gap-1.5 h-9 rounded-md border border-blue-600 bg-white px-3 text-xs font-semibold text-blue-700 hover:bg-blue-50 disabled:opacity-40"
                  >
                    Open in POS Counter
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  disabled={!prepared || summary.selectedLines === 0 || !commitEnabled || committing}
                  onClick={() => void handleDirectCommit()}
                  className="inline-flex items-center gap-1.5 h-9 rounded-md bg-emerald-700 px-3.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-40"
                >
                  {committing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Commit Invoice
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
