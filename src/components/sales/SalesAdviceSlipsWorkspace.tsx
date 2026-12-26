/**
 * Project      : SMRITI Retail OS
 * Module       : Sales Advice Slips Workspace (Floor Token -> Cashier POS)
 * Author       : Jawahar Ramkripal Mallah <AITDL-Architect>
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 1.0.0
 * Created      : 2026-12-27
 * Modified     : 2026-12-27
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Internal
 */

import React, { useCallback, useEffect, useState } from "react";
import { FileText, Plus, Printer, RefreshCw, Search, Trash2, CheckCircle2, X } from "lucide-react";
import { apiFetchV1 } from "../../lib/apiFetchV1.ts";
import { formatCurrency } from "../../utils/formatters.ts";

interface AdviceItemDraft {
  product_id: string;
  sku_code: string;
  barcode: string;
  item_name: string;
  size_label: string;
  color_label: string;
  quantity: number;
  unit_price: number;
  gst_rate: number;
}

interface AdviceSlipRecord {
  id: string;
  advice_no: string;
  advice_date: string;
  salesperson_name?: string | null;
  customer_name?: string | null;
  customer_phone?: string | null;
  status: string;
  total_qty: number;
  net_amount: number;
  notes?: string | null;
  items: Array<AdviceItemDraft & { id: string; line_total: number }>;
}

interface Props {
  onNotification?: (title: string, msg: string, type?: "success" | "error" | "info") => void;
  onPushSlipToBilling?: (slip: AdviceSlipRecord) => void;
}

export const SalesAdviceSlipsWorkspace: React.FC<Props> = ({ onNotification, onPushSlipToBilling }) => {
  const [slips, setSlips] = useState<AdviceSlipRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<"ALL" | "OPEN" | "BILLED" | "CANCELLED">("OPEN");
  const [searchTerm, setSearchTerm] = useState("");
  const [scanInput, setScanInput] = useState("");
  const [draftItems, setDraftItems] = useState<AdviceItemDraft[]>([]);
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [selectedSlip, setSelectedSlip] = useState<AdviceSlipRecord | null>(null);

  const loadSlips = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (statusFilter !== "ALL") qs.set("status", statusFilter);
      if (searchTerm.trim()) qs.set("q", searchTerm.trim());
      const rows = await apiFetchV1<AdviceSlipRecord[]>(`/retail-floor/advice-slips?${qs.toString()}`);
      setSlips(Array.isArray(rows) ? rows : []);
    } catch (err) {
      onNotification?.("Load Failed", err instanceof Error ? err.message : "Could not load Sales Advice Slips.", "error");
    } finally {
      setLoading(false);
    }
  }, [statusFilter, searchTerm, onNotification]);

  useEffect(() => {
    void loadSlips();
  }, [loadSlips]);

  const handleScanAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const term = scanInput.trim();
    if (!term) return;
    try {
      const res = await apiFetchV1<any>(`/inventory/?search=${encodeURIComponent(term)}&page=1&page_size=5`);
      const list = Array.isArray(res) ? res : res?.items || [];
      const match = list[0];
      if (!match) {
        onNotification?.("Not Found", `No catalog item matched "${term}".`, "error");
        return;
      }
      setDraftItems((prev) => {
        const idx = prev.findIndex((it) => it.product_id === match.id);
        if (idx >= 0) {
          const copy = [...prev];
          copy[idx] = { ...copy[idx], quantity: copy[idx].quantity + 1 };
          return copy;
        }
        return [
          ...prev,
          {
            product_id: String(match.id),
            sku_code: String(match.code || ""),
            barcode: String(match.barcode || match.code || ""),
            item_name: String(match.name || ""),
            size_label: String(match.size || ""),
            color_label: String(match.color || ""),
            quantity: 1,
            unit_price: Number(match.mrp || match.price || 0),
            gst_rate: Number(match.gst_percentage ?? 18),
          },
        ];
      });
      setScanInput("");
    } catch (err) {
      onNotification?.("Lookup Failed", err instanceof Error ? err.message : "Item lookup failed.", "error");
    }
  };

  const handleCreateSlip = async () => {
    if (draftItems.length === 0) {
      onNotification?.("Validation", "Scan or add at least one item before generating an Advice Slip.", "error");
      return;
    }
    setSaving(true);
    try {
      const created = await apiFetchV1<AdviceSlipRecord>("/retail-floor/advice-slips", {
        method: "POST",
        body: JSON.stringify({
          customer_name: customerName.trim() || null,
          customer_phone: customerPhone.trim() || null,
          notes: notes.trim() || null,
          items: draftItems,
        }),
      });
      onNotification?.("Advice Slip Generated", `Slip ${created.advice_no} ready for cashier scan.`, "success");
      setDraftItems([]);
      setCustomerName("");
      setCustomerPhone("");
      setNotes("");
      setSelectedSlip(created);
      await loadSlips();
    } catch (err) {
      onNotification?.("Save Failed", err instanceof Error ? err.message : "Could not save Advice Slip.", "error");
    } finally {
      setSaving(false);
    }
  };

  const handleCancelSlip = async (slipId: string) => {
    try {
      await apiFetchV1(`/retail-floor/advice-slips/${encodeURIComponent(slipId)}/cancel`, { method: "POST" });
      onNotification?.("Slip Cancelled", "Sales Advice Slip cancelled.", "info");
      await loadSlips();
    } catch (err) {
      onNotification?.("Cancel Failed", err instanceof Error ? err.message : "Could not cancel slip.", "error");
    }
  };

  const draftTotal = draftItems.reduce((sum, it) => sum + it.quantity * it.unit_price, 0);

  return (
    <div className="flex h-full min-h-0 flex-col bg-slate-100">
      <header className="flex h-[50px] shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-white px-4">
        <div className="flex items-center gap-2.5">
          <span className="rounded border border-indigo-200 bg-indigo-50 px-2 py-0.5 font-mono text-[11px] font-bold text-indigo-700">
            #SL-ADV-001
          </span>
          <h1 className="text-[15px] font-bold text-slate-900">Sales Advice Slips (Floor Token Queue)</h1>
        </div>
        <button
          type="button"
          onClick={() => void loadSlips()}
          className="inline-flex h-8 items-center gap-1.5 rounded border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </header>

      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-y-auto p-3 xl:grid-cols-12">
        {/* Left: Create Counter Slip */}
        <section className="flex flex-col rounded-md border border-slate-200 bg-white p-3 xl:col-span-5">
          <h2 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-700">New Floor Advice Slip</h2>
          <form onSubmit={(e) => void handleScanAdd(e)} className="mb-2.5 flex gap-1.5">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute top-2 left-2.5 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={scanInput}
                onChange={(e) => setScanInput(e.target.value)}
                placeholder="Scan barcode or search SKU / style..."
                className="h-8 w-full rounded border border-slate-300 bg-white pr-2 pl-8 font-mono text-xs focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              className="inline-flex h-8 items-center gap-1 rounded bg-indigo-600 px-3 text-xs font-bold text-white hover:bg-indigo-700"
            >
              <Plus className="h-3.5 w-3.5" />
              Add
            </button>
          </form>

          <div className="mb-2.5 grid grid-cols-2 gap-2">
            <input
              type="text"
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder="Customer name (optional)"
              className="h-8 rounded border border-slate-300 px-2 text-xs"
            />
            <input
              type="text"
              value={customerPhone}
              onChange={(e) => setCustomerPhone(e.target.value)}
              placeholder="Mobile number (optional)"
              className="h-8 rounded border border-slate-300 px-2 text-xs"
            />
          </div>

          <div className="min-h-[180px] flex-1 overflow-auto rounded border border-slate-200">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[10px] font-bold uppercase text-slate-500">
                <tr>
                  <th className="px-2 py-1.5">SKU / Item</th>
                  <th className="px-2 py-1.5">Size</th>
                  <th className="px-2 py-1.5 text-right">Qty</th>
                  <th className="px-2 py-1.5 text-right">MRP</th>
                  <th className="px-2 py-1.5 text-center">×</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {draftItems.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-3 py-8 text-center text-xs text-slate-400">
                      Scan items above to build a floor Advice Slip.
                    </td>
                  </tr>
                ) : (
                  draftItems.map((it, idx) => (
                    <tr key={it.product_id}>
                      <td className="px-2 py-1.5">
                        <div className="font-mono font-bold text-slate-900">{it.sku_code}</div>
                        <div className="truncate max-w-[160px] text-[11px] text-slate-500">{it.item_name}</div>
                      </td>
                      <td className="px-2 py-1.5 font-mono text-indigo-700">{it.size_label || "—"}</td>
                      <td className="px-2 py-1.5 text-right">
                        <input
                          type="number"
                          min="1"
                          value={it.quantity}
                          onChange={(e) => {
                            const qty = Math.max(1, Number(e.target.value || 1));
                            setDraftItems((prev) => prev.map((r, i) => (i === idx ? { ...r, quantity: qty } : r)));
                          }}
                          className="h-6 w-14 rounded border border-slate-300 px-1 text-right font-mono text-xs"
                        />
                      </td>
                      <td className="px-2 py-1.5 text-right font-mono">{formatCurrency(it.unit_price * it.quantity)}</td>
                      <td className="px-2 py-1.5 text-center">
                        <button
                          type="button"
                          onClick={() => setDraftItems((prev) => prev.filter((_, i) => i !== idx))}
                          className="text-slate-400 hover:text-rose-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Counter note (e.g., pack gift box / hold at desk 2)..."
            className="mt-2 h-8 rounded border border-slate-300 px-2 text-xs"
          />

          <div className="mt-2.5 flex items-center justify-between border-t border-slate-200 pt-2">
            <span className="text-xs font-bold text-slate-900">Slip Value: {formatCurrency(draftTotal)}</span>
            <button
              type="button"
              disabled={saving || draftItems.length === 0}
              onClick={() => void handleCreateSlip()}
              className="inline-flex h-8 items-center gap-1.5 rounded bg-emerald-600 px-3 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              <FileText className="h-3.5 w-3.5" />
              {saving ? "Generating..." : "Generate Advice Slip"}
            </button>
          </div>
        </section>

        {/* Right: Active Queue */}
        <section className="flex flex-col rounded-md border border-slate-200 bg-white p-3 xl:col-span-7">
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1">
              {(["OPEN", "BILLED", "CANCELLED", "ALL"] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`rounded px-2.5 py-1 text-xs font-semibold ${
                    statusFilter === st ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search slip no / phone / customer..."
              className="h-8 w-56 rounded border border-slate-300 px-2.5 text-xs"
            />
          </div>

          <div className="min-h-[260px] flex-1 overflow-auto rounded border border-slate-200">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[10px] font-bold uppercase text-slate-500">
                <tr>
                  <th className="px-2.5 py-2">Slip No</th>
                  <th className="px-2.5 py-2">Customer / Staff</th>
                  <th className="px-2.5 py-2 text-right">Qty</th>
                  <th className="px-2.5 py-2 text-right">Value</th>
                  <th className="px-2.5 py-2">Status</th>
                  <th className="px-2.5 py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {slips.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-3 py-10 text-center text-xs text-slate-400">
                      No Sales Advice Slips in {statusFilter} queue.
                    </td>
                  </tr>
                ) : (
                  slips.map((s) => (
                    <tr key={s.id} className="hover:bg-slate-50">
                      <td className="px-2.5 py-2 font-mono font-bold text-indigo-700">{s.advice_no}</td>
                      <td className="px-2.5 py-2">
                        <div className="font-semibold text-slate-900">{s.customer_name || "Walk-in Customer"}</div>
                        <div className="text-[11px] text-slate-500">By: {s.salesperson_name || "Floor Staff"}</div>
                      </td>
                      <td className="px-2.5 py-2 text-right font-mono">{s.total_qty}</td>
                      <td className="px-2.5 py-2 text-right font-mono font-bold">{formatCurrency(s.net_amount)}</td>
                      <td className="px-2.5 py-2">
                        <span className={`rounded px-2 py-0.5 text-[10px] font-bold ${
                          s.status === "OPEN"
                            ? "bg-amber-50 text-amber-700 border border-amber-200"
                            : s.status === "BILLED"
                              ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                              : "bg-slate-100 text-slate-600 border border-slate-200"
                        }`}>
                          {s.status}
                        </span>
                      </td>
                      <td className="px-2.5 py-2 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setSelectedSlip(s)}
                            className="rounded border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                            title="View / Print Token"
                          >
                            <Printer className="h-3 w-3" />
                          </button>
                          {s.status === "OPEN" && onPushSlipToBilling && (
                            <button
                              type="button"
                              onClick={() => onPushSlipToBilling(s)}
                              className="rounded bg-indigo-600 px-2 py-1 text-[11px] font-bold text-white hover:bg-indigo-700"
                            >
                              Bill Now
                            </button>
                          )}
                          {s.status === "OPEN" && (
                            <button
                              type="button"
                              onClick={() => void handleCancelSlip(s.id)}
                              className="rounded border border-rose-200 px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50"
                            >
                              Cancel
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {selectedSlip && (
            <div className="mt-3 rounded border border-indigo-200 bg-indigo-50/40 p-3 text-xs">
              <div className="mb-1.5 flex items-center justify-between">
                <span className="font-mono font-bold text-indigo-900">
                  <CheckCircle2 className="mr-1 inline h-3.5 w-3.5 text-emerald-600" />
                  Token Slip: {selectedSlip.advice_no} ({selectedSlip.items.length} items)
                </span>
                <button type="button" onClick={() => setSelectedSlip(null)} className="text-slate-500 hover:text-slate-800">
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="flex flex-wrap gap-2 text-[11px] text-slate-700">
                {selectedSlip.items.map((it) => (
                  <span key={it.id} className="rounded border border-slate-200 bg-white px-2 py-0.5 font-mono">
                    {it.sku_code} {it.size_label ? `(${it.size_label})` : ""} × {it.quantity}
                  </span>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
