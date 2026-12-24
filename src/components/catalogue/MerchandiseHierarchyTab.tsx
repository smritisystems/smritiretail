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
 * Classification: Catalogue — 5-Tier Merchandise Hierarchy Studio (Dept -> Category -> Sub-Category -> Brand -> Season)
 * Capability    : @SmritiCapability("CATALOGUE", "MERCHANDISE_HIERARCHY")
 */

import React, { useEffect, useMemo, useState, useCallback } from "react";
import {
  Layers,
  Plus,
  Search,
  Check,
  RefreshCw,
  ArrowRight,
  Sliders,
} from "lucide-react";
import type { Product } from "../../types.ts";
import { apiFetchV1 } from "../../lib/apiFetchV1.ts";

export interface MerchandiseHierarchyTabProps {
  products?: Product[];
  onRefreshProducts?: () => Promise<void>;
  onNotification?: (title: string, message: string, type?: "success" | "error" | "info" | "warning") => void;
  onNavigateModule?: (moduleId: string) => void;
}

interface HierarchyLevelDef {
  key: "department" | "category" | "sub_category" | "brand" | "season";
  lookupType: string;
  label: string;
  subtitle: string;
}

const HIERARCHY_LEVELS: HierarchyLevelDef[] = [
  { key: "department", lookupType: "department", label: "1. Department", subtitle: "Men / Women / Kids / Sports" },
  { key: "category", lookupType: "category", label: "2. Category", subtitle: "Footwear / Apparel / Accessories" },
  { key: "sub_category", lookupType: "subcategory", label: "3. Sub-Category", subtitle: "Sneakers / Sandals / Formal" },
  { key: "brand", lookupType: "brand", label: "4. Brand", subtitle: "Campus / Woodland / Puma" },
  { key: "season", lookupType: "collection_type", label: "5. Season / Collection", subtitle: "SS26 / AW26 / Core All-Season" },
];

function extractHierarchyValue(p: Product, key: HierarchyLevelDef["key"]): string {
  const attrs = (p.attributes as any) || {};
  if (key === "department") return String(p.department ?? attrs.department ?? attrs.dept ?? "").trim();
  if (key === "category") return String(p.category ?? attrs.category ?? "").trim();
  if (key === "sub_category") return String((p as any).sub_category ?? (p as any).subcategory ?? attrs.sub_category ?? attrs.subCategory ?? "").trim();
  if (key === "brand") return String(p.brand ?? attrs.brand ?? "").trim();
  return String((p as any).season ?? (p as any).collection ?? (p as any).collection_type ?? attrs.season ?? attrs.collection ?? attrs.collection_type ?? "").trim();
}

export const MerchandiseHierarchyTab: React.FC<MerchandiseHierarchyTabProps> = ({
  products = [],
  onNotification,
  onNavigateModule,
}) => {
  const [masterValues, setMasterValues] = useState<Record<string, { code: string; name: string }[]>>({});
  const [selected, setSelected] = useState<Partial<Record<HierarchyLevelDef["key"], string>>>({});
  const [searchTerm, setSearchTerm] = useState("");
  const [isLoading, setIsLoading] = useState(false);

  // Quick-add form (keyboard-first + F10 save)
  const [addLevel, setAddLevel] = useState<HierarchyLevelDef["key"]>("department");
  const [addCode, setAddCode] = useState("");
  const [addName, setAddName] = useState("");
  const [isSaving, setIsSaving] = useState(false);

  const loadMasterValues = useCallback(async () => {
    setIsLoading(true);
    try {
      const entries = await Promise.all(
        HIERARCHY_LEVELS.map(async (lvl) => {
          try {
            const rows = await apiFetchV1(`/masters/lookup/${lvl.lookupType}/values?activeOnly=true`);
            return [
              lvl.key,
              Array.isArray(rows)
                ? rows.map((r: any) => ({ code: String(r.code || r.name), name: String(r.name || r.code) }))
                : [],
            ] as const;
          } catch {
            return [lvl.key, []] as const;
          }
        }),
      );
      setMasterValues(Object.fromEntries(entries));
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadMasterValues();
  }, [loadMasterValues]);

  // Progressive drill-down: filtering by upstream selected nodes
  const scopedProducts = useMemo(() => {
    return products.filter((p) => {
      for (const lvl of HIERARCHY_LEVELS) {
        const val = selected[lvl.key];
        if (val && extractHierarchyValue(p, lvl.key).toLowerCase() !== val.toLowerCase()) {
          return false;
        }
      }
      return true;
    });
  }, [products, selected]);

  // Build unified node counts per hierarchy tier
  const nodesByTier = useMemo(() => {
    const out: Record<HierarchyLevelDef["key"], { name: string; count: number; fromMaster: boolean }[]> = {
      department: [],
      category: [],
      sub_category: [],
      brand: [],
      season: [],
    };
    const q = searchTerm.trim().toLowerCase();

    for (const lvl of HIERARCHY_LEVELS) {
      const map = new Map<string, { name: string; count: number; fromMaster: boolean }>();

      for (const mv of masterValues[lvl.key] || []) {
        const label = mv.name.trim();
        if (label) map.set(label.toLowerCase(), { name: label, count: 0, fromMaster: true });
      }

      // Count from upstream-filtered products (ignoring self filter so user can switch siblings)
      const upstreamFiltered = products.filter((p) => {
        for (const other of HIERARCHY_LEVELS) {
          if (other.key === lvl.key) break;
          const sel = selected[other.key];
          if (sel && extractHierarchyValue(p, other.key).toLowerCase() !== sel.toLowerCase()) {
            return false;
          }
        }
        return true;
      });

      for (const p of upstreamFiltered) {
        const val = extractHierarchyValue(p, lvl.key);
        if (!val) continue;
        const existing = map.get(val.toLowerCase());
        if (existing) {
          existing.count += 1;
        } else {
          map.set(val.toLowerCase(), { name: val, count: 1, fromMaster: false });
        }
      }

      let list = Array.from(map.values()).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
      if (q) {
        list = list.filter((n) => n.name.toLowerCase().includes(q));
      }
      out[lvl.key] = list;
    }

    return out;
  }, [products, masterValues, selected, searchTerm]);

  const handleAddValue = useCallback(async () => {
    const cleanName = addName.trim();
    const cleanCode = (addCode.trim() || cleanName).toUpperCase().replace(/[^A-Z0-9_-]/g, "_").slice(0, 24);
    if (!cleanName) {
      onNotification?.("Name Required", "Enter a name for the merchandise hierarchy node.", "warning");
      return;
    }
    setIsSaving(true);
    try {
      const def = HIERARCHY_LEVELS.find((l) => l.key === addLevel)!;
      await apiFetchV1(`/masters/lookup/${def.lookupType}/values`, {
        method: "POST",
        body: JSON.stringify({
          code: cleanCode,
          name: cleanName,
          active: true,
          data: { description: cleanName },
        }),
      });
      onNotification?.("Hierarchy Updated", `Added "${cleanName}" to ${def.label}.`, "success");
      setAddCode("");
      setAddName("");
      await loadMasterValues();
    } catch (err: any) {
      onNotification?.("Add Failed", err?.message || "Could not create hierarchy value.", "error");
    } finally {
      setIsSaving(false);
    }
  }, [addLevel, addCode, addName, loadMasterValues, onNotification]);

  // F10 save shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "F10" && addName.trim()) {
        e.preventDefault();
        void handleAddValue();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [addName, handleAddValue]);

  const handleQuickAddEnter = (e: React.KeyboardEvent<HTMLElement>) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const form = e.currentTarget.closest("[data-hierarchy-quick-add]");
    if (!form) return;
    const inputs = Array.from(form.querySelectorAll<HTMLElement>("select, input"));
    const idx = inputs.indexOf(e.currentTarget as HTMLElement);
    if (idx >= 0 && idx < inputs.length - 1) {
      inputs[idx + 1].focus();
    } else if (addName.trim()) {
      void handleAddValue();
    }
  };

  return (
    <div className="h-full w-full flex flex-col bg-[#F5F7FA] dark:bg-[#191c1e] text-[#0f172a] dark:text-slate-100 overflow-hidden font-sans">
      {/* Top Navy Header */}
      <header className="bg-[#0B2D6B] text-white px-5 py-3 flex flex-wrap items-center justify-between gap-3 shrink-0 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-white/10 border border-white/15 flex items-center justify-center">
            <Layers size={18} className="text-amber-300" />
          </div>
          <div>
            <h1 className="text-sm font-bold tracking-tight">Merchandise Hierarchy Studio</h1>
            <p className="text-[11px] text-blue-100">
              Department → Category → Sub-Category → Brand → Season / Collection drill-down &amp; master governance
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadMasterValues()}
            className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw size={13} className={isLoading ? "animate-spin" : ""} />
            <span>Refresh Masters</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigateModule?.("masters")}
            className="px-3.5 py-1.5 rounded-lg bg-[#F16906] hover:bg-[#d95b00] text-white text-xs font-bold flex items-center gap-1.5 shadow-xs cursor-pointer"
          >
            <Sliders size={13} />
            <span>Sizes, Colors &amp; Lookups</span>
          </button>
        </div>
      </header>

      <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 space-y-4">
        {/* Search + Quick Add Bar */}
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-3 flex flex-wrap items-center gap-3 shadow-2xs">
          <div className="relative flex-1 min-w-[200px]">
            <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Filter nodes across all 5 hierarchy tiers..."
              className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs outline-none focus:ring-2 focus:ring-[#0B2D6B]/30"
            />
          </div>

          {/* Keyboard-First Quick Add (Enter -> Next, F10 -> Save) */}
          <div data-hierarchy-quick-add className="flex flex-wrap items-center gap-2">
            <select
              value={addLevel}
              onChange={(e) => setAddLevel(e.target.value as HierarchyLevelDef["key"])}
              onKeyDown={handleQuickAddEnter}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold"
            >
              {HIERARCHY_LEVELS.map((l) => (
                <option key={l.key} value={l.key}>{l.label}</option>
              ))}
            </select>
            <input
              type="text"
              value={addCode}
              onChange={(e) => setAddCode(e.target.value)}
              onKeyDown={handleQuickAddEnter}
              placeholder="Code (optional)"
              className="w-28 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-mono"
            />
            <input
              type="text"
              value={addName}
              onChange={(e) => setAddName(e.target.value)}
              onKeyDown={handleQuickAddEnter}
              placeholder="New node name..."
              className="w-44 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
            />
            <button
              type="button"
              disabled={isSaving}
              onClick={() => void handleAddValue()}
              className="px-3 py-1.5 rounded-lg bg-[#F16906] hover:bg-[#d95b00] disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
            >
              <Plus size={13} />
              <span>Add Node (F10)</span>
            </button>
          </div>
        </div>

        {/* Active Breadcrumb Trail */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="font-bold text-[#0B2D6B] dark:text-blue-300">Hierarchy Path:</span>
          {HIERARCHY_LEVELS.map((lvl, i) => (
            <React.Fragment key={lvl.key}>
              {i > 0 && <ArrowRight size={12} className="text-slate-400" />}
              <button
                type="button"
                onClick={() => setSelected((prev) => ({ ...prev, [lvl.key]: undefined }))}
                className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border cursor-pointer ${
                  selected[lvl.key]
                    ? "bg-[#0B2D6B] text-white border-[#0B2D6B]"
                    : "bg-white dark:bg-slate-900 text-slate-500 border-slate-200 dark:border-slate-700"
                }`}
              >
                {selected[lvl.key] || `All ${lvl.label.replace(/^\d+\.\s*/, "")}`}
              </button>
            </React.Fragment>
          ))}
          <span className="ml-auto font-mono text-[11px] text-slate-500">
            Matching SKUs: <strong className="text-[#0B2D6B] dark:text-blue-300">{scopedProducts.length}</strong>
          </span>
        </div>

        {/* 5-Column Merchandise Hierarchy Explorer */}
        <div className="grid grid-cols-1 md:grid-cols-3 xl:grid-cols-5 gap-3">
          {HIERARCHY_LEVELS.map((lvl) => {
            const nodes = nodesByTier[lvl.key];
            const activeVal = selected[lvl.key];

            return (
              <div
                key={lvl.key}
                className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 flex flex-col max-h-[380px] shadow-2xs overflow-hidden"
              >
                <div className="px-3 py-2.5 bg-[#F5F7FA] dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700">
                  <div className="text-xs font-bold text-[#0B2D6B] dark:text-blue-300">{lvl.label}</div>
                  <div className="text-[10px] text-slate-500 truncate">{lvl.subtitle}</div>
                </div>
                <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                  {nodes.map((node) => {
                    const isSelected = activeVal?.toLowerCase() === node.name.toLowerCase();
                    return (
                      <button
                        key={node.name}
                        type="button"
                        onClick={() =>
                          setSelected((prev) => ({
                            ...prev,
                            [lvl.key]: isSelected ? undefined : node.name,
                          }))
                        }
                        className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between gap-2 transition cursor-pointer ${
                          isSelected
                            ? "bg-[#0B2D6B]/10 text-[#0B2D6B] dark:text-blue-300 font-bold"
                            : "hover:bg-slate-50 dark:hover:bg-slate-800/60"
                        }`}
                      >
                        <span className="truncate flex items-center gap-1.5">
                          {isSelected && <Check size={12} className="text-[#F16906] shrink-0" />}
                          <span className="truncate">{node.name}</span>
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-mono text-slate-600 dark:text-slate-300 shrink-0">
                          {node.count}
                        </span>
                      </button>
                    );
                  })}
                  {nodes.length === 0 && (
                    <div className="p-4 text-center text-[11px] text-slate-400">
                      No values in this tier.
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Matched SKU Rollup Preview */}
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-2xs">
          <div className="px-4 py-2.5 bg-[#F5F7FA] dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between">
            <span className="text-xs font-bold text-[#0B2D6B] dark:text-blue-300">
              Filtered SKUs Preview ({Math.min(scopedProducts.length, 25)} of {scopedProducts.length})
            </span>
            <button
              type="button"
              onClick={() => onNavigateModule?.("item-master")}
              className="text-xs font-bold text-[#F16906] hover:underline cursor-pointer"
            >
              Open Full Item Master →
            </button>
          </div>
          <div className="overflow-x-auto max-h-56">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 text-[10px] uppercase text-slate-500 font-bold">
                <tr>
                  <th className="px-3 py-2">SKU</th>
                  <th className="px-3 py-2">Product Name</th>
                  <th className="px-3 py-2">Department</th>
                  <th className="px-3 py-2">Category</th>
                  <th className="px-3 py-2">Sub-Category</th>
                  <th className="px-3 py-2">Brand</th>
                  <th className="px-3 py-2">Season</th>
                  <th className="px-3 py-2 text-right">MRP (₹)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {scopedProducts.slice(0, 25).map((p) => (
                  <tr key={p.id || p.code} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-3 py-1.5 font-mono font-semibold text-[#0B2D6B] dark:text-blue-300">{p.sku || p.code}</td>
                    <td className="px-3 py-1.5 truncate max-w-[200px]">{p.name}</td>
                    <td className="px-3 py-1.5">{extractHierarchyValue(p, "department") || "—"}</td>
                    <td className="px-3 py-1.5">{extractHierarchyValue(p, "category") || "—"}</td>
                    <td className="px-3 py-1.5">{extractHierarchyValue(p, "sub_category") || "—"}</td>
                    <td className="px-3 py-1.5">{extractHierarchyValue(p, "brand") || "—"}</td>
                    <td className="px-3 py-1.5">{extractHierarchyValue(p, "season") || "—"}</td>
                    <td className="px-3 py-1.5 text-right font-mono">₹{Number(p.mrp ?? p.price ?? 0).toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};

export default MerchandiseHierarchyTab;
