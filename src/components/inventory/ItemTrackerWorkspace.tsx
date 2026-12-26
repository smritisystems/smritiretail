/**
 * Project      : SMRITI Retail OS
 * Module       : Item Tracker (Single Barcode / SKU Full Lifecycle Audit Timeline)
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

import React, { useState } from "react";
import { Loader2, Search } from "lucide-react";
import { apiFetchV1 } from "../../lib/apiFetchV1.ts";
import { formatCurrency } from "../../utils/formatters.ts";

interface TrackerPayload {
  product: {
    id: string;
    code: string;
    barcode?: string | null;
    name: string;
    brand?: string | null;
    category?: string | null;
    style_code?: string | null;
    color?: string | null;
    size?: string | null;
    hsn_code?: string | null;
    mrp: number;
    price: number;
    stock: number;
    gst_percentage: number;
  };
  warehouse_stock: Array<{
    warehouse_id: string;
    warehouse_code: string;
    warehouse_name: string;
    quantity: number;
    reserved_quantity: number;
    damaged_quantity: number;
  }>;
  movements: Array<{
    id: string;
    date?: string | null;
    movement_type: string;
    quantity: number;
    reference_doc_type?: string | null;
    reference_doc_id?: string | null;
    warehouse?: string | null;
  }>;
  purchase_orders: Array<{ id: string; order_no: string; status: string; date?: string | null; quantity: number }>;
  sales_orders: Array<{ id: string; order_no: string; customer_name: string; status: string; date?: string | null; quantity: number; billed_quantity: number }>;
  sales_invoices: Array<{ id: string; invoice_no: string; customer_name: string; status: string; date?: string | null; quantity: number }>;
}

interface Props {
  onNotification?: (title: string, msg: string, type?: "success" | "error" | "info") => void;
}

export const ItemTrackerWorkspace: React.FC<Props> = ({ onNotification }) => {
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<TrackerPayload | null>(null);

  const handleTrack = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    setLoading(true);
    try {
      const res = await apiFetchV1<TrackerPayload>(`/retail-floor/item-tracker?q=${encodeURIComponent(query.trim())}`);
      setData(res);
    } catch (err) {
      setData(null);
      onNotification?.("Item Not Found", err instanceof Error ? err.message : "No matching SKU or barcode found.", "error");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-slate-100">
      <header className="flex h-[50px] shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-white px-4">
        <div className="flex items-center gap-2.5">
          <span className="rounded border border-indigo-200 bg-indigo-50 px-2 py-0.5 font-mono text-[11px] font-bold text-indigo-700">
            #INV-TRK-001
          </span>
          <h1 className="text-[15px] font-bold text-slate-900">Item Tracker (360° Barcode &amp; Stock Audit Trail)</h1>
        </div>
      </header>

      <div className="flex-1 space-y-3 overflow-y-auto p-3">
        <form onSubmit={(e) => void handleTrack(e)} className="flex gap-2 rounded-md border border-slate-200 bg-white p-3">
          <div className="relative flex-1 max-w-lg">
            <Search className="pointer-events-none absolute top-2.5 left-2.5 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Scan Barcode, SKU, or Product Name..."
              className="h-8 w-full rounded border border-slate-300 pr-2 pl-8 font-mono text-xs focus:border-indigo-500 focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="inline-flex h-8 items-center gap-1.5 rounded bg-indigo-600 px-4 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            Track Lifecycle
          </button>
        </form>

        {data && (
          <>
            <div className="grid grid-cols-2 gap-3 rounded-md border border-slate-200 bg-white p-3 text-xs md:grid-cols-6">
              <div className="col-span-2">
                <div className="font-mono text-xs font-bold text-indigo-700">{data.product.code}</div>
                <div className="text-sm font-bold text-slate-900">{data.product.name}</div>
                <div className="text-[11px] text-slate-500">
                  Barcode: {data.product.barcode || "—"} · Brand: {data.product.brand || "—"}
                </div>
              </div>
              <div>
                <div className="text-[10px] font-bold uppercase text-slate-500">Style / Color / Size</div>
                <div className="mt-1 font-mono font-semibold text-slate-800">
                  {data.product.style_code || "—"} · {data.product.color || "—"} · {data.product.size || "—"}
                </div>
              </div>
              <div>
                <div className="text-[10px] font-bold uppercase text-slate-500">MRP / Selling</div>
                <div className="mt-1 font-mono font-bold text-slate-900">
                  {formatCurrency(data.product.mrp)} / {formatCurrency(data.product.price)}
                </div>
              </div>
              <div>
                <div className="text-[10px] font-bold uppercase text-slate-500">Tax / HSN</div>
                <div className="mt-1 font-mono text-slate-800">
                  {data.product.gst_percentage}% · {data.product.hsn_code || "—"}
                </div>
              </div>
              <div>
                <div className="text-[10px] font-bold uppercase text-slate-500">Total On-Hand</div>
                <div className="mt-1 font-mono text-lg font-extrabold text-emerald-700">{data.product.stock}</div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              <div className="rounded-md border border-slate-200 bg-white p-3">
                <h3 className="mb-2 text-xs font-bold uppercase text-slate-700">Warehouse Balances</h3>
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-[10px] font-bold uppercase text-slate-500">
                    <tr>
                      <th className="px-2 py-1.5">Warehouse</th>
                      <th className="px-2 py-1.5 text-right">Physical</th>
                      <th className="px-2 py-1.5 text-right">Reserved</th>
                      <th className="px-2 py-1.5 text-right">Damaged</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {data.warehouse_stock.map((w) => (
                      <tr key={w.warehouse_id}>
                        <td className="px-2 py-1.5 font-semibold">{w.warehouse_name} ({w.warehouse_code})</td>
                        <td className="px-2 py-1.5 text-right font-mono font-bold">{w.quantity}</td>
                        <td className="px-2 py-1.5 text-right font-mono text-amber-700">{w.reserved_quantity}</td>
                        <td className="px-2 py-1.5 text-right font-mono text-rose-700">{w.damaged_quantity}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="rounded-md border border-slate-200 bg-white p-3">
                <h3 className="mb-2 text-xs font-bold uppercase text-slate-700">Linked PO / Sales Orders / Bills</h3>
                <div className="space-y-1.5 text-xs">
                  {data.purchase_orders.map((p) => (
                    <div key={p.id} className="flex justify-between rounded bg-slate-50 px-2 py-1">
                      <span className="font-mono font-bold text-indigo-700">PO {p.order_no}</span>
                      <span>{p.status} · Qty {p.quantity}</span>
                    </div>
                  ))}
                  {data.sales_orders.map((s) => (
                    <div key={s.id} className="flex justify-between rounded bg-blue-50/50 px-2 py-1">
                      <span className="font-mono font-bold text-blue-700">SO {s.order_no}</span>
                      <span>{s.customer_name} · Qty {s.quantity}</span>
                    </div>
                  ))}
                  {data.sales_invoices.map((i) => (
                    <div key={i.id} className="flex justify-between rounded bg-emerald-50/50 px-2 py-1">
                      <span className="font-mono font-bold text-emerald-700">INV {i.invoice_no}</span>
                      <span>{i.customer_name} · Qty {i.quantity}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="rounded-md border border-slate-200 bg-white p-3">
              <h3 className="mb-2 text-xs font-bold uppercase text-slate-700">Stock Movement Ledger ({data.movements.length})</h3>
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-[10px] font-bold uppercase text-slate-500">
                  <tr>
                    <th className="px-2 py-1.5">Timestamp</th>
                    <th className="px-2 py-1.5">Movement Type</th>
                    <th className="px-2 py-1.5">Reference</th>
                    <th className="px-2 py-1.5 text-right">Qty</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {data.movements.map((m) => (
                    <tr key={m.id}>
                      <td className="px-2 py-1.5 font-mono text-slate-600">{m.date ? m.date.slice(0, 19).replace("T", " ") : "—"}</td>
                      <td className="px-2 py-1.5 font-semibold">{m.movement_type}</td>
                      <td className="px-2 py-1.5 font-mono text-slate-600">{m.reference_doc_type || "—"} {m.reference_doc_id || ""}</td>
                      <td className="px-2 py-1.5 text-right font-mono font-bold">{m.quantity}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
