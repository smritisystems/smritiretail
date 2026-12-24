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
 * Classification: Catalogue — Full-Width Sales Factors, GST Sec 15 Simulator & SR216300 Listing Studio
 * Capability    : @SmritiCapability("CATALOGUE", "SALES_FACTORS_STUDIO")
 */

import React, { useState, useEffect, useMemo, useCallback } from "react";
import {
  SlidersHorizontal,
  Plus,
  Search,
  Check,
  X,
  Edit2,
  Trash2,
  RotateCcw,
  Calculator,
  FileSpreadsheet,
  Database,
  RefreshCw,
  Download,
} from "lucide-react";
import {
  SmritiSalesFactorService,
  SmritiSalesFactor,
  SalesFactorType,
  SalesFactorCategory,
  ComputationTiming,
  ComputedOn,
  RateOrAmount,
  FactorTaxMode,
} from "../../services/smritiSalesFactorService.ts";
import { ConfirmDialog } from "../ui/index.ts";

export interface SalesFactorsStudioTabProps {
  currentUser?: { role: string; name: string } | null;
  onNotification?: (title: string, message: string, type?: "success" | "error" | "info" | "warning") => void;
  onClose?: () => void;
  initialView?: "MASTER" | "SIMULATOR" | "LISTING";
}

const WEEKDAYS = ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"] as const;

const FACTOR_TYPE_META: Record<SalesFactorType, { label: string; badgeClass: string }> = {
  ADD_ON: { label: "Add-on (+)", badgeClass: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300" },
  DEDUCTION: { label: "Deduction (-)", badgeClass: "bg-rose-100 text-rose-800 dark:bg-rose-950/50 dark:text-rose-300" },
  RETAIL_PRICE_FACTOR: { label: "Retail Price Factor", badgeClass: "bg-blue-100 text-blue-800 dark:bg-blue-950/50 dark:text-blue-300" },
  PRICE_ROUND_OFF: { label: "Retail Price Round-Off", badgeClass: "bg-indigo-100 text-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-300" },
  BILL_ROUND_OFF: { label: "Bill Round-Off", badgeClass: "bg-purple-100 text-purple-800 dark:bg-purple-950/50 dark:text-purple-300" },
};

export const SalesFactorsStudioTab: React.FC<SalesFactorsStudioTabProps> = ({
  onNotification,
  onClose,
  initialView = "MASTER",
}) => {
  const [activeView, setActiveView] = useState<"MASTER" | "SIMULATOR" | "LISTING">(initialView);
  const [factors, setFactors] = useState<SmritiSalesFactor[]>(() => SmritiSalesFactorService.getAllSalesFactors());
  const [syncStatus, setSyncStatus] = useState<"IDLE" | "SYNCING" | "SYNCHRONIZED" | "OFFLINE_CACHE">("IDLE");

  // Filters
  const [searchQuery, setSearchQuery] = useState("");
  const [filterType, setFilterType] = useState<"ALL" | SalesFactorType>("ALL");
  const [filterCategory, setFilterCategory] = useState<"ALL" | SalesFactorCategory>("ALL");
  const [listingCatFilter, setListingCatFilter] = useState("ALL");
  const [listingBrandFilter, setListingBrandFilter] = useState("ALL");

  // Editor State
  const [editingFactor, setEditingFactor] = useState<SmritiSalesFactor | null>(null);
  const [isCreatingNew, setIsCreatingNew] = useState(false);
  const [confirmAction, setConfirmAction] = useState<{ type: "delete"; id: string; code: string } | { type: "reset" } | null>(null);

  // Live Simulator State
  const [simBaseSale, setSimBaseSale] = useState("2000");
  const [simItemDisc, setSimItemDisc] = useState("200");
  const [simBillDisc, setSimBillDisc] = useState("0");
  const [simGstPct, setSimGstPct] = useState("5");
  const [simPriceGroup, setSimPriceGroup] = useState("ALL");
  const [simCategory, setSimCategory] = useState("Footwear");
  const [simBrand, setSimBrand] = useState("Campus");
  const [simUnitRate, setSimUnitRate] = useState("1000");
  const [simUnitMrp, setSimUnitMrp] = useState("1200");

  const syncWithBackend = useCallback(async () => {
    setSyncStatus("SYNCING");
    try {
      const res = await SmritiSalesFactorService.syncFromBackend();
      setFactors(res.factors);
      setSyncStatus(res.source === "DATABASE" ? "SYNCHRONIZED" : "OFFLINE_CACHE");
    } catch {
      setSyncStatus("OFFLINE_CACHE");
    }
  }, []);

  useEffect(() => {
    void syncWithBackend();
    const onUpdated = () => setFactors(SmritiSalesFactorService.getAllSalesFactors());
    window.addEventListener("smriti_sales_factors_updated", onUpdated);
    return () => window.removeEventListener("smriti_sales_factors_updated", onUpdated);
  }, [syncWithBackend]);

  const filteredFactors = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return [...factors]
      .sort((a, b) => (a.priorityNo ?? 100) - (b.priorityNo ?? 100) || a.code.localeCompare(b.code))
      .filter((f) => {
        if (filterType !== "ALL" && f.factorType !== filterType) return false;
        if (filterCategory !== "ALL" && f.factorCategory !== filterCategory) return false;
        if (q) {
          const hay = `${f.code} ${f.description} ${f.priceGroupCode || ""} ${f.customerId || ""} ${f.sacHsnCode || ""}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
  }, [factors, filterType, filterCategory, searchQuery]);

  const allCategories = useMemo(
    () => Array.from(new Set(factors.flatMap((f) => f.applicableCategories || []).filter(Boolean))).sort(),
    [factors],
  );
  const allBrands = useMemo(
    () => Array.from(new Set(factors.flatMap((f) => f.applicableBrands || []).filter(Boolean))).sort(),
    [factors],
  );

  const listingFactors = useMemo(() => {
    return filteredFactors.filter((f) => {
      if (listingCatFilter !== "ALL") {
        const cats = (f.applicableCategories || []).map((c) => c.toLowerCase());
        if (cats.length > 0 && !cats.includes(listingCatFilter.toLowerCase())) return false;
      }
      if (listingBrandFilter !== "ALL") {
        const brands = (f.applicableBrands || []).map((b) => b.toLowerCase());
        if (brands.length > 0 && !brands.includes(listingBrandFilter.toLowerCase())) return false;
      }
      return true;
    });
  }, [filteredFactors, listingCatFilter, listingBrandFilter]);

  const startCreate = () => {
    setIsCreatingNew(true);
    setEditingFactor({
      id: `sf-${Date.now()}`,
      code: "",
      description: "",
      factorType: "ADD_ON",
      factorCategory: "ALL_CUSTOMERS",
      priorityNo: 100,
      priceGroupCode: "",
      applicableCategories: [],
      applicableBrands: [],
      computationTiming: "ABOVE_TAX",
      computedOn: "DISCOUNTED_VALUE",
      rateOrAmount: "RATE",
      value: 5.0,
      isVariable: true,
      applicableDays: [...WEEKDAYS],
      taxMode: "COMPOSITE",
      isActive: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
  };

  const saveFactor = useCallback(async () => {
    if (!editingFactor) return;
    if (!editingFactor.code.trim()) {
      onNotification?.("Validation Error", "Factor Code is mandatory.", "error");
      return;
    }
    if (!editingFactor.description.trim()) {
      onNotification?.("Validation Error", "Description is mandatory.", "error");
      return;
    }
    if (editingFactor.factorCategory === "PRICE_GROUP_SPECIFIC" && !editingFactor.priceGroupCode?.trim()) {
      onNotification?.("Validation Error", "Price Group Code is required for Price Group Specific rules.", "error");
      return;
    }

    const normalized: SmritiSalesFactor = {
      ...editingFactor,
      code: editingFactor.code.toUpperCase().trim(),
      priceGroupCode: editingFactor.priceGroupCode ? editingFactor.priceGroupCode.toUpperCase().trim() : undefined,
      priorityNo: Number.isFinite(editingFactor.priorityNo) ? editingFactor.priorityNo : 100,
    };

    const res = await SmritiSalesFactorService.saveFactor(normalized);
    setFactors(SmritiSalesFactorService.getAllSalesFactors());
    setEditingFactor(null);
    setIsCreatingNew(false);
    onNotification?.(
      "Sales Factor Saved",
      res.syncedToBackend
        ? `${normalized.code} saved and synced to PostgreSQL.`
        : `${normalized.code} saved to local cache.`,
      "success",
    );
  }, [editingFactor, onNotification]);

  // F10 Save Shortcut when editing factor
  useEffect(() => {
    if (!editingFactor) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "F10") {
        e.preventDefault();
        e.stopPropagation();
        void saveFactor();
      } else if (e.key === "Escape") {
        setEditingFactor(null);
        setIsCreatingNew(false);
      }
    };
    window.addEventListener("keydown", onKeyDown, { capture: true });
    return () => window.removeEventListener("keydown", onKeyDown, { capture: true });
  }, [editingFactor, saveFactor]);

  const handleFormEnterAdvance = (e: React.KeyboardEvent<HTMLFormElement>) => {
    if (e.key !== "Enter" || e.shiftKey || e.ctrlKey || e.altKey) return;
    const target = e.target as HTMLElement | null;
    if (!target || (target.tagName !== "INPUT" && target.tagName !== "SELECT")) return;
    const controls = Array.from(
      e.currentTarget.querySelectorAll<HTMLElement>('input:not([type="hidden"]):not([disabled]), select:not([disabled])'),
    );
    const idx = controls.indexOf(target);
    if (idx >= 0 && idx < controls.length - 1) {
      e.preventDefault();
      controls[idx + 1].focus();
    }
  };

  // Simulator Output
  const simResult = useMemo(() => {
    const pg = simPriceGroup === "ALL" ? undefined : simPriceGroup;
    const eligible = SmritiSalesFactorService.getFactorsForCustomerAndPriceGroup(pg, undefined, {
      categories: simCategory ? [simCategory] : undefined,
      brands: simBrand ? [simBrand] : undefined,
    });
    const billRes = SmritiSalesFactorService.calculateBillFactors({
      baseSaleAmount: Number(simBaseSale) || 0,
      itemPromotionalDiscount: Number(simItemDisc) || 0,
      billDiscount: Number(simBillDisc) || 0,
      taxRatePercent: Number(simGstPct) || 0,
      cartCategories: simCategory ? [simCategory] : undefined,
      cartBrands: simBrand ? [simBrand] : undefined,
      factors: eligible,
    });
    const unitRes = SmritiSalesFactorService.evaluateUnitPriceFactors({
      baseUnitRate: Number(simUnitRate) || 0,
      unitMrp: Number(simUnitMrp) || undefined,
      category: simCategory || undefined,
      brand: simBrand || undefined,
      priceGroupCode: pg,
      factors,
    });
    return { billRes, unitRes };
  }, [factors, simBaseSale, simItemDisc, simBillDisc, simGstPct, simPriceGroup, simCategory, simBrand, simUnitRate, simUnitMrp]);

  const exportListingCsv = () => {
    const headers = ["Priority", "Code", "Description", "Type", "Category", "PriceGroup", "Timing", "ComputedOn", "RateOrAmt", "Value", "Categories", "Brands", "SAC_HSN", "ValidFrom", "ValidTo", "Active"];
    const rows = listingFactors.map((f) => [
      f.priorityNo ?? 100,
      f.code,
      `"${(f.description || "").replace(/"/g, '""')}"`,
      f.factorType,
      f.factorCategory,
      f.priceGroupCode || "",
      f.computationTiming,
      f.computedOn,
      f.rateOrAmount,
      f.value,
      `"${(f.applicableCategories || []).join("|")}"`,
      `"${(f.applicableBrands || []).join("|")}"`,
      f.sacHsnCode || "",
      f.validFrom || "",
      f.validTo || "",
      f.isActive ? "YES" : "NO",
    ]);
    const csv = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `smriti_sales_factors_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="h-full w-full flex flex-col bg-[#F5F7FA] dark:bg-[#191c1e] text-[#0f172a] dark:text-slate-100 overflow-hidden font-sans">
      {/* Top Navy Header */}
      <header className="bg-[#0B2D6B] text-white px-5 py-3 flex flex-wrap items-center justify-between gap-3 shrink-0 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-white/10 border border-white/15 flex items-center justify-center">
            <SlidersHorizontal size={18} className="text-amber-300" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-sm font-bold tracking-tight">Sales Factors &amp; Price Modifiers Studio</h1>
              <span className="px-2 py-0.5 rounded bg-white/15 text-[10px] font-mono uppercase">Enterprise Pricing + GST Sec 15</span>
              <span className="px-2 py-0.5 rounded bg-white/10 text-[10px] font-mono flex items-center gap-1">
                <Database size={10} />
                {syncStatus === "SYNCHRONIZED" ? "PostgreSQL Live" : syncStatus === "SYNCING" ? "Syncing..." : "Local Cache"}
              </span>
            </div>
            <p className="text-[11px] text-blue-100">
              Manage Retail Price Factors, Price/Bill Round-offs, Add-ons, Deductions, Validity Schedules, and GST Sec 15 Above/Below Tax Rules.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void syncWithBackend()}
            className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw size={13} />
            <span>Sync</span>
          </button>
          <button
            type="button"
            onClick={() => setConfirmAction({ type: "reset" })}
            className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw size={13} />
            <span>Reset Defaults</span>
          </button>
          <button
            type="button"
            onClick={startCreate}
            className="px-3.5 py-1.5 rounded-lg bg-[#F16906] hover:bg-[#d95b00] text-white text-xs font-bold flex items-center gap-1.5 shadow-xs cursor-pointer"
          >
            <Plus size={14} />
            <span>New Sales Factor</span>
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="px-2.5 py-1.5 rounded-lg border border-white/20 text-xs font-semibold hover:bg-white/10 cursor-pointer"
            >
              Close
            </button>
          )}
        </div>
      </header>

      {/* Sub-Navigation Bar */}
      <div className="bg-white dark:bg-[#131b2e] border-b border-slate-200 dark:border-slate-800 px-5 py-1.5 flex items-center gap-2 shrink-0">
        {[
          { id: "MASTER" as const, label: `Factor Master (${factors.length})`, icon: SlidersHorizontal },
          { id: "SIMULATOR" as const, label: "Live GST & Price Simulator", icon: Calculator },
          { id: "LISTING" as const, label: "Sales Factors Listing (SR216300)", icon: FileSpreadsheet },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeView === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveView(tab.id)}
              className={`px-3 py-1 rounded-md text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer ${
                active ? "bg-[#0B2D6B] text-white" : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              }`}
            >
              <Icon size={13} />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Main Content */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {activeView === "MASTER" && (
          <>
            {/* Full-Width Factor Grid */}
            <div className={`${editingFactor ? "w-7/12 border-r border-slate-200 dark:border-slate-800" : "w-full"} flex flex-col overflow-hidden p-4`}>
              <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 flex-1 flex flex-col overflow-hidden shadow-2xs">
                <div className="p-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-2">
                  <div className="relative flex-1 min-w-[200px]">
                    <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search factor code, description, price group, SAC..."
                      className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs outline-none focus:ring-2 focus:ring-[#0B2D6B]/30"
                    />
                  </div>
                  <select
                    value={filterType}
                    onChange={(e) => setFilterType(e.target.value as any)}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold"
                  >
                    <option value="ALL">All Factor Types</option>
                    <option value="ADD_ON">Add-on (+)</option>
                    <option value="DEDUCTION">Deduction (-)</option>
                    <option value="RETAIL_PRICE_FACTOR">Retail Price Factor</option>
                    <option value="PRICE_ROUND_OFF">Retail Price Round-Off</option>
                    <option value="BILL_ROUND_OFF">Bill Round-Off</option>
                  </select>
                  <select
                    value={filterCategory}
                    onChange={(e) => setFilterCategory(e.target.value as any)}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold"
                  >
                    <option value="ALL">All Categories</option>
                    <option value="ALL_CUSTOMERS">All Customers</option>
                    <option value="PRICE_GROUP_SPECIFIC">Price Group Specific</option>
                    <option value="CUSTOMER_SPECIFIC">Customer Specific</option>
                  </select>
                </div>

                <div className="flex-1 overflow-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="sticky top-0 bg-[#F5F7FA] dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 text-[10px] uppercase tracking-wider text-slate-500 font-bold">
                      <tr>
                        <th className="px-3 py-2.5 text-center w-14">Priority</th>
                        <th className="px-3 py-2.5">Code / Description</th>
                        <th className="px-3 py-2.5">Type</th>
                        <th className="px-3 py-2.5">GST Timing / SAC</th>
                        <th className="px-3 py-2.5">Scope</th>
                        <th className="px-3 py-2.5 text-right">Value</th>
                        <th className="px-3 py-2.5 text-center">Active</th>
                        <th className="px-3 py-2.5 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {filteredFactors.map((f) => {
                        const meta = FACTOR_TYPE_META[f.factorType] || FACTOR_TYPE_META.ADD_ON;
                        const isSelected = editingFactor?.id === f.id;
                        return (
                          <tr
                            key={f.id}
                            onClick={() => { setIsCreatingNew(false); setEditingFactor({ ...f }); }}
                            className={`cursor-pointer transition ${
                              isSelected ? "bg-[#0B2D6B]/10" : "hover:bg-slate-50 dark:hover:bg-slate-800/50"
                            }`}
                          >
                            <td className="px-3 py-2 text-center font-mono font-bold text-slate-500">{f.priorityNo ?? 100}</td>
                            <td className="px-3 py-2">
                              <div className="font-mono font-bold text-[#0B2D6B] dark:text-blue-300 flex items-center gap-1.5">
                                {f.code}
                                {f.isVariable && (
                                  <span className="font-sans text-[9px] px-1 py-0.2 rounded bg-amber-100 text-amber-800 font-semibold">Var</span>
                                )}
                              </div>
                              <div className="text-[11px] text-slate-500 truncate max-w-[200px]">{f.description}</div>
                            </td>
                            <td className="px-3 py-2">
                              <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${meta.badgeClass}`}>
                                {meta.label}
                              </span>
                            </td>
                            <td className="px-3 py-2">
                              <div className="text-[11px] font-mono font-semibold">
                                {f.computationTiming === "ABOVE_TAX" ? "ABOVE TAX" : "BELOW TAX"}
                              </div>
                              {f.sacHsnCode && (
                                <div className="text-[10px] font-mono text-slate-400">SAC: {f.sacHsnCode}</div>
                              )}
                            </td>
                            <td className="px-3 py-2 text-[11px]">
                              {f.factorCategory === "PRICE_GROUP_SPECIFIC"
                                ? `Group: ${f.priceGroupCode || "—"}`
                                : f.factorCategory === "CUSTOMER_SPECIFIC"
                                  ? `Cust: ${f.customerId || "—"}`
                                  : "All Customers"}
                            </td>
                            <td className="px-3 py-2 text-right font-mono font-bold">
                              {f.rateOrAmount === "RATE" ? `${f.value}%` : `₹${f.value.toFixed(2)}`}
                            </td>
                            <td className="px-3 py-2 text-center">
                              <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                f.isActive ? "bg-emerald-100 text-emerald-800" : "bg-slate-200 text-slate-600"
                              }`}>
                                {f.isActive ? "YES" : "NO"}
                              </span>
                            </td>
                            <td className="px-3 py-2 text-right" onClick={(e) => e.stopPropagation()}>
                              <button
                                type="button"
                                onClick={() => { setIsCreatingNew(false); setEditingFactor({ ...f }); }}
                                className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 cursor-pointer"
                                title="Edit"
                              >
                                <Edit2 size={13} />
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmAction({ type: "delete", id: f.id, code: f.code })}
                                className="p-1 rounded hover:bg-rose-50 text-rose-600 cursor-pointer ml-1"
                                title="Delete"
                              >
                                <Trash2 size={13} />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            {/* Right Keyboard-First Rule Editor */}
            {editingFactor && (
              <div className="w-5/12 bg-white dark:bg-slate-900 flex flex-col overflow-hidden">
                <div className="px-4 py-3 bg-[#0B2D6B] text-white flex items-center justify-between shrink-0">
                  <div>
                    <div className="text-xs font-bold">{isCreatingNew ? "Define New Sales Factor" : `Edit Factor [${editingFactor.code}]`}</div>
                    <div className="text-[10px] text-blue-200 font-mono">Enter: Next Field • F10: Save</div>
                  </div>
                  <button type="button" onClick={() => setEditingFactor(null)} className="p-1 rounded hover:bg-white/15 cursor-pointer">
                    <X size={15} />
                  </button>
                </div>

                <form
                  onSubmit={(e) => { e.preventDefault(); void saveFactor(); }}
                  onKeyDown={handleFormEnterAdvance}
                  className="flex-1 overflow-y-auto p-4 space-y-3 text-xs"
                >
                  <div className="grid grid-cols-4 gap-2.5">
                    <div>
                      <label className="text-[10px] font-bold uppercase text-slate-500 block mb-1">Code *</label>
                      <input
                        type="text"
                        required
                        disabled={!isCreatingNew}
                        value={editingFactor.code}
                        onChange={(e) => setEditingFactor({ ...editingFactor, code: e.target.value.toUpperCase() })}
                        placeholder="e.g. INS"
                        className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono font-bold disabled:opacity-60"
                      />
                    </div>
                    <div className="col-span-2">
                      <label className="text-[10px] font-bold uppercase text-slate-500 block mb-1">Description *</label>
                      <input
                        type="text"
                        required
                        value={editingFactor.description}
                        onChange={(e) => setEditingFactor({ ...editingFactor, description: e.target.value })}
                        placeholder="Transit Insurance"
                        className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-bold uppercase text-slate-500 block mb-1">Priority</label>
                      <input
                        type="number"
                        value={editingFactor.priorityNo ?? 100}
                        onChange={(e) => setEditingFactor({ ...editingFactor, priorityNo: parseInt(e.target.value, 10) || 100 })}
                        className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="text-[10px] font-bold uppercase text-slate-500 block mb-1">Factor Type</label>
                      <select
                        value={editingFactor.factorType}
                        onChange={(e) => setEditingFactor({ ...editingFactor, factorType: e.target.value as SalesFactorType })}
                        className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                      >
                        <option value="ADD_ON">Add-on (+)</option>
                        <option value="DEDUCTION">Deduction (-)</option>
                        <option value="RETAIL_PRICE_FACTOR">Retail Price Factor</option>
                        <option value="PRICE_ROUND_OFF">Retail Price Round-Off</option>
                        <option value="BILL_ROUND_OFF">Bill Round-Off</option>
                      </select>
                    </div>
                    <div>
                      <label className="text-[10px] font-bold uppercase text-slate-500 block mb-1">GST Computation Timing</label>
                      <select
                        value={editingFactor.computationTiming}
                        onChange={(e) => setEditingFactor({ ...editingFactor, computationTiming: e.target.value as ComputationTiming })}
                        className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                      >
                        <option value="ABOVE_TAX">ABOVE TAX (Consider for GST)</option>
                        <option value="BELOW_TAX">BELOW TAX (Ignore for GST)</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="text-[10px] font-bold uppercase text-slate-500 block mb-1">Applicability Category</label>
                      <select
                        value={editingFactor.factorCategory}
                        onChange={(e) => setEditingFactor({ ...editingFactor, factorCategory: e.target.value as SalesFactorCategory })}
                        className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                      >
                        <option value="ALL_CUSTOMERS">All Customers</option>
                        <option value="PRICE_GROUP_SPECIFIC">Price Group Specific</option>
                        <option value="CUSTOMER_SPECIFIC">Specific Customer ID</option>
                      </select>
                    </div>
                    <div>
                      <label className="text-[10px] font-bold uppercase text-slate-500 block mb-1">
                        {editingFactor.factorCategory === "PRICE_GROUP_SPECIFIC"
                          ? "Price Group Code *"
                          : editingFactor.factorCategory === "CUSTOMER_SPECIFIC"
                            ? "Customer ID *"
                            : "Target Scope"}
                      </label>
                      {editingFactor.factorCategory === "PRICE_GROUP_SPECIFIC" ? (
                        <input
                          type="text"
                          value={editingFactor.priceGroupCode || ""}
                          onChange={(e) => setEditingFactor({ ...editingFactor, priceGroupCode: e.target.value.toUpperCase() })}
                          placeholder="e.g. CPP, EMP"
                          className="w-full px-2.5 py-1.5 rounded border border-[#0B2D6B] bg-white dark:bg-slate-800 font-mono font-bold"
                        />
                      ) : editingFactor.factorCategory === "CUSTOMER_SPECIFIC" ? (
                        <input
                          type="text"
                          value={editingFactor.customerId || ""}
                          onChange={(e) => setEditingFactor({ ...editingFactor, customerId: e.target.value })}
                          placeholder="e.g. CUST-001"
                          className="w-full px-2.5 py-1.5 rounded border border-[#0B2D6B] bg-white dark:bg-slate-800 font-mono"
                        />
                      ) : (
                        <div className="px-2.5 py-1.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500">All Walk-in / Retail</div>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2.5 p-2.5 rounded-lg bg-[#F5F7FA] dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                    <div>
                      <label className="text-[10px] font-bold uppercase text-slate-500 block mb-1">Computed On</label>
                      <select
                        value={editingFactor.computedOn}
                        onChange={(e) => setEditingFactor({ ...editingFactor, computedOn: e.target.value as ComputedOn })}
                        className="w-full px-2 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                      >
                        <option value="DISCOUNTED_VALUE">Discounted Value</option>
                        <option value="SALE_VALUE_BEFORE_DISCOUNT">Before Discount</option>
                        <option value="VALUE_INCLUSIVE_OF_TAX">Value Incl. Tax</option>
                      </select>
                    </div>
                    <div>
                      <label className="text-[10px] font-bold uppercase text-slate-500 block mb-1">Rate / Amount</label>
                      <select
                        value={editingFactor.rateOrAmount}
                        onChange={(e) => setEditingFactor({ ...editingFactor, rateOrAmount: e.target.value as RateOrAmount })}
                        className="w-full px-2 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                      >
                        <option value="RATE">Percentage (%)</option>
                        <option value="AMOUNT">Fixed Amount (₹)</option>
                      </select>
                    </div>
                    <div>
                      <label className="text-[10px] font-bold uppercase text-slate-500 block mb-1">
                        Value {editingFactor.rateOrAmount === "RATE" ? "(%)" : "(₹)"}
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        value={editingFactor.value}
                        onChange={(e) => setEditingFactor({ ...editingFactor, value: parseFloat(e.target.value) || 0 })}
                        className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono font-bold"
                      />
                    </div>
                  </div>

                  {/* Merchandise & Schedule Scoping */}
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="text-[10px] font-bold uppercase text-slate-500 block mb-1">Applicable Categories (comma sep.)</label>
                      <input
                        type="text"
                        value={(editingFactor.applicableCategories || []).join(", ")}
                        onChange={(e) =>
                          setEditingFactor({
                            ...editingFactor,
                            applicableCategories: e.target.value.split(",").map((x) => x.trim()).filter(Boolean),
                          })
                        }
                        placeholder="Footwear, Apparel (blank = all)"
                        className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-bold uppercase text-slate-500 block mb-1">Applicable Brands (comma sep.)</label>
                      <input
                        type="text"
                        value={(editingFactor.applicableBrands || []).join(", ")}
                        onChange={(e) =>
                          setEditingFactor({
                            ...editingFactor,
                            applicableBrands: e.target.value.split(",").map((x) => x.trim()).filter(Boolean),
                          })
                        }
                        placeholder="Campus, Woodland (blank = all)"
                        className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="text-[10px] font-bold uppercase text-slate-500 block mb-1">Valid From</label>
                      <input
                        type="date"
                        value={editingFactor.validFrom ? editingFactor.validFrom.slice(0, 10) : ""}
                        onChange={(e) => setEditingFactor({ ...editingFactor, validFrom: e.target.value || undefined })}
                        className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-bold uppercase text-slate-500 block mb-1">Valid To</label>
                      <input
                        type="date"
                        value={editingFactor.validTo ? editingFactor.validTo.slice(0, 10) : ""}
                        onChange={(e) => setEditingFactor({ ...editingFactor, validTo: e.target.value || undefined })}
                        className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="text-[10px] font-bold uppercase text-slate-500 block mb-1">Applicable Days</label>
                    <div className="flex flex-wrap gap-1">
                      {WEEKDAYS.map((day) => {
                        const checked = (editingFactor.applicableDays || []).includes(day);
                        return (
                          <button
                            key={day}
                            type="button"
                            onClick={() => {
                              const curr = editingFactor.applicableDays || [];
                              setEditingFactor({
                                ...editingFactor,
                                applicableDays: checked ? curr.filter((d) => d !== day) : [...curr, day],
                              });
                            }}
                            className={`px-2 py-0.5 rounded text-[10px] font-bold border cursor-pointer ${
                              checked
                                ? "bg-[#0B2D6B] text-white border-[#0B2D6B]"
                                : "bg-white dark:bg-slate-800 text-slate-500 border-slate-300 dark:border-slate-700"
                            }`}
                          >
                            {day}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* GST SAC / Sec 8 Treatment */}
                  <div className="grid grid-cols-3 gap-2.5">
                    <div>
                      <label className="text-[10px] font-bold uppercase text-slate-500 block mb-1">Tax Treatment</label>
                      <select
                        value={editingFactor.taxMode || "COMPOSITE"}
                        onChange={(e) => setEditingFactor({ ...editingFactor, taxMode: e.target.value as FactorTaxMode })}
                        className="w-full px-2 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                      >
                        <option value="COMPOSITE">Composite (Item GST)</option>
                        <option value="EXPLICIT_SLAB">Explicit SAC GST %</option>
                        <option value="EXEMPT">Exempt / Post-Tax</option>
                      </select>
                    </div>
                    <div>
                      <label className="text-[10px] font-bold uppercase text-slate-500 block mb-1">SAC / HSN</label>
                      <input
                        type="text"
                        value={editingFactor.sacHsnCode || ""}
                        onChange={(e) => setEditingFactor({ ...editingFactor, sacHsnCode: e.target.value })}
                        placeholder="e.g. 996511"
                        className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-bold uppercase text-slate-500 block mb-1">GST Override %</label>
                      <input
                        type="number"
                        step="1"
                        value={editingFactor.gstRateOverride ?? ""}
                        onChange={(e) =>
                          setEditingFactor({
                            ...editingFactor,
                            gstRateOverride: e.target.value ? parseFloat(e.target.value) : undefined,
                          })
                        }
                        placeholder="Optional"
                        className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono"
                      />
                    </div>
                  </div>

                  <div className="flex items-center gap-4 pt-1">
                    <label className="flex items-center gap-1.5 cursor-pointer font-semibold">
                      <input
                        type="checkbox"
                        checked={editingFactor.isVariable}
                        onChange={(e) => setEditingFactor({ ...editingFactor, isVariable: e.target.checked })}
                      />
                      <span>Variable in Billing</span>
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer font-semibold">
                      <input
                        type="checkbox"
                        checked={editingFactor.isActive}
                        onChange={(e) => setEditingFactor({ ...editingFactor, isActive: e.target.checked })}
                      />
                      <span>Active</span>
                    </label>
                  </div>

                  <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingFactor(null)}
                      className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="px-4 py-1.5 rounded-lg bg-[#F16906] hover:bg-[#d95b00] text-white text-xs font-bold flex items-center gap-1.5 shadow-xs cursor-pointer"
                    >
                      <Check size={14} />
                      <span>Save Factor (F10)</span>
                    </button>
                  </div>
                </form>
              </div>
            )}
          </>
        )}

        {activeView === "SIMULATOR" && (
          <div className="flex-1 overflow-y-auto p-5 grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3 shadow-2xs">
              <h2 className="text-xs font-bold uppercase tracking-wider text-[#0B2D6B] dark:text-blue-300">
                Bill &amp; Unit Price Factor Inputs
              </h2>
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="text-[10px] font-bold uppercase text-slate-500 block mb-1">Base Sale Amount (₹)</label>
                  <input type="number" value={simBaseSale} onChange={(e) => setSimBaseSale(e.target.value)} className="w-full px-3 py-1.5 rounded border border-slate-300 dark:border-slate-700 font-mono" />
                </div>
                <div>
                  <label className="text-[10px] font-bold uppercase text-slate-500 block mb-1">Item Promo Discount (₹)</label>
                  <input type="number" value={simItemDisc} onChange={(e) => setSimItemDisc(e.target.value)} className="w-full px-3 py-1.5 rounded border border-slate-300 dark:border-slate-700 font-mono" />
                </div>
                <div>
                  <label className="text-[10px] font-bold uppercase text-slate-500 block mb-1">Bill Discount (₹)</label>
                  <input type="number" value={simBillDisc} onChange={(e) => setSimBillDisc(e.target.value)} className="w-full px-3 py-1.5 rounded border border-slate-300 dark:border-slate-700 font-mono" />
                </div>
                <div>
                  <label className="text-[10px] font-bold uppercase text-slate-500 block mb-1">GST %</label>
                  <input type="number" value={simGstPct} onChange={(e) => setSimGstPct(e.target.value)} className="w-full px-3 py-1.5 rounded border border-slate-300 dark:border-slate-700 font-mono" />
                </div>
                <div>
                  <label className="text-[10px] font-bold uppercase text-slate-500 block mb-1">Price Group</label>
                  <select value={simPriceGroup} onChange={(e) => setSimPriceGroup(e.target.value)} className="w-full px-3 py-1.5 rounded border border-slate-300 dark:border-slate-700">
                    <option value="ALL">Walk-in (All Customers)</option>
                    <option value="CPP">CPP (Corporate)</option>
                    <option value="EMP">EMP (Staff)</option>
                    <option value="WHOLESALE">WHOLESALE</option>
                  </select>
                </div>
                <div>
                  <label className="text-[10px] font-bold uppercase text-slate-500 block mb-1">Category / Brand</label>
                  <div className="flex gap-1.5">
                    <input type="text" value={simCategory} onChange={(e) => setSimCategory(e.target.value)} placeholder="Category" className="w-1/2 px-2 py-1.5 rounded border border-slate-300 dark:border-slate-700" />
                    <input type="text" value={simBrand} onChange={(e) => setSimBrand(e.target.value)} placeholder="Brand" className="w-1/2 px-2 py-1.5 rounded border border-slate-300 dark:border-slate-700" />
                  </div>
                </div>
                <div>
                  <label className="text-[10px] font-bold uppercase text-slate-500 block mb-1">Test Unit Rate (₹)</label>
                  <input type="number" value={simUnitRate} onChange={(e) => setSimUnitRate(e.target.value)} className="w-full px-3 py-1.5 rounded border border-slate-300 dark:border-slate-700 font-mono" />
                </div>
                <div>
                  <label className="text-[10px] font-bold uppercase text-slate-500 block mb-1">Unit MRP Ceiling (₹)</label>
                  <input type="number" value={simUnitMrp} onChange={(e) => setSimUnitMrp(e.target.value)} className="w-full px-3 py-1.5 rounded border border-slate-300 dark:border-slate-700 font-mono" />
                </div>
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3 shadow-2xs font-mono text-xs">
              <h2 className="text-xs font-sans font-bold uppercase tracking-wider text-[#0B2D6B] dark:text-blue-300">
                Computed GST Section 15 &amp; Factor Breakdown
              </h2>
              <div className="space-y-1.5 bg-[#F5F7FA] dark:bg-slate-800 p-3 rounded-lg border border-slate-200 dark:border-slate-700">
                <div className="flex justify-between"><span>Unit Price (After Retail Price Factors):</span><strong>₹{simResult.unitRes.roundedUnitRate.toFixed(2)}</strong></div>
                <div className="flex justify-between"><span>Above-Tax Add-ons (+):</span><span className="text-emerald-700">+₹{simResult.billRes.aboveTaxAddons.toFixed(2)}</span></div>
                <div className="flex justify-between"><span>Above-Tax Deductions (-):</span><span className="text-rose-700">-₹{simResult.billRes.aboveTaxDeductions.toFixed(2)}</span></div>
                <div className="flex justify-between font-bold border-t pt-1"><span>Adjusted GST Taxable Value:</span><span>₹{simResult.billRes.adjustedTaxableValue.toFixed(2)}</span></div>
                <div className="flex justify-between"><span>Calculated GST Tax:</span><span>+₹{simResult.billRes.taxAmount.toFixed(2)}</span></div>
                <div className="flex justify-between"><span>Below-Tax Add-ons / Deductions:</span><span>₹{(simResult.billRes.belowTaxAddons - simResult.billRes.belowTaxDeductions).toFixed(2)}</span></div>
                <div className="flex justify-between"><span>Bill Round-Off:</span><span>₹{simResult.billRes.billRoundOff.toFixed(2)}</span></div>
                <div className="flex justify-between text-sm font-bold text-[#0B2D6B] dark:text-blue-300 border-t pt-1.5">
                  <span>Final Net Payable:</span><span>₹{simResult.billRes.netPayable.toFixed(2)}</span>
                </div>
              </div>
              <div className="text-[11px] font-sans text-slate-500">
                Applied Factors: {simResult.billRes.appliedFactorDetails.map((d) => `${d.code} (₹${d.computedAmount.toFixed(2)})`).join(", ") || "None"}
              </div>
            </div>
          </div>
        )}

        {activeView === "LISTING" && (
          <div className="flex-1 overflow-y-auto p-5">
            <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-2xs overflow-hidden">
              <div className="p-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-2">
                <span className="text-xs font-bold text-[#0B2D6B] dark:text-blue-300 mr-2">SR216300 Sales Factors Listing</span>
                <select
                  value={listingCatFilter}
                  onChange={(e) => setListingCatFilter(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold"
                >
                  <option value="ALL">All Categories</option>
                  {allCategories.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
                <select
                  value={listingBrandFilter}
                  onChange={(e) => setListingBrandFilter(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold"
                >
                  <option value="ALL">All Brands</option>
                  {allBrands.map((b) => <option key={b} value={b}>{b}</option>)}
                </select>
                <button
                  type="button"
                  onClick={exportListingCsv}
                  className="ml-auto px-3 py-1.5 rounded-lg bg-[#F16906] hover:bg-[#d95b00] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Download size={13} />
                  <span>Export CSV ({listingFactors.length})</span>
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-[#F5F7FA] dark:bg-slate-800 border-b text-[10px] uppercase font-bold text-slate-500">
                    <tr>
                      <th className="px-3 py-2">Priority</th>
                      <th className="px-3 py-2">Code</th>
                      <th className="px-3 py-2">Description</th>
                      <th className="px-3 py-2">Type</th>
                      <th className="px-3 py-2">Price Group / Customer</th>
                      <th className="px-3 py-2">Categories / Brands</th>
                      <th className="px-3 py-2">Validity</th>
                      <th className="px-3 py-2 text-right">Value</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {listingFactors.map((f) => (
                      <tr key={f.id}>
                        <td className="px-3 py-2 font-mono">{f.priorityNo ?? 100}</td>
                        <td className="px-3 py-2 font-mono font-bold text-[#0B2D6B]">{f.code}</td>
                        <td className="px-3 py-2">{f.description}</td>
                        <td className="px-3 py-2">{f.factorType}</td>
                        <td className="px-3 py-2 font-mono">{f.priceGroupCode || f.customerId || "ALL"}</td>
                        <td className="px-3 py-2 text-slate-500">
                          {[...(f.applicableCategories || []), ...(f.applicableBrands || [])].join(", ") || "All"}
                        </td>
                        <td className="px-3 py-2 font-mono text-[11px]">
                          {f.validFrom || f.validTo ? `${f.validFrom || "—"} .. ${f.validTo || "—"}` : "Always"}
                        </td>
                        <td className="px-3 py-2 text-right font-mono font-bold">
                          {f.rateOrAmount === "RATE" ? `${f.value}%` : `₹${f.value.toFixed(2)}`}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </div>

      <ConfirmDialog
        isOpen={confirmAction !== null}
        title={confirmAction?.type === "reset" ? "Reset Sales Factors" : "Delete Sales Factor"}
        message={
          confirmAction?.type === "reset"
            ? "Reset all sales factors to factory standard defaults?"
            : `Delete sales factor [${confirmAction?.code ?? ""}]?`
        }
        confirmLabel={confirmAction?.type === "reset" ? "Reset Defaults" : "Delete"}
        variant="danger"
        onConfirm={() => {
          const action = confirmAction;
          setConfirmAction(null);
          if (!action) return;
          if (action.type === "reset") {
            setFactors(SmritiSalesFactorService.resetToDefaults());
            onNotification?.("Factors Reset", "Reverted to factory defaults.", "info");
          } else {
            void SmritiSalesFactorService.deleteFactor(action.id).then(() => {
              setFactors(SmritiSalesFactorService.getAllSalesFactors());
              onNotification?.("Deleted", `Sales factor ${action.code} removed.`, "info");
            });
          }
        }}
        onCancel={() => setConfirmAction(null)}
      />
    </div>
  );
};

export default SalesFactorsStudioTab;
