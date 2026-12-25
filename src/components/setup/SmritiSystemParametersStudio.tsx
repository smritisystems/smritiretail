/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 6.43.5
 * Created      : 2026-09-14
 * Modified     : 2026-09-20
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Internal
 */

import React, { useState, useEffect, useMemo, useCallback } from "react";
import {
  smritiSystemParameterService,
  SystemParameterDefinition,
} from "../../services/smritiSystemParameterService";
import {
  Settings,
  Shield,
  Lock,
  Save,
  RotateCcw,
  Sparkles,
  CheckCircle,
  AlertCircle,
  Layers,
  Database,
  Store,
  Terminal,
  EyeOff,
  Sliders,
  RefreshCw,
  FolderTree,
  HelpCircle,
} from "lucide-react";
import { ConfirmDialog, FilterBar } from "../ui/index.ts";
import { toFriendlyError } from "../../utils/userMessages";

interface Props {
  isOpen?: boolean;
  inline?: boolean;
  onClose?: () => void;
}

const INTEGER_PARAM_OPTIONS: Record<string, Array<{ value: number; label: string }>> = {
  StockOutActionInBill: [
    { value: 1, label: "1 — Allow Billing With Warning" },
    { value: 2, label: "2 — Disallow Billing" },
    { value: 3, label: "3 — Stop Bill Update" },
  ],
  ActivateItemwiseSalesman: [
    { value: 0, label: "0 — Do not activate Itemwise Salesman" },
    { value: 1, label: "1 — Activate Only Itemwise Salesman" },
    { value: 2, label: "2 — Activate Bill & Item Level Salesman" },
  ],
  DefaultPayModeInBilling: [
    { value: 1, label: "1 — Cash" },
    { value: 2, label: "2 — Credit Card" },
    { value: 3, label: "3 — Debit Card" },
    { value: 4, label: "4 — Discount Card" },
    { value: 5, label: "5 — Gift Coupon" },
    { value: 6, label: "6 — Cheques" },
    { value: 7, label: "7 — Advance Receipts" },
    { value: 8, label: "8 — Credit Note" },
    { value: 9, label: "9 — Reward Points" },
    { value: 10, label: "10 — ON-ACC" },
  ],
  CustomerInsertionsOnTheFly: [
    { value: 1, label: "1 — Never Allow Insertions" },
    { value: 2, label: "2 — Always Allow Insertions" },
    { value: 3, label: "3 — Only through Max Swipe" },
    { value: 4, label: "4 — Permit Entry in Name Field Only" },
  ],
};

const TEXT_PARAM_OPTIONS: Record<string, Array<{ value: string; label: string }>> = {
  SMSelectionCompulsary: [
    { value: "0", label: "0 — No (Optional)" },
    { value: "1", label: "1 — Yes (Mandatory)" },
  ],
};

export interface ParameterOptionItem {
  value: string | number;
  label: string;
}

export function resolveParameterOptions(param: SystemParameterDefinition): ParameterOptionItem[] | null {
  if (Array.isArray(param.options_json) && param.options_json.length > 0) {
    return param.options_json;
  }
  if (param.data_type === "Integer" && INTEGER_PARAM_OPTIONS[param.param_code]) {
    return INTEGER_PARAM_OPTIONS[param.param_code];
  }
  if (param.data_type === "Text" && TEXT_PARAM_OPTIONS[param.param_code]) {
    return TEXT_PARAM_OPTIONS[param.param_code];
  }
  return null;
}

export function isParameterModifiedFromDefault(
  param: SystemParameterDefinition,
  valueOverride?: any
): boolean {
  if (param.default_value === null || param.default_value === undefined) {
    return false;
  }
  const current = valueOverride !== undefined ? valueOverride : param.effective_value;
  if (param.data_type === "Boolean") {
    const curBool = current === true || String(current).trim().toLowerCase() === "true" || String(current).trim() === "1";
    const defBool =
      String(param.default_value).trim().toLowerCase() === "true" ||
      String(param.default_value).trim() === "1";
    return curBool !== defBool;
  }
  if (param.data_type === "Integer" || param.data_type === "Decimal") {
    const curNum = Number(current ?? 0);
    const defNum = Number(param.default_value || 0);
    if (!Number.isNaN(curNum) && !Number.isNaN(defNum)) {
      return curNum !== defNum;
    }
  }
  return String(current ?? "") !== String(param.default_value ?? "");
}

export const SmritiSystemParametersStudio: React.FC<Props> = ({ isOpen = true, inline = false, onClose }) => {
  const [parameters, setParameters] = useState<SystemParameterDefinition[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [seeding, setSeeding] = useState<boolean>(false);
  const [selectedCategory, setSelectedCategory] = useState<string>("11. Billing");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [mutabilityFilter, setMutabilityFilter] = useState<string>("ALL");
  const [profileFilter, setProfileFilter] = useState<string>("ALL");
  const [modifiedOnly, setModifiedOnly] = useState<boolean>(false);
  const [dirtyValues, setDirtyValues] = useState<Record<string, any>>({});
  const [confirmSeedProfile, setConfirmSeedProfile] = useState<"RETAIL" | "DISTRIBUTOR" | null>(null);
  const [showBillingHelp, setShowBillingHelp] = useState<boolean>(false);
  const [toastMessage, setToastMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const fetchParameters = useCallback(async () => {
    setLoading(true);
    try {
      await smritiSystemParameterService.load(true);
      const list = await smritiSystemParameterService.listParameters();
      setParameters(list);
      setDirtyValues({});
    } catch (err: any) {
      setToastMessage({
        type: "error",
        text: toFriendlyError(err, "We couldn't load store settings right now. Please try again."),
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchParameters();
  }, [fetchParameters]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && onClose) {
        onClose();
      }
    };
    if (isOpen && !inline) {
      window.addEventListener("keydown", handleKeyDown);
    }
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, inline, onClose]);

  // Categories extraction
  const categories = useMemo(() => {
    const map = new Map<string, { count: number; name: string }>();
    parameters.forEach((p) => {
      const cat = p.category || "01. General";
      const existing = map.get(cat) || { count: 0, name: p.category_name || cat };
      existing.count += 1;
      map.set(cat, existing);
    });

    return Array.from(map.entries())
      .map(([cat, info]) => ({ code: cat, name: info.name, count: info.count }))
      .sort((a, b) => a.code.localeCompare(b.code));
  }, [parameters]);

  // Filtered parameters for active category, search query, and Modified filter, sorted by display_order
  const filteredParameters = useMemo(() => {
    return parameters
      .filter((p) => {
        // If search query or modifiedOnly is active, scan across all categories
        if (searchQuery.trim()) {
          const q = searchQuery.toLowerCase();
          const matchesQuery =
            p.param_code.toLowerCase().includes(q) ||
            p.description.toLowerCase().includes(q) ||
            p.category.toLowerCase().includes(q);
          if (!matchesQuery) return false;
        } else if (!modifiedOnly) {
          if (p.category !== selectedCategory) return false;
        }

        if (mutabilityFilter !== "ALL" && p.mutability !== mutabilityFilter) {
          return false;
        }

        if (profileFilter !== "ALL" && p.profile_type !== profileFilter && p.profile_type !== "COMMON") {
          return false;
        }

        if (modifiedOnly && !isParameterModifiedFromDefault(p)) {
          return false;
        }

        return true;
      })
      .sort(
        (a, b) =>
          (a.category || "").localeCompare(b.category || "") ||
          (a.display_order ?? 9999) - (b.display_order ?? 9999) ||
          a.param_code.localeCompare(b.param_code)
      );
  }, [parameters, selectedCategory, searchQuery, mutabilityFilter, profileFilter, modifiedOnly]);

  const handleValueChange = (paramCode: string, newValue: any) => {
    setDirtyValues((prev) => ({
      ...prev,
      [paramCode]: newValue,
    }));
  };

  const handleSaveBatch = async () => {
    const dirtyKeys = Object.keys(dirtyValues);
    if (dirtyKeys.length === 0) return;

    setSaving(true);
    try {
      const items = dirtyKeys.map((code) => ({
        param_code: code,
        value: dirtyValues[code],
      }));

      const res = await smritiSystemParameterService.saveBatch(items);
      setToastMessage({
        type: "success",
        text: `Saved ${res.count} setting${res.count === 1 ? "" : "s"}.`,
      });
      setDirtyValues({});
      await fetchParameters();
    } catch (err: any) {
      setToastMessage({
        type: "error",
        text: toFriendlyError(err, "We couldn't save these settings right now. Please try again."),
      });
    } finally {
      setSaving(false);
    }
  };

  const executeSeed = async (profile: "RETAIL" | "DISTRIBUTOR") => {
    setSeeding(true);
    try {
      const res = await smritiSystemParameterService.seedProfile(profile, false);
      const msg = res.seeded_count > 0
        ? `Seeded ${res.seeded_count} ${res.profile} parameters.`
        : `All 828 ${res.profile} parameters are already initialized.`;
      setToastMessage({
        type: "success",
        text: msg,
      });
      await fetchParameters();
    } catch (err: any) {
      setToastMessage({
        type: "error",
        text: toFriendlyError(err, "We couldn't apply default settings right now. Please try again."),
      });
    } finally {
      setSeeding(false);
    }
  };

  const handleSeed = (profile: "RETAIL" | "DISTRIBUTOR") => {
    setConfirmSeedProfile(profile);
  };

  if (!isOpen && !inline) return null;

  return (
    <div
      className={
        inline
          ? "w-full max-w-none flex flex-col flex-1 h-full min-h-0 bg-[#F5F7FA] dark:bg-slate-900 overflow-hidden"
          : "fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-3 overflow-hidden animate-fadeIn"
      }
    >
      <div
        className={
          inline
            ? "flex flex-col w-full max-w-none flex-1 min-h-0 bg-white dark:bg-slate-900 overflow-hidden text-slate-900 dark:text-slate-100"
            : "flex flex-col w-full max-w-none h-[94vh] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-2xl shadow-2xl overflow-hidden text-slate-900 dark:text-slate-100"
        }
      >
        
        {/* Top Header */}
        <header className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-[#0B2D6B] text-white">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-white/10 border border-white/20 rounded-xl text-amber-300">
              <Sliders className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-bold text-white tracking-wide">
                  System Parameters Studio
                </h2>
                <span className="px-2.5 py-0.5 text-xs font-semibold rounded-md bg-white/15 text-slate-100 border border-white/20">
                  Enterprise Retail Matrix
                </span>
                <span className="px-2.5 py-0.5 text-xs font-semibold rounded-md bg-emerald-500/20 text-emerald-200 border border-emerald-400/30">
                  5-Tier Governed
                </span>
              </div>
              <p className="text-xs text-slate-200">
                Configure 828 architectural system switches, profile variances, and hardware terminal overrides
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {/* Seed Profile Buttons */}
            <div className="flex items-center gap-1.5 bg-white/10 p-1 rounded-xl border border-white/20">
              <button
                onClick={() => handleSeed("RETAIL")}
                disabled={seeding}
                className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-white/10 hover:bg-white/20 text-white border border-white/15 transition-all flex items-center gap-1.5 cursor-pointer"
                title="Seed POS Retail Defaults"
              >
                <Store className="w-3.5 h-3.5" />
                Seed Retail (POS)
              </button>
              <button
                onClick={() => handleSeed("DISTRIBUTOR")}
                disabled={seeding}
                className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-white/10 hover:bg-white/20 text-white border border-white/15 transition-all flex items-center gap-1.5 cursor-pointer"
                title="Seed Distributor Defaults"
              >
                <Layers className="w-3.5 h-3.5" />
                Seed Distributor
              </button>
            </div>

            {/* Batch Save Button */}
            {Object.keys(dirtyValues).length > 0 && (
              <button
                onClick={handleSaveBatch}
                disabled={saving}
                className="px-4 py-2 text-xs font-bold rounded-xl bg-[#F16906] hover:bg-[#d95b00] text-white shadow-lg flex items-center gap-2 transition-all cursor-pointer"
              >
                <Save className="w-4 h-4" />
                Save {Object.keys(dirtyValues).length} Changes
              </button>
            )}

            <button
              onClick={() => setShowBillingHelp(prev => !prev)}
              type="button"
              data-testid="sysparam-help-toggle"
              className={`px-3 py-1.5 text-xs font-semibold rounded-xl border transition-all flex items-center gap-1.5 cursor-pointer ${
                showBillingHelp
                  ? "bg-white text-[#0B2D6B] border-white"
                  : "bg-white/10 text-white border-white/20 hover:bg-white/20"
              }`}
              title="Open Billing & Stock Parameter Guide"
            >
              <HelpCircle className="w-3.5 h-3.5" />
              <span>Help Guide</span>
            </button>

            {onClose && !inline && (
              <button
                onClick={onClose}
                className="p-2 text-slate-200 hover:text-white hover:bg-white/15 rounded-xl transition-all cursor-pointer"
                aria-label="Close System Parameters Modal"
              >
                ✕
              </button>
            )}
          </div>
        </header>

        {/* Action Toolbar (Shared FilterBar with '/' focus) */}
        <div className="px-6 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/50">
          <FilterBar
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            searchPlaceholder="Search across all 828 parameters by code or description..."
            enableSlashShortcut={true}
            className="border-0 bg-transparent p-0 shadow-none"
            rightSlot={
              <div className="flex items-center gap-3">
                <div className="flex items-center gap-2">
                  <span className="text-xs text-slate-500 dark:text-slate-400">Mutability:</span>
                  <select
                    value={mutabilityFilter}
                    onChange={(e) => setMutabilityFilter(e.target.value)}
                    className="px-2.5 py-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-200 focus:outline-none focus:border-[#0B2D6B] shadow-2xs"
                  >
                    <option value="ALL">All Mutabilities</option>
                    <option value="Variable">Variable (Editable)</option>
                    <option value="One Time">One Time</option>
                    <option value="Installation">Installation</option>
                    <option value="Fixed">Fixed (Locked)</option>
                    <option value="Hidden">Hidden</option>
                  </select>
                </div>

                <div className="flex items-center gap-2">
                  <span className="text-xs text-slate-500 dark:text-slate-400">Profile:</span>
                  <select
                    value={profileFilter}
                    onChange={(e) => setProfileFilter(e.target.value)}
                    className="px-2.5 py-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-200 focus:outline-none focus:border-[#0B2D6B] shadow-2xs"
                  >
                    <option value="ALL">All Profiles</option>
                    <option value="RETAIL">Retail Only</option>
                    <option value="DISTRIBUTOR">Distributor Only</option>
                    <option value="COMMON">Common</option>
                  </select>
                </div>

                <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-200 cursor-pointer select-none shadow-2xs hover:border-[#0B2D6B]">
                  <input
                    type="checkbox"
                    checked={modifiedOnly}
                    onChange={(e) => setModifiedOnly(e.target.checked)}
                    className="rounded border-slate-300 text-[#0B2D6B] focus:ring-[#0B2D6B]"
                  />
                  <span>Modified Only</span>
                </label>

                <button
                  onClick={fetchParameters}
                  disabled={loading}
                  className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-all cursor-pointer"
                  title="Refresh Parameters"
                >
                  <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
                </button>
              </div>
            }
          />
        </div>

        {/* Toast Alert */}
        {toastMessage && (
          <div
            className={`flex items-center justify-between px-6 py-2.5 text-xs ${
              toastMessage.type === "success"
                ? "bg-emerald-950/80 border-b border-emerald-800/80 text-emerald-200"
                : "bg-rose-950/80 border-b border-rose-800/80 text-rose-200"
            }`}
          >
            <div className="flex items-center gap-2">
              {toastMessage.type === "success" ? (
                <CheckCircle className="w-4 h-4 text-emerald-400" />
              ) : (
                <AlertCircle className="w-4 h-4 text-rose-400" />
              )}
              <span>{toastMessage.text}</span>
            </div>
            <button
              onClick={() => setToastMessage(null)}
              className="text-xs hover:underline ml-4 text-slate-300"
            >
              Dismiss
            </button>
          </div>
        )}

        {showBillingHelp && (
          <div
            data-testid="sysparam-help-panel"
            className="px-6 py-3 border-b border-indigo-200 dark:border-indigo-900/60 bg-indigo-50/70 dark:bg-indigo-950/30 text-xs space-y-2"
          >
            <div className="flex items-center justify-between">
              <span className="font-bold text-indigo-900 dark:text-indigo-200">
                Billing &amp; Negative Stock Parameter Reference (Category 11. Billing)
              </span>
              <button
                type="button"
                onClick={() => setShowBillingHelp(false)}
                className="text-indigo-700 dark:text-indigo-300 hover:underline font-semibold"
              >
                Close Guide
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2 text-[11px] text-slate-700 dark:text-slate-300">
              <div className="rounded-lg bg-white/80 dark:bg-slate-900/70 border border-indigo-100 dark:border-indigo-900/60 p-2">
                <strong>ItemStockCheckInBill &amp; StockOutActionInBill:</strong> Check stock when ON. Mode 1 allows negative billing with warning; Mode 2 blocks at item entry; Mode 3 allows staging but blocks Save.
              </div>
              <div className="rounded-lg bg-white/80 dark:bg-slate-900/70 border border-indigo-100 dark:border-indigo-900/60 p-2">
                <strong>ClubDupInBill / AllowRateAlterInBill / ApplyLSQinBill:</strong> Control merging duplicate SKU scans, locking vs unlocking Rate input, and enforcing item LSQ multiples.
              </div>
              <div className="rounded-lg bg-white/80 dark:bg-slate-900/70 border border-indigo-100 dark:border-indigo-900/60 p-2">
                <strong>Salesman &amp; DefaultPayModeInBilling:</strong> Configure Bill/Item salesperson pickers, mandatory checks (SMSelectionCompulsary), and default tender on Settlement open.
              </div>
            </div>
          </div>
        )}

        {/* Main Body */}
        <div className="flex flex-1 overflow-hidden">
          
          {/* Left Category Sidebar */}
          {!searchQuery.trim() && (
            <aside className="w-72 border-r border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 flex flex-col overflow-y-auto">
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800/80 text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider flex items-center gap-2">
                <FolderTree className="w-3.5 h-3.5 text-indigo-400" />
                Parameter Categories ({categories.length})
              </div>
              <nav className="p-2 space-y-1">
                {categories.map((cat) => {
                  const isSelected = selectedCategory === cat.code;
                  return (
                    <button
                      key={cat.code}
                      onClick={() => setSelectedCategory(cat.code)}
                      className={`w-full text-left px-3 py-2 rounded-xl text-xs flex items-center justify-between transition-all ${
                        isSelected
                          ? "bg-indigo-600 text-white font-medium shadow-md shadow-indigo-900/40"
                          : "text-slate-700 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-100"
                      }`}
                    >
                      <span className="truncate mr-2">{cat.code}</span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-mono ${
                          isSelected ? "bg-white/20 text-white" : "bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400"
                        }`}
                      >
                        {cat.count}
                      </span>
                    </button>
                  );
                })}
              </nav>
            </aside>
          )}

          {/* Right Parameters List */}
          <main className="flex-1 overflow-y-auto p-6 bg-slate-50/40 dark:bg-slate-900/30">
            {loading ? (
              <div className="flex flex-col items-center justify-center h-64 text-slate-400">
                <RefreshCw className="w-8 h-8 animate-spin mb-3 text-indigo-400" />
                <p className="text-sm">Loading governed system parameters...</p>
              </div>
            ) : filteredParameters.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-64 text-slate-400">
                <AlertCircle className="w-8 h-8 mb-3 text-amber-400" />
                <p className="text-sm font-medium">No parameters found</p>
                <p className="text-xs text-slate-500 mt-1">
                  Try adjusting your search query or mutability filter.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-slate-800">
                  <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    Showing {filteredParameters.length} parameters
                    {searchQuery.trim()
                      ? ` matching "${searchQuery}"`
                      : modifiedOnly
                      ? " modified from defaults"
                      : ` in ${selectedCategory}`}
                  </span>
                  <div className="flex items-center gap-4 text-xs text-slate-400 dark:text-slate-500">
                    <span className="flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-emerald-500"></span> Variable (Editable)
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-purple-500"></span> Installation
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-amber-500"></span> One Time
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-slate-400 dark:bg-slate-600"></span> Fixed (Locked)
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3">
                  {filteredParameters.map((param) => {
                    const isDirty = dirtyValues.hasOwnProperty(param.param_code);
                    const currentValue = isDirty ? dirtyValues[param.param_code] : param.effective_value;
                    const isLocked = param.is_locked || param.mutability === "Fixed";
                    const isCustomized = isParameterModifiedFromDefault(param, currentValue);
                    const selectOptions = param.data_type !== "Boolean" ? resolveParameterOptions(param) : null;

                    return (
                      <div
                        key={param.id || param.param_code}
                        className={`p-4 rounded-xl border transition-all ${
                          isDirty
                            ? "bg-indigo-950/30 border-indigo-500/50 shadow-md shadow-indigo-900/20"
                            : "bg-white dark:bg-slate-950/60 border-slate-200 dark:border-slate-800/80 hover:border-slate-300 dark:hover:border-slate-700 shadow-sm"
                        }`}
                      >
                        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                          {/* Parameter Meta */}
                          <div className="flex-1">
                            <div className="flex items-center gap-2.5 flex-wrap">
                              <span className="font-mono text-sm font-bold text-slate-900 dark:text-slate-100 tracking-tight">
                                {param.param_code}
                              </span>

                              {/* Mutability Badge */}
                              <span
                                className={`px-2 py-0.5 text-[11px] font-medium rounded-full border ${
                                  param.mutability === "Fixed"
                                    ? "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700"
                                    : param.mutability === "Installation"
                                    ? "bg-purple-50 dark:bg-purple-900/30 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-700/50"
                                    : param.mutability === "One Time"
                                    ? "bg-amber-50 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-700/50"
                                    : param.mutability === "Hidden"
                                    ? "bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-800"
                                    : "bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-700/50"
                                }`}
                              >
                                {param.mutability}
                              </span>

                              {/* Profile Badge */}
                              {param.profile_type !== "COMMON" && (
                                <span
                                  className={`px-2 py-0.5 text-[11px] font-medium rounded-full border ${
                                    param.profile_type === "RETAIL"
                                      ? "bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-700/50"
                                      : "bg-purple-50 dark:bg-purple-900/30 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-700/50"
                                  }`}
                                >
                                  {param.profile_type}
                                </span>
                              )}

                              {/* Data Type */}
                              <span className="px-1.5 py-0.5 text-[10px] font-mono text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-900 rounded">
                                {param.data_type}
                              </span>

                              {/* Modified from Default Badge */}
                              {isCustomized && (
                                <span
                                  className="px-2 py-0.5 text-[11px] font-medium rounded-full border bg-amber-50 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-700/50"
                                  title={
                                    param.default_value !== null && param.default_value !== undefined
                                      ? `Default: ${param.default_value}`
                                      : undefined
                                  }
                                >
                                  Modified
                                </span>
                              )}

                              {/* Locked Indicator */}
                              {isLocked && (
                                <span className="flex items-center gap-1 text-[11px] text-amber-500 dark:text-amber-400/80">
                                  <Lock className="w-3 h-3" /> Locked
                                </span>
                              )}
                            </div>

                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                              {param.description || "System Parameter"}
                            </p>
                          </div>

                          {/* Interactive Value Input */}
                          <div className="flex items-center gap-3">
                            {param.data_type === "Boolean" ? (
                              <button
                                type="button"
                                disabled={isLocked}
                                onClick={() => handleValueChange(param.param_code, !currentValue)}
                                className={`relative inline-flex h-6 w-12 items-center rounded-full transition-colors ${
                                  isLocked ? "opacity-50 cursor-not-allowed" : "cursor-pointer"
                                } ${currentValue ? "bg-indigo-600" : "bg-slate-300 dark:bg-slate-800"}`}
                              >
                                <span
                                  className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                                    currentValue ? "translate-x-7" : "translate-x-1"
                                  }`}
                                />
                              </button>
                            ) : selectOptions ? (
                              <select
                                disabled={isLocked}
                                aria-label={param.param_code}
                                value={
                                  param.data_type === "Integer"
                                    ? Number(currentValue ?? selectOptions[0].value)
                                    : String(currentValue ?? selectOptions[0].value)
                                }
                                onChange={(e) =>
                                  handleValueChange(
                                    param.param_code,
                                    param.data_type === "Integer"
                                      ? parseInt(e.target.value, 10)
                                      : e.target.value
                                  )
                                }
                                className={`w-64 px-3 py-1.5 text-xs bg-white dark:bg-slate-900 border rounded-xl font-medium text-slate-900 dark:text-slate-100 shadow-sm ${
                                  isLocked
                                    ? "opacity-50 cursor-not-allowed border-slate-200 dark:border-slate-800"
                                    : "border-slate-300 dark:border-slate-700 focus:border-indigo-500"
                                }`}
                              >
                                {selectOptions.map((opt) => {
                                  const optLabel = String(opt.label).startsWith(`${opt.value} —`)
                                    ? opt.label
                                    : `${opt.value} — ${opt.label}`;
                                  return (
                                    <option key={String(opt.value)} value={opt.value}>
                                      {optLabel}
                                    </option>
                                  );
                                })}
                              </select>
                            ) : param.data_type === "Integer" ? (
                              <input
                                type="number"
                                disabled={isLocked}
                                value={currentValue ?? 0}
                                onChange={(e) =>
                                  handleValueChange(param.param_code, parseInt(e.target.value) || 0)
                                }
                                className={`w-36 px-3 py-1.5 text-xs bg-white dark:bg-slate-900 border rounded-xl font-mono text-slate-900 dark:text-slate-100 shadow-sm ${
                                  isLocked
                                    ? "opacity-50 cursor-not-allowed border-slate-200 dark:border-slate-800"
                                    : "border-slate-300 dark:border-slate-700 focus:border-indigo-500"
                                }`}
                              />
                            ) : param.data_type === "Decimal" ? (
                              <input
                                type="number"
                                step="0.01"
                                disabled={isLocked}
                                value={currentValue ?? 0.0}
                                onChange={(e) =>
                                  handleValueChange(param.param_code, parseFloat(e.target.value) || 0.0)
                                }
                                className={`w-36 px-3 py-1.5 text-xs bg-white dark:bg-slate-900 border rounded-xl font-mono text-slate-900 dark:text-slate-100 shadow-sm ${
                                  isLocked
                                    ? "opacity-50 cursor-not-allowed border-slate-200 dark:border-slate-800"
                                    : "border-slate-300 dark:border-slate-700 focus:border-indigo-500"
                                }`}
                              />
                            ) : param.data_type === "Date" ? (
                              <input
                                type="date"
                                disabled={isLocked}
                                value={currentValue ? String(currentValue).slice(0, 10) : ""}
                                onChange={(e) =>
                                  handleValueChange(param.param_code, e.target.value)
                                }
                                className={`w-40 px-3 py-1.5 text-xs bg-white dark:bg-slate-900 border rounded-xl font-mono text-slate-900 dark:text-slate-100 shadow-sm ${
                                  isLocked
                                    ? "opacity-50 cursor-not-allowed border-slate-200 dark:border-slate-800"
                                    : "border-slate-300 dark:border-slate-700 focus:border-indigo-500"
                                }`}
                              />
                            ) : (
                              <input
                                type="text"
                                disabled={isLocked}
                                value={currentValue ?? ""}
                                onChange={(e) =>
                                  handleValueChange(param.param_code, e.target.value)
                                }
                                className={`w-64 px-3 py-1.5 text-xs bg-white dark:bg-slate-900 border rounded-xl font-mono text-slate-900 dark:text-slate-100 shadow-sm ${
                                  isLocked
                                    ? "opacity-50 cursor-not-allowed border-slate-200 dark:border-slate-800"
                                    : "border-slate-300 dark:border-slate-700 focus:border-indigo-500"
                                }`}
                              />
                            )}

                            {isDirty && (
                              <span className="w-2 h-2 rounded-full bg-indigo-400 animate-pulse" title="Pending Save" />
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </main>
        </div>

        {/* Footer */}
        <footer className="flex items-center justify-between px-6 py-2.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-950/70 text-xs text-slate-500 dark:text-slate-400 shrink-0">
          <div className="flex items-center gap-4">
            <span>Total Loaded: <strong className="text-slate-800 dark:text-slate-200">{parameters.length}</strong> parameters</span>
            <span>Pending Modifications: <strong className="text-[#0B2D6B] dark:text-indigo-300">{Object.keys(dirtyValues).length}</strong></span>
          </div>

          <div className="flex items-center gap-3">
            {Object.keys(dirtyValues).length > 0 && (
              <button
                onClick={() => setDirtyValues({})}
                className="px-3 py-1.5 rounded-lg text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-800 transition-all"
              >
                Discard Pending
              </button>
            )}
            {!inline && onClose && (
              <button
                onClick={onClose}
                className="px-4 py-1.5 rounded-xl bg-slate-200 hover:bg-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition-all font-medium"
              >
                Close
              </button>
            )}
          </div>
        </footer>

      </div>
      <ConfirmDialog
        isOpen={confirmSeedProfile !== null}
        title="Initialize System Parameters"
        message={`Initialize all 828 system parameters with ${confirmSeedProfile ?? ""} blueprint profile? Existing custom values will be preserved.`}
        confirmLabel="Initialize Profile"
        variant="warning"
        onConfirm={() => {
          const profile = confirmSeedProfile;
          setConfirmSeedProfile(null);
          if (profile) void executeSeed(profile);
        }}
        onCancel={() => setConfirmSeedProfile(null)}
      />
    </div>
  );
};
