/**
 * Project      : SMRITI Retail OS
 * Repository   : SMRITIRetailNX
 * Organization : AITDL NETWORKS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 6.99.34
 * Created      : 2026-12-26
 * Modified     : 2026-12-26
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Parameterized Retail Report Selection Dialog
 */

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Calendar,
  Check,
  ChevronDown,
  FileBarChart,
  LayoutGrid,
  ListChecks,
  RotateCcw,
  Search,
  SlidersHorizontal,
  TableProperties,
  X,
} from "lucide-react";
import { useLocationUiConfig } from "../../../utils/locationPreferences";

export type ReportDatePresetOption = "today" | "yesterday" | "week" | "month" | "all" | "custom";
export type ReportDisplayLayout = "kpi_and_grid" | "grid_only";

export interface ReportFilterOption {
  value: string;
  label: string;
  meta?: string;
}

export interface ReportParameterPayload {
  granularity: "summary" | "detail";
  datePreset: ReportDatePresetOption;
  startDate: string;
  endDate: string;
  warehouseIds: string[];
  categories: string[];
  brands: string[];
  paymentModes: string[];
  statuses: string[];
  displayLayout: ReportDisplayLayout;
  stockFilter: "all" | "positive" | "zero" | "negative";
  valuationBasis: "cost" | "selling";
  includeVoid: boolean;
}

export interface ReportParameterModalProps {
  isOpen: boolean;
  reportId: string;
  reportTitle: string;
  reportCategory?: string;
  initialValues: ReportParameterPayload;
  defaultValues: ReportParameterPayload;
  warehouseOptions: ReportFilterOption[];
  categoryOptions: string[];
  brandOptions: string[];
  paymentModeOptions: string[];
  statusOptions: string[];
  onClose: () => void;
  onApply: (payload: ReportParameterPayload) => void;
}

interface SearchableMultiSelectProps {
  id: string;
  label: string;
  placeholder: string;
  options: ReportFilterOption[];
  selectedValues: string[];
  onChange: (next: string[]) => void;
}

const SearchableMultiSelectDropdown: React.FC<SearchableMultiSelectProps> = ({
  id,
  label,
  placeholder,
  options,
  selectedValues,
  onChange,
}) => {
  const [open, setOpen] = useState<boolean>(false);
  const [query, setQuery] = useState<string>("");
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [open]);

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (opt) =>
        opt.label.toLowerCase().includes(q) ||
        opt.value.toLowerCase().includes(q) ||
        (opt.meta && opt.meta.toLowerCase().includes(q))
    );
  }, [options, query]);

  const toggleValue = (val: string) => {
    if (selectedValues.includes(val)) {
      onChange(selectedValues.filter((v) => v !== val));
    } else {
      onChange([...selectedValues, val]);
    }
  };

  const summaryText =
    selectedValues.length === 0
      ? placeholder
      : selectedValues.length === 1
        ? options.find((o) => o.value === selectedValues[0])?.label || selectedValues[0]
        : `${selectedValues.length} selected`;

  return (
    <div ref={containerRef} className="relative">
      <div className="flex items-center justify-between mb-1">
        <label htmlFor={id} className="text-[11px] font-bold text-slate-600 uppercase tracking-wide">
          {label}
        </label>
        {selectedValues.length > 0 && (
          <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200">
            {selectedValues.length}
          </span>
        )}
      </div>

      <button
        id={id}
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className="w-full flex items-center justify-between gap-2 px-3 py-2 bg-white border border-slate-300 hover:border-blue-500 rounded-xl text-xs font-medium text-slate-800 transition-colors cursor-pointer text-left"
      >
        <span className={`truncate ${selectedValues.length === 0 ? "text-slate-400" : "text-slate-900 font-semibold"}`}>
          {summaryText}
        </span>
        <ChevronDown size={14} className={`text-slate-400 shrink-0 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <div className="absolute left-0 right-0 top-full mt-1.5 bg-white border border-slate-200 rounded-xl shadow-2xl z-50 overflow-hidden">
          <div className="p-2 border-b border-slate-100 space-y-2 bg-slate-50/70">
            <div className="relative">
              <Search size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={`Filter ${label.toLowerCase()}...`}
                className="w-full pl-7 pr-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:border-blue-500"
              />
            </div>
            <div className="flex items-center justify-between text-[11px] px-1">
              <button
                type="button"
                onClick={() => onChange(options.map((o) => o.value))}
                className="font-semibold text-blue-600 hover:text-blue-800 cursor-pointer"
              >
                Select All ({options.length})
              </button>
              <button
                type="button"
                onClick={() => onChange([])}
                className="font-semibold text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                Clear
              </button>
            </div>
          </div>

          <div className="max-h-44 overflow-y-auto divide-y divide-slate-100">
            {filteredOptions.length === 0 ? (
              <div className="px-3 py-4 text-center text-xs text-slate-400">
                No matching options
              </div>
            ) : (
              filteredOptions.map((opt) => {
                const checked = selectedValues.includes(opt.value);
                return (
                  <label
                    key={opt.value}
                    className={`flex items-center justify-between gap-2 px-3 py-2 text-xs cursor-pointer transition-colors ${
                      checked ? "bg-blue-50/70 text-blue-900 font-semibold" : "hover:bg-slate-50 text-slate-700"
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleValue(opt.value)}
                        className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                      />
                      <span className="truncate">{opt.label}</span>
                    </div>
                    {opt.meta && (
                      <span className="text-[10px] font-mono text-slate-400 shrink-0">{opt.meta}</span>
                    )}
                  </label>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export const ReportParameterModal: React.FC<ReportParameterModalProps> = ({
  isOpen,
  reportId,
  reportTitle,
  reportCategory = "Operational Report",
  initialValues,
  defaultValues,
  warehouseOptions,
  categoryOptions,
  brandOptions,
  paymentModeOptions,
  statusOptions,
  onClose,
  onApply,
}) => {
  const locationUi = useLocationUiConfig();
  const caption = locationUi.locationCaption || "Godown";
  const [draft, setDraft] = useState<ReportParameterPayload>(initialValues);

  useEffect(() => {
    if (isOpen) {
      setDraft(initialValues);
    }
  }, [isOpen, initialValues, reportId]);

  useEffect(() => {
    if (!isOpen) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", handleEsc);
    return () => window.removeEventListener("keydown", handleEsc);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const applyDatePreset = (preset: ReportDatePresetOption) => {
    const now = new Date();
    const todayStr = now.toISOString().split("T")[0];
    let start = draft.startDate;
    let end = draft.endDate;

    if (preset === "today") {
      start = todayStr;
      end = todayStr;
    } else if (preset === "yesterday") {
      const y = new Date(now);
      y.setDate(y.getDate() - 1);
      const yStr = y.toISOString().split("T")[0];
      start = yStr;
      end = yStr;
    } else if (preset === "week") {
      const w = new Date(now);
      w.setDate(w.getDate() - 6);
      start = w.toISOString().split("T")[0];
      end = todayStr;
    } else if (preset === "month") {
      start = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-01`;
      end = todayStr;
    } else if (preset === "all") {
      start = "2026-04-01";
      end = todayStr;
    }

    setDraft((prev) => ({
      ...prev,
      datePreset: preset,
      startDate: start,
      endDate: end,
    }));
  };

  const toOptions = (values: string[]): ReportFilterOption[] =>
    values.map((v) => ({ value: v, label: v }));

  return (
    <div
      id="report-parameter-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="report-parameter-modal-title"
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
    >
      <div className="w-full max-w-3xl bg-white border border-slate-200 rounded-2xl shadow-2xl overflow-hidden my-auto text-slate-900">
        {/* Header */}
        <div className="px-6 py-4 bg-slate-50 border-b border-slate-200 flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-600 text-white flex items-center justify-center shadow-xs shrink-0">
              <SlidersHorizontal size={18} />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 id="report-parameter-modal-title" className="text-base font-bold text-slate-900">
                  {reportTitle}
                </h2>
                <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200">
                  {reportId}
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                {reportCategory} • Select retail parameters before querying live PostgreSQL ledgers
              </p>
            </div>
          </div>

          <button
            id="report-parameter-modal-close-btn"
            type="button"
            onClick={onClose}
            aria-label="Close report parameters"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 transition-colors cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 space-y-5 max-h-[75vh] overflow-y-auto">
          {/* 1. Report Granularity (Single Select Radio Cards) */}
          <div className="space-y-2">
            <span className="text-[11px] font-bold text-slate-600 uppercase tracking-wide flex items-center gap-1.5">
              <ListChecks size={13} className="text-blue-600" />
              Report Granularity
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {(
                [
                  {
                    value: "summary" as const,
                    title: "Summary View",
                    desc: "Consolidated bill, product, or group rollups",
                  },
                  {
                    value: "detail" as const,
                    title: "Detailed Line-Item View",
                    desc: "Complete itemized invoice & movement rows",
                  },
                ]
              ).map((card) => {
                const active = draft.granularity === card.value;
                return (
                  <button
                    key={card.value}
                    type="button"
                    onClick={() => setDraft((p) => ({ ...p, granularity: card.value }))}
                    className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer flex items-start gap-3 ${
                      active
                        ? "border-blue-600 bg-blue-50/70 ring-1 ring-blue-600/30"
                        : "border-slate-200 hover:border-slate-300 bg-white"
                    }`}
                  >
                    <div
                      className={`mt-0.5 w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                        active ? "border-blue-600 bg-blue-600 text-white" : "border-slate-300 bg-white"
                      }`}
                    >
                      {active && <Check size={10} strokeWidth={3} />}
                    </div>
                    <div>
                      <div className={`text-xs font-bold ${active ? "text-blue-900" : "text-slate-800"}`}>
                        {card.title}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">{card.desc}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. Date Range Presets + Custom Synced Inputs */}
          <div className="space-y-2.5 p-4 rounded-xl bg-slate-50 border border-slate-200/80">
            <span className="text-[11px] font-bold text-slate-600 uppercase tracking-wide flex items-center gap-1.5">
              <Calendar size={13} className="text-blue-600" />
              Date Range
            </span>
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: "today", label: "Today" },
                  { id: "yesterday", label: "Yesterday" },
                  { id: "week", label: "Last 7 Days" },
                  { id: "month", label: "This Month" },
                  { id: "all", label: "FY 2026-27" },
                  { id: "custom", label: "Custom Range" },
                ] as const
              ).map((preset) => {
                const active = draft.datePreset === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => applyDatePreset(preset.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer border ${
                      active
                        ? "bg-blue-600 text-white border-blue-600 shadow-2xs"
                        : "bg-white text-slate-700 border-slate-200 hover:border-blue-400"
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div>
                <label htmlFor="param-start-date" className="block text-[11px] font-semibold text-slate-500 mb-1">
                  Start Date
                </label>
                <input
                  id="param-start-date"
                  type="date"
                  value={draft.startDate}
                  onChange={(e) =>
                    setDraft((p) => ({ ...p, datePreset: "custom", startDate: e.target.value }))
                  }
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-mono text-slate-800 focus:outline-none focus:border-blue-500"
                />
              </div>
              <div>
                <label htmlFor="param-end-date" className="block text-[11px] font-semibold text-slate-500 mb-1">
                  End Date
                </label>
                <input
                  id="param-end-date"
                  type="date"
                  value={draft.endDate}
                  onChange={(e) =>
                    setDraft((p) => ({ ...p, datePreset: "custom", endDate: e.target.value }))
                  }
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-mono text-slate-800 focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>
          </div>

          {/* 3. Multi-Select Retail Dimensions */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <SearchableMultiSelectDropdown
              id="param-warehouses-select"
              label={`Store / ${caption}`}
              placeholder={`All ${caption}s`}
              options={warehouseOptions}
              selectedValues={draft.warehouseIds}
              onChange={(warehouseIds) => setDraft((p) => ({ ...p, warehouseIds }))}
            />
            <SearchableMultiSelectDropdown
              id="param-categories-select"
              label="Category"
              placeholder="All Categories"
              options={toOptions(categoryOptions)}
              selectedValues={draft.categories}
              onChange={(categories) => setDraft((p) => ({ ...p, categories }))}
            />
            <SearchableMultiSelectDropdown
              id="param-brands-select"
              label="Brand"
              placeholder="All Brands"
              options={toOptions(brandOptions)}
              selectedValues={draft.brands}
              onChange={(brands) => setDraft((p) => ({ ...p, brands }))}
            />
            <SearchableMultiSelectDropdown
              id="param-payment-modes-select"
              label="Payment Mode"
              placeholder="All Tenders"
              options={toOptions(paymentModeOptions)}
              selectedValues={draft.paymentModes}
              onChange={(paymentModes) => setDraft((p) => ({ ...p, paymentModes }))}
            />
            <SearchableMultiSelectDropdown
              id="param-statuses-select"
              label="Invoice / Order Status"
              placeholder="All Statuses"
              options={toOptions(statusOptions)}
              selectedValues={draft.statuses}
              onChange={(statuses) => setDraft((p) => ({ ...p, statuses }))}
            />

            {/* Include Void & Valuation quick domain selector */}
            <div className="flex flex-col justify-end space-y-2">
              <div className="flex items-center gap-2">
                <label className="text-[11px] font-bold text-slate-600 uppercase tracking-wide">
                  Stock / Basis
                </label>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <select
                  aria-label="Stock Balance Filter"
                  value={draft.stockFilter}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      stockFilter: e.target.value as ReportParameterPayload["stockFilter"],
                    }))
                  }
                  className="px-2.5 py-2 bg-white border border-slate-300 rounded-xl text-xs font-medium text-slate-800 focus:outline-none focus:border-blue-500"
                >
                  <option value="all">Stock: All</option>
                  <option value="positive">Positive (&gt;0)</option>
                  <option value="zero">Zero (=0)</option>
                  <option value="negative">Negative (&lt;0)</option>
                </select>
                <select
                  aria-label="Valuation Basis"
                  value={draft.valuationBasis}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      valuationBasis: e.target.value as "cost" | "selling",
                    }))
                  }
                  className="px-2.5 py-2 bg-white border border-slate-300 rounded-xl text-xs font-medium text-slate-800 focus:outline-none focus:border-blue-500"
                >
                  <option value="cost">At Cost</option>
                  <option value="selling">At Selling</option>
                </select>
              </div>
            </div>
          </div>

          {/* 4. Display Layout Toggle & Include Void */}
          <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-slate-200">
            <div className="space-y-1.5">
              <span className="text-[11px] font-bold text-slate-600 uppercase tracking-wide block">
                Display Layout
              </span>
              <div className="inline-flex rounded-xl bg-slate-100 p-1 border border-slate-200">
                <button
                  type="button"
                  onClick={() => setDraft((p) => ({ ...p, displayLayout: "kpi_and_grid" }))}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
                    draft.displayLayout === "kpi_and_grid"
                      ? "bg-white text-blue-700 shadow-2xs font-bold"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <LayoutGrid size={13} />
                  KPI Summary Cards + Grid
                </button>
                <button
                  type="button"
                  onClick={() => setDraft((p) => ({ ...p, displayLayout: "grid_only" }))}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
                    draft.displayLayout === "grid_only"
                      ? "bg-white text-blue-700 shadow-2xs font-bold"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <TableProperties size={13} />
                  Grid Only
                </button>
              </div>
            </div>

            <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer select-none pt-4">
              <input
                type="checkbox"
                checked={draft.includeVoid}
                onChange={(e) => setDraft((p) => ({ ...p, includeVoid: e.target.checked }))}
                className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
              />
              <span>Include Void / Cancelled Documents</span>
            </label>
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-3">
          <button
            id="report-parameter-reset-btn"
            type="button"
            onClick={() => setDraft(defaultValues)}
            className="px-3.5 py-2 text-xs font-bold text-slate-600 hover:text-slate-900 hover:bg-slate-200/60 rounded-xl inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <RotateCcw size={13} />
            Reset to Defaults
          </button>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-bold text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              id="report-parameter-submit-btn"
              type="button"
              onClick={() => onApply(draft)}
              className="px-5 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-xl inline-flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer"
            >
              <FileBarChart size={14} />
              View Report
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
