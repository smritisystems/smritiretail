/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 7.4.0
 * Created      : 2026-12-24
 * Modified     : 2026-12-24
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Catalogue — Indian GST Compliance, HSN/SAC & Cess Tax Mapping Studio
 * Capability    : @SmritiCapability("CATALOGUE", "GST_TAX_MAPPING")
 */

import React, { useMemo, useState, useEffect, useCallback } from "react";
import {
  Percent,
  Search,
  Sparkles,
  Check,
  RefreshCw,
  AlertTriangle,
  ShieldCheck,
  Calculator,
  BookOpen,
} from "lucide-react";
import type { Product } from "../../types.ts";
import { apiFetchV1 } from "../../lib/apiFetchV1.ts";
import { toFriendlyError } from "../../utils/userMessages.ts";

export interface GstTaxMappingStudioProps {
  products?: Product[];
  onRefreshProducts?: () => Promise<void>;
  onNotification?: (title: string, message: string, type?: "success" | "error" | "info" | "warning") => void;
}

interface HsnPreset {
  hsn: string;
  description: string;
  slab: "0" | "5" | "12" | "18" | "28" | "40";
  cess: string;
  mode: "INCLUSIVE" | "EXCLUSIVE";
}

const INDIAN_RETAIL_HSN_PRESETS: HsnPreset[] = [
  { hsn: "64029990", description: "Footwear — Rubber/Plastics Outer Sole (≤ ₹2,500 GST 2.0)", slab: "5", cess: "0", mode: "INCLUSIVE" },
  { hsn: "64039990", description: "Footwear — Leather Upper (> ₹2,500 / Standard)", slab: "18", cess: "0", mode: "INCLUSIVE" },
  { hsn: "64041190", description: "Sports Footwear / Sneakers (Canvas / Textile)", slab: "5", cess: "0", mode: "INCLUSIVE" },
  { hsn: "61091000", description: "Apparel — T-Shirts, Singlets & Knitted Cotton", slab: "5", cess: "0", mode: "INCLUSIVE" },
  { hsn: "62034200", description: "Apparel — Men's Trousers / Denim", slab: "18", cess: "0", mode: "INCLUSIVE" },
  { hsn: "42022210", description: "Handbags, Travel Bags & Leather Goods", slab: "18", cess: "0", mode: "INCLUSIVE" },
  { hsn: "996511", description: "SAC — Road Freight & Store Delivery Charges", slab: "5", cess: "0", mode: "EXCLUSIVE" },
  { hsn: "22021010", description: "Aerated / Luxury Beverage (28% + 12% Cess)", slab: "28", cess: "12", mode: "INCLUSIVE" },
];

const GST_SLABS = ["0", "5", "12", "18", "28", "40"] as const;

function resolveGstRate(p: Product): number {
  const raw =
    (p as any).gst_percentage ??
    p.gstPercentage ??
    p.taxRate ??
    (p.attributes as any)?.gst_percentage ??
    (p.attributes as any)?.gst_rate ??
    0;
  const num = Number(raw);
  return Number.isFinite(num) ? num : 0;
}

function resolveHsnCode(p: Product): string {
  return String(
    p.hsnCode ??
      (p as any).hsn_code ??
      (p.attributes as any)?.hsn_code ??
      (p.attributes as any)?.hsn ??
      "",
  ).trim();
}

function resolveCessRate(p: Product): number {
  const raw = (p as any).cess_rate ?? (p as any).cessPercentage ?? (p.attributes as any)?.cess_rate ?? 0;
  const num = Number(raw);
  return Number.isFinite(num) ? num : 0;
}

function resolveTaxInclusive(p: Product): boolean {
  const raw = (p as any).tax_inclusive ?? (p as any).is_tax_inclusive ?? (p.attributes as any)?.tax_inclusive;
  return raw === undefined || raw === null ? true : Boolean(raw);
}

export const GstTaxMappingStudio: React.FC<GstTaxMappingStudioProps> = ({
  products = [],
  onRefreshProducts,
  onNotification,
}) => {
  const [searchQuery, setSearchQuery] = useState("");
  const [slabFilter, setSlabFilter] = useState<string>("ALL");
  const [categoryFilter, setCategoryFilter] = useState<string>("ALL");
  const [brandFilter, setBrandFilter] = useState<string>("ALL");
  const [hsnFilter, setHsnFilter] = useState<"ALL" | "MISSING" | "MAPPED">("ALL");

  // Live GST + Cess Calculator & Quick-Assign Template
  const [simRate, setSimRate] = useState<string>("1000");
  const [simGst, setSimGst] = useState<string>("5");
  const [simCess, setSimCess] = useState<string>("0");
  const [simInclusive, setSimInclusive] = useState<boolean>(true);
  const [simHsn, setSimHsn] = useState<string>("64029990");

  // Inline row editor state
  const [editingSkuId, setEditingSkuId] = useState<string | null>(null);
  const [editHsn, setEditHsn] = useState<string>("");
  const [editGst, setEditGst] = useState<string>("5");
  const [editCess, setEditCess] = useState<string>("0");
  const [editInclusive, setEditInclusive] = useState<boolean>(true);
  const [isSavingRow, setIsSavingRow] = useState<boolean>(false);
  const [isBulkFixing, setIsBulkFixing] = useState<boolean>(false);

  const categories = useMemo(
    () => Array.from(new Set(products.map((p) => p.category).filter(Boolean))).sort(),
    [products],
  );
  const brands = useMemo(
    () => Array.from(new Set(products.map((p) => p.brand).filter(Boolean) as string[])).sort(),
    [products],
  );

  const stats = useMemo(() => {
    const counts: Record<string, number> = { "0": 0, "5": 0, "12": 0, "18": 0, "28": 0, "40": 0, missingHsn: 0, inclusive: 0 };
    for (const p of products) {
      const gst = String(Math.round(resolveGstRate(p)));
      counts[gst] = (counts[gst] || 0) + 1;
      if (!resolveHsnCode(p)) counts.missingHsn += 1;
      if (resolveTaxInclusive(p)) counts.inclusive += 1;
    }
    return counts;
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return products.filter((p) => {
      const gst = resolveGstRate(p);
      const hsn = resolveHsnCode(p);
      if (slabFilter !== "ALL" && String(Math.round(gst)) !== slabFilter) return false;
      if (categoryFilter !== "ALL" && (p.category || "") !== categoryFilter) return false;
      if (brandFilter !== "ALL" && (p.brand || "") !== brandFilter) return false;
      if (hsnFilter === "MISSING" && hsn !== "") return false;
      if (hsnFilter === "MAPPED" && hsn === "") return false;
      if (q) {
        const hay = `${p.code || ""} ${p.sku || ""} ${p.name || ""} ${p.brand || ""} ${p.category || ""} ${hsn}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [products, slabFilter, categoryFilter, brandFilter, hsnFilter, searchQuery]);

  // Tax Calculator Preview
  const taxCalc = useMemo(() => {
    const amount = Number(simRate) || 0;
    const gstPct = Number(simGst) || 0;
    const cessPct = Number(simCess) || 0;
    const totalPct = gstPct + cessPct;

    if (simInclusive) {
      const taxable = totalPct > 0 ? amount / (1 + totalPct / 100) : amount;
      const gstAmt = taxable * (gstPct / 100);
      const cessAmt = taxable * (cessPct / 100);
      return {
        taxable,
        cgst: gstAmt / 2,
        sgst: gstAmt / 2,
        igst: gstAmt,
        cess: cessAmt,
        grandTotal: amount,
      };
    }

    const gstAmt = amount * (gstPct / 100);
    const cessAmt = amount * (cessPct / 100);
    return {
      taxable: amount,
      cgst: gstAmt / 2,
      sgst: gstAmt / 2,
      igst: gstAmt,
      cess: cessAmt,
      grandTotal: amount + gstAmt + cessAmt,
    };
  }, [simRate, simGst, simCess, simInclusive]);

  const startEditRow = useCallback((p: Product) => {
    setEditingSkuId(p.id || p.code);
    setEditHsn(resolveHsnCode(p) || simHsn);
    setEditGst(String(Math.round(resolveGstRate(p) || Number(simGst) || 5)));
    setEditCess(String(resolveCessRate(p)));
    setEditInclusive(resolveTaxInclusive(p));
  }, [simHsn, simGst]);

  const saveRowTax = useCallback(async () => {
    if (!editingSkuId) return;
    setIsSavingRow(true);
    try {
      const gstNum = Number(editGst) || 0;
      const cessNum = Number(editCess) || 0;
      await apiFetchV1(`/products/${encodeURIComponent(editingSkuId)}`, {
        method: "PUT",
        body: JSON.stringify({
          hsn_code: editHsn.trim() || null,
          gst_percentage: gstNum,
          tax_rate: gstNum,
          cess_rate: cessNum,
          tax_inclusive: editInclusive,
        }),
      });
      await onRefreshProducts?.();
      onNotification?.("GST Mapping Saved", `Updated HSN ${editHsn || "—"} at ${gstNum}% GST${cessNum > 0 ? ` + ${cessNum}% Cess` : ""}.`, "success");
      setEditingSkuId(null);
    } catch (err: any) {
      onNotification?.("Update Failed", toFriendlyError(err, "We couldn't update the GST settings for this item. Please try again."), "error");
    } finally {
      setIsSavingRow(false);
    }
  }, [editingSkuId, editHsn, editGst, editCess, editInclusive, onRefreshProducts, onNotification]);

  // F10 saves active inline tax edit
  useEffect(() => {
    if (!editingSkuId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "F10") {
        e.preventDefault();
        void saveRowTax();
      } else if (e.key === "Escape") {
        setEditingSkuId(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [editingSkuId, saveRowTax]);

  const handleBulkAutoRemediate = async () => {
    setIsBulkFixing(true);
    try {
      const res: any = await apiFetchV1("/item-domain/bulk-update-gst", {
        method: "POST",
        body: JSON.stringify({
          mode: "AUTO_FIX_MISSING_ZERO",
          use_price_slab: true,
          include_retired_12: false,
        }),
      });
      await onRefreshProducts?.();
      onNotification?.(
        "GST Auto-Remediated",
        `Updated ${res?.products_updated ?? 0} SKU(s) to statutory GST slabs (5% ≤ ₹2,500 / 18% > ₹2,500).`,
        "success",
      );
    } catch (err: any) {
      onNotification?.("Update Failed", toFriendlyError(err, "We couldn't update GST rates right now. Please try again."), "error");
    } finally {
      setIsBulkFixing(false);
    }
  };

  return (
    <div className="h-full w-full flex flex-col bg-[#F5F7FA] dark:bg-[#191c1e] text-[#0f172a] dark:text-slate-100 overflow-hidden font-sans">
      {/* Top Navy Header */}
      <header className="bg-[#0B2D6B] text-white px-5 py-3 flex flex-wrap items-center justify-between gap-3 shrink-0 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-white/10 border border-white/15 flex items-center justify-center">
            <Percent size={18} className="text-amber-300" />
          </div>
          <div>
            <h1 className="text-sm font-bold tracking-tight flex items-center gap-2">
              <span>GST, HSN/SAC &amp; Cess Statutory Tax Mapping</span>
              <span className="px-2 py-0.5 rounded bg-white/15 text-[10px] font-mono uppercase">Indian Retail GST</span>
            </h1>
            <p className="text-[11px] text-blue-100">
              Manage HSN/SAC codes, GST slabs (0%, 5%, 12%, 18%, 28%, 40%), Cess %, and Tax-Inclusive vs Exclusive pricing rules.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void onRefreshProducts?.()}
            className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer"
          >
            <RefreshCw size={13} />
            <span>Sync Catalog</span>
          </button>
          <button
            type="button"
            disabled={isBulkFixing}
            onClick={() => void handleBulkAutoRemediate()}
            className="px-3.5 py-1.5 rounded-lg bg-[#F16906] hover:bg-[#d95b00] disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 shadow-xs transition cursor-pointer"
          >
            <Sparkles size={13} />
            <span>{isBulkFixing ? "Remediating..." : "Auto-Fix Blank / 0% GST"}</span>
          </button>
        </div>
      </header>

      {/* Main Content */}
      <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 space-y-4">
        {/* Statutory Slab Summary Strip (Balanced 2x5 Symmetrical Grid) */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
          {GST_SLABS.map((slab) => (
            <button
              key={slab}
              type="button"
              onClick={() => setSlabFilter(slabFilter === slab ? "ALL" : slab)}
              className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                slabFilter === slab
                  ? "bg-[#0B2D6B] text-white border-[#0B2D6B] shadow-sm"
                  : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-[#0B2D6B]/40"
              }`}
            >
              <div className={`text-[10px] font-bold uppercase ${slabFilter === slab ? "text-blue-200" : "text-slate-400"}`}>
                {slab === "12" ? "GST 12% (Legacy)" : `GST ${slab}%`}
              </div>
              <div className="text-lg font-bold font-mono mt-0.5">{stats[slab] || 0} SKUs</div>
            </button>
          ))}

          <button
            type="button"
            onClick={() => setHsnFilter(hsnFilter === "MISSING" ? "ALL" : "MISSING")}
            className={`p-3 rounded-xl border text-left transition cursor-pointer ${
              hsnFilter === "MISSING"
                ? "bg-amber-600 text-white border-amber-600"
                : "bg-white dark:bg-slate-900 border-amber-200 dark:border-amber-900/60"
            }`}
          >
            <div className={`text-[10px] font-bold uppercase flex items-center gap-1 ${hsnFilter === "MISSING" ? "text-amber-100" : "text-amber-600"}`}>
              <AlertTriangle size={11} />
              <span>Missing HSN</span>
            </div>
            <div className="text-lg font-bold font-mono mt-0.5">{stats.missingHsn} SKUs</div>
          </button>

          <div className="p-3 rounded-xl border bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800">
            <div className="text-[10px] font-bold uppercase text-emerald-600 flex items-center gap-1">
              <ShieldCheck size={11} />
              <span>Tax Inclusive</span>
            </div>
            <div className="text-lg font-bold font-mono mt-0.5">{stats.inclusive} / {products.length}</div>
          </div>
        </div>

        {/* HSN Presets & Interactive Tax Simulator Row */}
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
          {/* HSN/SAC Reference Directory */}
          <div className="xl:col-span-2 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 shadow-2xs">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-xs font-bold uppercase tracking-wider text-[#0B2D6B] dark:text-blue-300 flex items-center gap-2">
                <BookOpen size={14} />
                <span>Indian Retail HSN / SAC Directory (Click Preset to Load Calculator &amp; Quick Template)</span>
              </h2>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {INDIAN_RETAIL_HSN_PRESETS.map((preset) => (
                <button
                  key={preset.hsn}
                  type="button"
                  onClick={() => {
                    setSimHsn(preset.hsn);
                    setSimGst(preset.slab);
                    setSimCess(preset.cess);
                    setSimInclusive(preset.mode === "INCLUSIVE");
                  }}
                  className={`p-2.5 rounded-lg border text-left transition flex items-start justify-between gap-2 cursor-pointer ${
                    simHsn === preset.hsn
                      ? "border-[#F16906] bg-orange-50/60 dark:bg-orange-950/20"
                      : "border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60"
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-xs font-mono font-bold text-[#0B2D6B] dark:text-blue-300">{preset.hsn}</div>
                    <div className="text-[11px] text-slate-600 dark:text-slate-300 truncate">{preset.description}</div>
                  </div>
                  <div className="shrink-0 text-right">
                    <span className="inline-block px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-mono font-bold">
                      {preset.slab}%{Number(preset.cess) > 0 ? `+${preset.cess}%` : ""}
                    </span>
                    <div className="text-[9px] text-slate-400 mt-0.5">{preset.mode}</div>
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* GST + Cess Tax Simulator */}
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 shadow-2xs space-y-3">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[#0B2D6B] dark:text-blue-300 flex items-center gap-2">
              <Calculator size={14} />
              <span>Tax Breakup Simulator (CGST + SGST / IGST)</span>
            </h2>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">Price / MRP (₹)</label>
                <input
                  type="number"
                  value={simRate}
                  onChange={(e) => setSimRate(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-mono"
                />
              </div>
              <div>
                <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">HSN / SAC</label>
                <input
                  type="text"
                  value={simHsn}
                  onChange={(e) => setSimHsn(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-mono"
                />
              </div>
              <div>
                <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">GST Slab %</label>
                <select
                  value={simGst}
                  onChange={(e) => setSimGst(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold"
                >
                  {GST_SLABS.map((s) => (
                    <option key={s} value={s}>{s}% GST</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">Cess %</label>
                <input
                  type="number"
                  min="0"
                  step="0.5"
                  value={simCess}
                  onChange={(e) => setSimCess(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-mono"
                />
              </div>
            </div>

            <div className="flex items-center justify-between pt-1">
              <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={simInclusive}
                  onChange={(e) => setSimInclusive(e.target.checked)}
                  className="rounded accent-[#F16906]"
                />
                <span>{simInclusive ? "Tax-Inclusive MRP Pricing" : "Tax-Exclusive Base Rate"}</span>
              </label>
            </div>

            <div className="rounded-lg bg-[#F5F7FA] dark:bg-slate-800/70 p-2.5 text-xs space-y-1 font-mono border border-slate-200 dark:border-slate-700">
              <div className="flex justify-between"><span className="text-slate-500">Taxable Value:</span><span>₹{taxCalc.taxable.toFixed(2)}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">CGST + SGST:</span><span>₹{taxCalc.cgst.toFixed(2)} + ₹{taxCalc.sgst.toFixed(2)}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">IGST (Interstate):</span><span>₹{taxCalc.igst.toFixed(2)}</span></div>
              {taxCalc.cess > 0 && <div className="flex justify-between"><span className="text-slate-500">Compensation Cess:</span><span>₹{taxCalc.cess.toFixed(2)}</span></div>}
              <div className="flex justify-between font-bold border-t border-slate-300 dark:border-slate-600 pt-1 text-[#0B2D6B] dark:text-blue-300">
                <span>Invoice Total:</span><span>₹{taxCalc.grandTotal.toFixed(2)}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Full-Width SKU Tax Table & Inline Editor */}
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-2xs overflow-hidden">
          <div className="p-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[220px]">
              <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search SKU, product name, brand, HSN code..."
                className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs outline-none focus:ring-2 focus:ring-[#0B2D6B]/30"
              />
            </div>

            <select
              aria-label="Filter by GST Slab"
              value={slabFilter}
              onChange={(e) => setSlabFilter(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold"
            >
              <option value="ALL">GST %: All</option>
              {GST_SLABS.map((s) => (
                <option key={s} value={s}>{s}% GST</option>
              ))}
            </select>

            <select
              aria-label="Filter by Category"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold"
            >
              <option value="ALL">Category: All</option>
              {categories.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>

            <select
              aria-label="Filter by Brand"
              value={brandFilter}
              onChange={(e) => setBrandFilter(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold"
            >
              <option value="ALL">Brand: All</option>
              {brands.map((b) => <option key={b} value={b}>{b}</option>)}
            </select>

            <span className="text-[11px] font-mono text-slate-500 ml-auto">
              Showing {Math.min(filteredProducts.length, 100)} of {filteredProducts.length} SKUs
            </span>
          </div>

          <div className="overflow-x-auto max-h-[420px]">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="sticky top-0 bg-[#F5F7FA] dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 text-[10px] uppercase tracking-wider text-slate-500 font-bold">
                <tr>
                  <th className="px-3 py-2.5">SKU / Code</th>
                  <th className="px-3 py-2.5">Product Name</th>
                  <th className="px-3 py-2.5">Brand / Category</th>
                  <th className="px-3 py-2.5 text-right">MRP (₹)</th>
                  <th className="px-3 py-2.5">HSN / SAC</th>
                  <th className="px-3 py-2.5 text-center">GST %</th>
                  <th className="px-3 py-2.5 text-center">Cess %</th>
                  <th className="px-3 py-2.5 text-center">Pricing Mode</th>
                  <th className="px-3 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredProducts.slice(0, 100).map((p) => {
                  const id = p.id || p.code;
                  const isEditing = editingSkuId === id;
                  const gst = resolveGstRate(p);
                  const hsn = resolveHsnCode(p);
                  const cess = resolveCessRate(p);
                  const inclusive = resolveTaxInclusive(p);

                  return (
                    <tr key={id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                      <td className="px-3 py-2 font-mono font-semibold text-[#0B2D6B] dark:text-blue-300">{p.sku || p.code}</td>
                      <td className="px-3 py-2 font-medium max-w-[240px] truncate">{p.name}</td>
                      <td className="px-3 py-2 text-slate-500">{p.brand || "—"} • {p.category || "—"}</td>
                      <td className="px-3 py-2 text-right font-mono">₹{Number(p.mrp ?? p.price ?? 0).toFixed(2)}</td>
                      <td className="px-3 py-2 font-mono">
                        {isEditing ? (
                          <input
                            type="text"
                            value={editHsn}
                            onChange={(e) => setEditHsn(e.target.value)}
                            className="w-24 px-2 py-1 rounded border border-[#0B2D6B] bg-white dark:bg-slate-800 text-xs font-mono"
                          />
                        ) : (
                          hsn || <span className="text-amber-600 font-semibold">Missing</span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-center">
                        {isEditing ? (
                          <select
                            value={editGst}
                            onChange={(e) => setEditGst(e.target.value)}
                            className="px-2 py-1 rounded border border-[#0B2D6B] bg-white dark:bg-slate-800 text-xs font-bold"
                          >
                            {GST_SLABS.map((s) => <option key={s} value={s}>{s}%</option>)}
                          </select>
                        ) : (
                          <span className={`px-2 py-0.5 rounded-full text-[11px] font-mono font-bold ${
                            gst === 0 ? "bg-amber-100 text-amber-800" : gst === 12 ? "bg-rose-100 text-rose-700" : "bg-emerald-100 text-emerald-800"
                          }`}>
                            {gst}%
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-center font-mono">
                        {isEditing ? (
                          <input
                            type="number"
                            min="0"
                            step="0.5"
                            value={editCess}
                            onChange={(e) => setEditCess(e.target.value)}
                            className="w-16 px-2 py-1 rounded border border-[#0B2D6B] bg-white dark:bg-slate-800 text-xs text-center font-mono"
                          />
                        ) : (
                          `${cess}%`
                        )}
                      </td>
                      <td className="px-3 py-2 text-center">
                        {isEditing ? (
                          <label className="inline-flex items-center gap-1 cursor-pointer text-[11px]">
                            <input
                              type="checkbox"
                              checked={editInclusive}
                              onChange={(e) => setEditInclusive(e.target.checked)}
                            />
                            <span>{editInclusive ? "Incl." : "Excl."}</span>
                          </label>
                        ) : (
                          <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                            {inclusive ? "Tax Inclusive" : "Tax Exclusive"}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right">
                        {isEditing ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              disabled={isSavingRow}
                              onClick={() => void saveRowTax()}
                              className="px-2.5 py-1 rounded bg-[#F16906] hover:bg-[#d95b00] text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Check size={12} />
                              <span>Save (F10)</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingSkuId(null)}
                              className="px-2 py-1 rounded border border-slate-300 text-[11px] cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => startEditRow(p)}
                            className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 hover:border-[#0B2D6B] text-[11px] font-semibold cursor-pointer"
                          >
                            Edit GST
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {filteredProducts.length === 0 && (
                  <tr>
                    <td colSpan={9} className="px-4 py-10 text-center text-slate-400">
                      No SKUs matched the selected GST/HSN filters.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};

export default GstTaxMappingStudio;
