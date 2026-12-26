/**
 * Project      : SMRITI Retail OS
 * Module       : Remote Branch & Warehouse Stock Search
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
import { Building2, RefreshCw, Search } from "lucide-react";
import { apiFetchV1 } from "../../lib/apiFetchV1.ts";
import { formatCurrency } from "../../utils/formatters.ts";

interface ChainStockRow {
  product_id: string;
  sku: string;
  barcode?: string | null;
  name: string;
  brand: string;
  style_code?: string | null;
  color?: string | null;
  size?: string | null;
  mrp: number;
  selling_price: number;
  total_chain_qty: number;
  warehouses: Array<{ code: string; name: string; qty: number }>;
  partner_stores: Array<{ code: string; name: string; qty: number }>;
}

interface ChainStockResponse {
  summary: { skus_shown: number; total_chain_qty: number; locations_visible: number };
  rows: ChainStockRow[];
}

interface Props {
  onNotification?: (title: string, msg: string, type?: "success" | "error" | "info") => void;
}

export const RemoteItemSearchWorkspace: React.FC<Props> = ({ onNotification }) => {
  const [query, setQuery] = useState("");
  const [inStockOnly, setInStockOnly] = useState(true);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<ChainStockResponse | null>(null);

  const runSearch = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (query.trim()) qs.set("q", query.trim());
      qs.set("in_stock_only", String(inStockOnly));
      qs.set("limit", "150");
      const res = await apiFetchV1<ChainStockResponse>(`/chain-stores/stock-across-chain?${qs.toString()}`);
      setResult(res);
    } catch (err) {
      onNotification?.("Remote Search Failed", err instanceof Error ? err.message : "Could not check cross-branch stock.", "error");
    } finally {
      setLoading(false);
    }
  }, [query, inStockOnly, onNotification]);

  useEffect(() => {
    void runSearch();
  }, []);

  return (
    <div className="flex h-full min-h-0 flex-col bg-slate-100">
      <header className="flex h-[50px] shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-white px-4">
        <div className="flex items-center gap-2.5">
          <span className="rounded border border-indigo-200 bg-indigo-50 px-2 py-0.5 font-mono text-[11px] font-bold text-indigo-700">
            #INV-REM-001
          </span>
          <h1 className="flex items-center gap-1.5 text-[15px] font-bold text-slate-900">
            <Building2 className="h-4 w-4 text-indigo-600" />
            Remote Branch &amp; Godown Stock Search
          </h1>
        </div>
        <div className="text-xs font-mono text-slate-600">
          {result ? `${result.summary.locations_visible} locations · ${result.summary.total_chain_qty} units` : ""}
        </div>
      </header>

      <div className="flex-1 space-y-3 overflow-y-auto p-3">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void runSearch();
          }}
          className="flex flex-wrap items-center gap-2 rounded-md border border-slate-200 bg-white p-3"
        >
          <div className="relative min-w-[240px] flex-1 max-w-lg">
            <Search className="pointer-events-none absolute top-2.5 left-2.5 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search SKU, barcode, style, size across sister stores..."
              className="h-8 w-full rounded border border-slate-300 pr-2 pl-8 font-mono text-xs focus:border-indigo-500 focus:outline-none"
            />
          </div>
          <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
            <input
              type="checkbox"
              checked={inStockOnly}
              onChange={(e) => setInStockOnly(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300"
            />
            In Stock Only
          </label>
          <button
            type="submit"
            disabled={loading}
            className="inline-flex h-8 items-center gap-1.5 rounded bg-indigo-600 px-3 text-xs font-bold text-white hover:bg-indigo-700"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Check Chain Stock
          </button>
        </form>

        <div className="overflow-auto rounded-md border border-slate-200 bg-white">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[10px] font-bold uppercase text-slate-500">
              <tr>
                <th className="px-3 py-2">SKU / Barcode</th>
                <th className="px-3 py-2">Article / Color / Size</th>
                <th className="px-3 py-2 text-right">MRP</th>
                <th className="px-3 py-2 text-right">Chain Total</th>
                <th className="px-3 py-2">Branch &amp; Warehouse Availability</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {(result?.rows || []).map((row) => (
                <tr key={row.product_id} className="hover:bg-slate-50">
                  <td className="px-3 py-2">
                    <div className="font-mono font-bold text-indigo-700">{row.sku}</div>
                    <div className="font-mono text-[11px] text-slate-500">{row.barcode || "—"}</div>
                  </td>
                  <td className="px-3 py-2">
                    <div className="font-semibold text-slate-900">{row.name}</div>
                    <div className="text-[11px] text-slate-500">
                      {row.style_code || "—"} · {row.color || "—"} · Size {row.size || "—"}
                    </div>
                  </td>
                  <td className="px-3 py-2 text-right font-mono">{formatCurrency(row.mrp)}</td>
                  <td className="px-3 py-2 text-right font-mono font-extrabold text-emerald-700">{row.total_chain_qty}</td>
                  <td className="px-3 py-2">
                    <div className="flex flex-wrap gap-1.5">
                      {row.warehouses.map((w) => (
                        <span key={w.code} className="rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-emerald-800">
                          {w.name} ({w.code}): {w.qty}
                        </span>
                      ))}
                      {row.partner_stores.map((p) => (
                        <span key={p.code} className="rounded border border-blue-200 bg-blue-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-blue-800">
                          {p.name}: {p.qty}
                        </span>
                      ))}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
