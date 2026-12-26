/**
 * Project      : SMRITI Retail OS
 * Module       : Live Catalog Size-Run Matrix Drawer for Sales Orders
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
import { Grid, Search, Plus, Loader2, X } from "lucide-react";
import { apiFetchV1 } from "../../lib/apiFetchV1.ts";
import { calculateLineTotal } from "../../services/sales/transactionCalculator.ts";
import type { SalesOrderItem } from "./salesOrderTypesAndHelpers.ts";

interface CatalogProduct {
  id: string;
  item_id?: string;
  item_variant_id?: string;
  code: string;
  barcode?: string;
  name: string;
  article?: string;
  style?: string;
  color?: string;
  size?: string;
  selling_price?: number | string;
  mrp?: number | string;
  gst_percentage?: number | string;
  hsn_code?: string;
  stock?: number | string;
}

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onAddItems: (items: SalesOrderItem[]) => void;
}

export const SalesOrderMatrixDrawer: React.FC<Props> = ({ isOpen, onClose, onAddItems }) => {
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [catalog, setCatalog] = useState<CatalogProduct[]>([]);
  const [qtyByProductId, setQtyByProductId] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const runSearch = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const q = query.trim();
      const path = q ? `/products?search=${encodeURIComponent(q)}&limit=120` : `/products?limit=120`;
      const res = await apiFetchV1<CatalogProduct[] | { items?: CatalogProduct[] }>(path);
      const list = Array.isArray(res) ? res : res?.items || [];
      setCatalog(list);
      if (list.length === 0) {
        setError("No catalog items matched that search.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not search Item Master catalog.");
    } finally {
      setLoading(false);
    }
  };

  // Group live products by article/base name across detected sizes
  const { groupedStyles, detectedSizes } = useMemo(() => {
    const sizeSet = new Set<string>();
    const styleMap = new Map<string, { styleName: string; color: string; bySize: Record<string, CatalogProduct> }>();
    for (const p of catalog) {
      const sz = String(p.size || "STD").trim() || "STD";
      sizeSet.add(sz);
      const styleKey = `${p.article || p.style || p.name}__${p.color || ""}`;
      if (!styleMap.has(styleKey)) {
        styleMap.set(styleKey, {
          styleName: p.article || p.style || p.name,
          color: p.color || "Standard",
          bySize: {},
        });
      }
      styleMap.get(styleKey)!.bySize[sz] = p;
    }
    const sortedSizes = [...sizeSet].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    return { groupedStyles: [...styleMap.values()], detectedSizes: sortedSizes };
  }, [catalog]);

  const handleInject = () => {
    const newItems: SalesOrderItem[] = [];
    for (const p of catalog) {
      const qty = Number(qtyByProductId[p.id] || 0);
      if (!Number.isFinite(qty) || qty <= 0) continue;
      const rate = Number(p.selling_price ?? p.mrp ?? 0);
      const gst = Number(p.gst_percentage ?? 18);
      const calc = calculateLineTotal({
        id: `mtx-${Date.now()}-${p.id}`,
        productId: p.id,
        stockNo: p.code,
        barcode: p.barcode || p.code,
        itemDescription: p.name,
        qty,
        rate,
        value: qty * rate,
        discPercent: 0,
        discAmt: 0,
        taxPercent: gst,
        taxAmount: 0,
        total: 0,
      });
      newItems.push({
        id: `item-${Date.now()}-${p.id}`,
        productId: p.id,
        itemId: p.item_id || p.id,
        variantId: p.item_variant_id || undefined,
        stockNo: p.code,
        barcode: p.barcode || p.code,
        description: p.name,
        hsn: p.hsn_code,
        rate,
        quantity: qty,
        value: calc.value,
        discPercent: 0,
        discAmount: calc.discAmt,
        taxPercent: gst,
        taxAmount: calc.taxAmount,
        total: calc.total,
        gstRate: gst,
        availableStock: Number(p.stock ?? 0),
      });
    }
    if (newItems.length === 0) {
      setError("Enter a positive quantity in at least one size cell before adding.");
      return;
    }
    onAddItems(newItems);
    setQtyByProductId({});
    onClose();
  };

  return (
    <div className="mx-3 my-2 rounded-md border border-indigo-200 bg-indigo-50/40 p-3 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Grid className="h-4 w-4 text-indigo-700" />
          <span className="text-xs font-bold text-indigo-950">Live Catalog Size-Run Matrix Entry</span>
          <span className="text-[11px] text-slate-600">Search Item Master styles and batch-enter size quantities</span>
        </div>
        <button type="button" onClick={onClose} className="rounded p-1 text-slate-500 hover:bg-slate-200" aria-label="Close matrix drawer">
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <form onSubmit={(e) => void runSearch(e)} className="flex items-center gap-2">
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search style, article, SKU, or leave blank for top catalog items..."
          className="flex-1 h-8 rounded border border-slate-300 bg-white px-2.5 text-xs"
        />
        <button
          type="submit"
          disabled={loading}
          className="inline-flex items-center gap-1 h-8 rounded border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-100"
        >
          {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />}
          Load Matrix
        </button>
        <button
          type="button"
          disabled={catalog.length === 0}
          onClick={handleInject}
          className="inline-flex items-center gap-1 h-8 rounded bg-indigo-700 px-3 text-xs font-semibold text-white hover:bg-indigo-800 disabled:opacity-40"
        >
          <Plus className="h-3.5 w-3.5" />
          Add Selected Sizes
        </button>
      </form>

      {error && <div className="text-xs font-medium text-rose-700">{error}</div>}

      {groupedStyles.length > 0 && (
        <div className="max-h-56 overflow-auto rounded border border-slate-200 bg-white">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="bg-slate-50 text-[10px] uppercase text-slate-500 border-b border-slate-200">
              <tr>
                <th className="px-2.5 py-1.5">Style / Article</th>
                <th className="px-2.5 py-1.5">Color</th>
                {detectedSizes.map((sz) => (
                  <th key={sz} className="px-1.5 py-1.5 text-center font-mono text-indigo-800">{sz}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {groupedStyles.map((group) => (
                <tr key={`${group.styleName}-${group.color}`} className="hover:bg-slate-50">
                  <td className="px-2.5 py-1.5 font-semibold text-slate-800">{group.styleName}</td>
                  <td className="px-2.5 py-1.5 text-slate-600">{group.color}</td>
                  {detectedSizes.map((sz) => {
                    const prod = group.bySize[sz];
                    if (!prod) {
                      return <td key={sz} className="px-1.5 py-1.5 text-center text-slate-300">—</td>;
                    }
                    return (
                      <td key={sz} className="px-1 py-1 text-center">
                        <input
                          type="number"
                          min="0"
                          aria-label={`${group.styleName} size ${sz} quantity`}
                          title={`${prod.code} · ₹${Number(prod.selling_price ?? prod.mrp ?? 0)} (Stk: ${Number(prod.stock ?? 0)})`}
                          value={qtyByProductId[prod.id] || ""}
                          onChange={(e) => setQtyByProductId((prev) => ({ ...prev, [prod.id]: e.target.value }))}
                          placeholder="0"
                          className="w-12 h-6 rounded border border-slate-300 text-center font-mono text-xs focus:border-indigo-600 focus:outline-none"
                        />
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
