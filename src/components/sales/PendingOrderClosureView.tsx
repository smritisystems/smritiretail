/**
 * Project      : SMRITI Retail OS
 * Module       : Pending Order & Line Short-Closure Workbench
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

import React, { useMemo, useState } from "react";
import { AlertCircle, CheckCircle2, Loader2, X, Ban } from "lucide-react";
import { apiFetchV1 } from "../../lib/apiFetchV1.ts";
import { formatCurrency } from "../../utils/formatters.ts";
import type { SalesOrderItemRecord, SalesOrderRecord } from "./SalesOrderSuiteTypes.ts";

interface Props {
  orders: SalesOrderRecord[];
  onRefresh: () => Promise<void> | void;
  onNotification?: (title: string, msg: string, type?: "success" | "error" | "info") => void;
}

export const PendingOrderClosureView: React.FC<Props> = ({ orders, onRefresh, onNotification }) => {
  const [minAgeDays, setMinAgeDays] = useState(0);
  const [search, setSearch] = useState("");
  const [target, setTarget] = useState<{ order: SalesOrderRecord; line: SalesOrderItemRecord } | null>(null);
  const [action, setAction] = useState<"close" | "cancel">("close");
  const [reason, setReason] = useState("Customer Requested Short-Closure");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pendingRows = useMemo(() => {
    const todayMs = Date.now();
    const q = search.trim().toLowerCase();
    const rows: Array<{ order: SalesOrderRecord; line: SalesOrderItemRecord; ageDays: number; pendingQty: number; pendingValue: number }> = [];
    for (const order of orders) {
      const ordStatus = String(order.status || "").toUpperCase();
      if (["CANCELLED", "CLOSED"].includes(ordStatus)) continue;
      const ordDateMs = new Date(order.date).getTime();
      const ageDays = Number.isFinite(ordDateMs) ? Math.max(0, Math.floor((todayMs - ordDateMs) / 86400000)) : 0;
      if (ageDays < minAgeDays) continue;

      for (const line of order.items || []) {
        const lineSt = String(line.line_status || "OPEN").toUpperCase();
        const pend = Number(line.pending_quantity ?? (Number(line.quantity || 0) - Number(line.billed_quantity || 0)));
        if (pend <= 0 || ["BILLED", "CLOSED", "CANCELLED"].includes(lineSt)) continue;
        if (q) {
          const hay = `${order.order_no} ${order.customer_name} ${line.code} ${line.name}`.toLowerCase();
          if (!hay.includes(q)) continue;
        }
        rows.push({
          order,
          line,
          ageDays,
          pendingQty: pend,
          pendingValue: pend * Number(line.price || 0),
        });
      }
    }
    return rows;
  }, [orders, minAgeDays, search]);

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!target) return;
    if (reason.trim().length < 3) {
      setError("Enter a closure reason of at least 3 characters.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await apiFetchV1(
        `/sales/orders/${encodeURIComponent(target.order.id)}/lines/${encodeURIComponent(String(target.line.id))}/${action}`,
        {
          method: "POST",
          body: JSON.stringify({ reason: reason.trim() }),
        },
      );
      onNotification?.(
        "Order Line Updated",
        `${target.line.code} on ${target.order.order_no} marked ${action === "cancel" ? "CANCELLED" : "CLOSED"} and active reservation released.`,
        "success",
      );
      setTarget(null);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not close the selected line.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-3 py-2.5">
          <div className="flex items-center gap-1.5">
            {[
              { label: "All Pending", days: 0 },
              { label: "Aging > 7d", days: 7 },
              { label: "Aging > 15d", days: 15 },
              { label: "Aging > 30d", days: 30 },
            ].map((pill) => (
              <button
                key={pill.days}
                type="button"
                onClick={() => setMinAgeDays(pill.days)}
                className={`rounded px-2.5 py-1 text-xs font-semibold border ${
                  minAgeDays === pill.days
                    ? "border-slate-300 bg-white text-slate-900 shadow-2xs"
                    : "border-transparent text-slate-600 hover:bg-slate-200/70"
                }`}
              >
                {pill.label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter Order #, Customer, SKU..."
              className="h-8 w-64 rounded border border-slate-300 bg-white px-2.5 text-xs text-slate-900"
            />
            <span className="text-xs font-semibold text-slate-500">{pendingRows.length} Open Lines</span>
          </div>
        </div>

        <div className="overflow-x-auto">
          {pendingRows.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-500 flex flex-col items-center gap-2">
              <CheckCircle2 className="h-6 w-6 text-emerald-600" />
              <span>No pending Sales Order lines match the active filter.</span>
            </div>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-[10px] uppercase text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="px-3 py-2">Order #</th>
                  <th className="px-3 py-2">Age</th>
                  <th className="px-3 py-2">Customer</th>
                  <th className="px-3 py-2">SKU / Description</th>
                  <th className="px-3 py-2 text-right">Ordered</th>
                  <th className="px-3 py-2 text-right">Billed</th>
                  <th className="px-3 py-2 text-right">Pending</th>
                  <th className="px-3 py-2 text-right">Pending Val</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {pendingRows.map(({ order, line, ageDays, pendingQty, pendingValue }) => (
                  <tr key={`${order.id}-${line.id}`} className="hover:bg-slate-50">
                    <td className="px-3 py-2 font-mono font-semibold text-blue-700">{order.order_no}</td>
                    <td className="px-3 py-2 font-mono">{ageDays}d</td>
                    <td className="px-3 py-2 font-medium text-slate-900">{order.customer_name}</td>
                    <td className="px-3 py-2">
                      <div className="font-mono font-semibold text-slate-800">{line.code}</div>
                      <div className="text-[11px] text-slate-500">{line.name}{line.size ? ` · Sz ${line.size}` : ""}</div>
                    </td>
                    <td className="px-3 py-2 text-right font-mono">{Number(line.quantity || 0)}</td>
                    <td className="px-3 py-2 text-right font-mono">{Number(line.billed_quantity || 0)}</td>
                    <td className="px-3 py-2 text-right font-mono font-bold text-slate-900">{pendingQty}</td>
                    <td className="px-3 py-2 text-right font-mono">{formatCurrency(pendingValue)}</td>
                    <td className="px-3 py-2">
                      <span className="inline-flex rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold uppercase text-amber-800">
                        {line.line_status || "OPEN"}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-right">
                      <button
                        type="button"
                        onClick={() => {
                          setTarget({ order, line });
                          setAction("close");
                          setError(null);
                        }}
                        className="inline-flex items-center gap-1 rounded border border-rose-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50"
                      >
                        <Ban className="h-3 w-3" />
                        Short-Close
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {target && (
        <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-slate-950/50 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-md rounded-lg border border-slate-200 bg-white shadow-xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-3">
              <div>
                <h2 className="text-sm font-bold text-slate-900">Short-Close / Cancel Pending Line</h2>
                <p className="text-xs text-slate-500">
                  {target.order.order_no} · {target.line.code}
                </p>
              </div>
              <button type="button" onClick={() => setTarget(null)} className="rounded p-1 text-slate-500 hover:bg-slate-200" aria-label="Close dialog">
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleConfirm} className="p-4 space-y-3">
              {error && (
                <div className="flex items-center gap-2 rounded border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}
              <div>
                <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1" htmlFor="cls-act">Action</label>
                <select
                  id="cls-act"
                  value={action}
                  onChange={(e) => setAction(e.target.value as "close" | "cancel")}
                  className="w-full h-8 rounded border border-slate-300 bg-white px-2 text-xs"
                >
                  <option value="close">Short-Close Remaining Qty (Keep Billed Portion)</option>
                  <option value="cancel">Cancel Line Permanently</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1" htmlFor="cls-reason">Reason</label>
                <input
                  id="cls-reason"
                  type="text"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  className="w-full h-8 rounded border border-slate-300 bg-white px-2 text-xs"
                  required
                />
              </div>
              <div className="rounded border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800">
                Any active barcode stock reservation linked to this line will be released immediately.
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <button type="button" onClick={() => setTarget(null)} className="h-8 rounded border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700">
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center gap-1.5 h-8 rounded bg-rose-700 px-3 text-xs font-semibold text-white hover:bg-rose-800 disabled:opacity-50"
                >
                  {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Confirm Line Closure
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
