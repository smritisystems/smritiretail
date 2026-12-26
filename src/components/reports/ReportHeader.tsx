/**
 * Project      : SMRITI Retail OS
 * Repository   : SMRITIRetailNX
 * Organization : AITDL NETWORKS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 6.99.35
 * Created      : 2026-12-26
 * Modified     : 2026-12-26
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Centralized Single-Row Report Header (48-52px enforced)
 */

import React, { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Calendar,
  ChevronDown,
  Clock,
  Code,
  Database,
  Download,
  FileBarChart,
  FileSpreadsheet,
  Hash,
  Info,
  Mail,
  MessageCircle,
  MoreVertical,
  Play,
  Printer,
  RefreshCw,
  Search,
  Share2,
  SlidersHorizontal,
  Store,
  TableProperties,
  X,
} from "lucide-react";
import { recordAuditAction } from "../../lib/apiFetchV1";
import { useLocationUiConfig } from "../../utils/locationPreferences";
import { getSmritiReportSpec, SMRITI_REPORT_SPECS } from "./smritiReportRegistry";

export interface ReportCriteriaState {
  viewMode: "detail" | "summary";
  stockFilter: "all" | "positive" | "zero" | "negative";
  valuationBasis: "cost" | "selling";
  includeVoid: boolean;
  warehouseId: string;
  warehouseIds?: string[];
  categories?: string[];
  brands?: string[];
  paymentModes?: string[];
  statuses?: string[];
  displayLayout?: "kpi_and_grid" | "grid_only";
}

export interface ActiveFilterBadge {
  key: string;
  dimension:
    | "date"
    | "warehouse"
    | "category"
    | "brand"
    | "paymentMode"
    | "status"
    | "granularity"
    | "stockFilter"
    | "valuationBasis"
    | "includeVoid"
    | "displayLayout";
  value: string;
  label: string;
}

export interface ReportHeaderProps {
  reportId: string;
  title: string;
  subtitle?: string;
  reportCode?: string;
  menuPath?: string;
  onBackToHub: () => void;
  breadcrumbs?: Array<{ title: string; level: number; id: string; category?: string }>;
  drillLevel?: number;
  onBreadcrumbClick?: (index: number) => void;
  onSwitchReport?: (reportId: string) => void;
  filters: { startDate: string; endDate: string; paymentMode?: string; [k: string]: any };
  setFilters: React.Dispatch<React.SetStateAction<any>>;
  activeDatePreset?: "today" | "yesterday" | "week" | "month" | "all" | "custom";
  setDatePreset?: (p: "today" | "yesterday" | "week" | "month" | "all") => void;
  setActiveDatePreset?: (p: "today" | "yesterday" | "week" | "month" | "all" | "custom") => void;
  activeStoreName?: string;
  availableWarehouses?: Array<{ id: string; code?: string; name: string }>;
  criteriaState?: ReportCriteriaState;
  setCriteriaState?: React.Dispatch<React.SetStateAction<ReportCriteriaState>>;
  activeFilterCount: number;
  searchQuery?: string;
  onSearchChange?: (q: string) => void;
  searchPlaceholder?: string;
  loadingReports: boolean;
  onRunReport: () => void;
  onOpenParameterModal?: () => void;
  onOpenBuilder?: () => void;
  onTriggerExport: (format: string) => void;
  onOpenGoogleSheets: () => void;
  onOpenShareModal: (type: "Email" | "WhatsApp") => void;
  onOpenScheduleModal: () => void;
  showTechnicalDetails: boolean;
  onToggleTechnicalDetails: () => void;
  showNotification: (type: "success" | "error" | "info", text: string) => void;
  extraSecondaryActions?: React.ReactNode;
}

const PRESET_LABELS: Record<"today" | "yesterday" | "week" | "month" | "all" | "custom", string> = {
  today: "Today",
  yesterday: "Yesterday",
  week: "Last 7 Days",
  month: "This Month",
  all: "FY 2026-27",
  custom: "Custom",
};

export const ReportHeader: React.FC<ReportHeaderProps> = ({
  reportId,
  title,
  subtitle,
  reportCode,
  menuPath,
  onBackToHub,
  breadcrumbs = [],
  drillLevel = 0,
  onBreadcrumbClick,
  onSwitchReport,
  filters,
  setFilters,
  activeDatePreset = "all",
  setDatePreset,
  setActiveDatePreset,
  activeStoreName = "Main Store",
  availableWarehouses = [],
  criteriaState,
  setCriteriaState,
  activeFilterCount,
  searchQuery,
  onSearchChange,
  searchPlaceholder = "Filter rows... ( / )",
  loadingReports,
  onRunReport,
  onOpenParameterModal,
  onOpenBuilder,
  onTriggerExport,
  onOpenGoogleSheets,
  onOpenShareModal,
  onOpenScheduleModal,
  showTechnicalDetails,
  onToggleTechnicalDetails,
  showNotification,
  extraSecondaryActions,
}) => {
  const locationUi = useLocationUiConfig();
  const caption = locationUi.locationCaption || "Godown";
  const reportSpec = getSmritiReportSpec(reportId);
  const siblingReports = reportSpec
    ? Object.values(SMRITI_REPORT_SPECS).filter((s) => s.reportGroup === reportSpec.reportGroup)
    : [];

  const [openMenu, setOpenMenu] = useState<"info" | "period" | "filters" | "export" | "more" | null>(null);
  const headerRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (headerRef.current && !headerRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  // Support `/` shortcut to focus report row search cleanly (per SEUIP-v1.0)
  useEffect(() => {
    if (!onSearchChange) return;
    const handleKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT");
      if (e.key === "/" && !inInput && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [onSearchChange]);

  const effectiveSubtitle = subtitle || reportSpec?.description || "Live PostgreSQL register with totals and export";
  const effectiveMenuPath = menuPath || reportSpec?.menuPath;
  const effectiveCode = reportCode || reportId;
  const periodLabel = PRESET_LABELS[activeDatePreset] || "Period";

  return (
    <div
      ref={headerRef}
      id="smriti-report-header"
      className="relative z-30 bg-white border border-slate-200/90 rounded-xl px-3 shadow-xs min-h-[52px] flex items-center justify-between gap-2 flex-wrap xl:flex-nowrap whitespace-nowrap"
    >
      {/* LEFT SLOT: Hub Back, Drill-Back (only when drilled), Truncated Title + ⓘ Tooltip, Switcher */}
      <div className="flex items-center gap-2 min-w-0 flex-1">
        <button
          id="report-viewer-back-to-hub-btn"
          type="button"
          onClick={onBackToHub}
          className="shrink-0 h-8 px-2.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[#0B2D6B] text-xs font-bold inline-flex items-center gap-1 transition-colors cursor-pointer"
          title="Return to Reporting Center Hub"
        >
          <ArrowLeft size={13} />
          <span>Hub</span>
        </button>

        {drillLevel > 0 && breadcrumbs.length > 1 && onBreadcrumbClick && (
          <button
            type="button"
            onClick={() => onBreadcrumbClick(breadcrumbs.length - 2)}
            className="shrink-0 h-7 px-2 rounded-md bg-blue-50 text-blue-700 border border-blue-200 text-[11px] font-semibold inline-flex items-center gap-1 hover:bg-blue-100 cursor-pointer"
            title="Step back one drill level"
          >
            <ArrowLeft size={11} />
            <span className="max-w-[120px] truncate">{breadcrumbs[breadcrumbs.length - 2]?.title}</span>
          </button>
        )}

        <div className="flex items-center gap-1.5 min-w-0">
          <h2 className="text-sm font-bold text-slate-900 truncate min-w-0" title={title}>
            {title}
          </h2>
          <span className="hidden sm:inline-block shrink-0 text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200">
            #{effectiveCode}
          </span>

          {/* ⓘ Info Tooltip Popover (subtitle & menuPath live here, never inline) */}
          <div className="relative shrink-0">
            <button
              type="button"
              aria-label="Report details"
              onClick={() => setOpenMenu((m) => (m === "info" ? null : "info"))}
              className="w-6 h-6 rounded-full flex items-center justify-center text-slate-400 hover:text-[#0B2D6B] hover:bg-slate-100 transition-colors cursor-pointer"
            >
              <Info size={14} />
            </button>
            {openMenu === "info" && (
              <div className="absolute left-0 top-full mt-2 w-80 bg-white border border-slate-200 rounded-xl shadow-2xl p-3.5 z-50 whitespace-normal text-left space-y-1.5">
                {effectiveMenuPath && (
                  <div className="text-[10px] font-mono font-bold uppercase px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 inline-block">
                    {effectiveMenuPath}
                  </div>
                )}
                <div className="text-xs font-bold text-slate-900">
                  {title} <span className="font-mono text-slate-500 font-normal">#{effectiveCode}</span>
                </div>
                <p className="text-[11px] text-slate-600 leading-relaxed">{effectiveSubtitle}</p>
              </div>
            )}
          </div>
        </div>

        {onSwitchReport && siblingReports.length > 1 && (
          <select
            aria-label="Switch Report in Group"
            value={reportId}
            onChange={(e) => onSwitchReport(e.target.value)}
            className="hidden 2xl:block shrink-0 h-8 max-w-[190px] px-2 rounded-lg border border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-700 focus:outline-none focus:border-[#0B2D6B] cursor-pointer truncate"
          >
            {siblingReports.map((s) => (
              <option key={s.reportId} value={s.reportId}>
                {s.title}
              </option>
            ))}
          </select>
        )}
      </div>

      {/* CENTER + RIGHT SLOT: Date Pill, Quick Search, Filters(N) Popover, Run(F8), Export ▾, More ▾ */}
      <div className="flex items-center gap-1.5 shrink-0">
        {/* Compact Period Popover */}
        {(!reportSpec || reportSpec.criteria.supportsDateRange) && (
          <div className="relative shrink-0">
            <button
              id="report-header-period-btn"
              type="button"
              onClick={() => setOpenMenu((m) => (m === "period" ? null : "period"))}
              className="h-8 px-2.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              title={`${filters.startDate} to ${filters.endDate}`}
            >
              <Calendar size={13} className="text-[#0B2D6B] shrink-0" />
              <span>{periodLabel}</span>
              <span className="hidden md:inline font-mono text-[10px] text-slate-500">
                ({filters.startDate?.slice(5)}–{filters.endDate?.slice(5)})
              </span>
              <ChevronDown size={12} className="text-slate-400" />
            </button>

            {openMenu === "period" && (
              <div className="absolute right-0 top-full mt-2 w-72 bg-white border border-slate-200 rounded-xl shadow-2xl p-3 z-50 whitespace-normal space-y-3">
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Reporting Period
                </div>
                {setDatePreset && (
                  <div className="grid grid-cols-3 gap-1.5">
                    {(["today", "yesterday", "week", "month", "all"] as const).map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => {
                          setDatePreset(preset);
                          setOpenMenu(null);
                        }}
                        className={`px-2 py-1.5 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                          activeDatePreset === preset
                            ? "bg-[#0B2D6B] text-white border-[#0B2D6B]"
                            : "bg-slate-50 text-slate-700 border-slate-200 hover:border-blue-400"
                        }`}
                      >
                        {PRESET_LABELS[preset]}
                      </button>
                    ))}
                  </div>
                )}
                <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100">
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-500 mb-1">From</label>
                    <input
                      type="date"
                      aria-label="From Date"
                      value={filters.startDate}
                      onChange={(e) => {
                        setActiveDatePreset?.("custom");
                        setFilters({ ...filters, startDate: e.target.value });
                      }}
                      className="w-full px-2 py-1 border border-slate-200 rounded-lg text-[11px] font-mono text-slate-800"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-500 mb-1">To</label>
                    <input
                      type="date"
                      aria-label="To Date"
                      value={filters.endDate}
                      onChange={(e) => {
                        setActiveDatePreset?.("custom");
                        setFilters({ ...filters, endDate: e.target.value });
                      }}
                      className="w-full px-2 py-1 border border-slate-200 rounded-lg text-[11px] font-mono text-slate-800"
                    />
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Compact Row Search Input (supports `/` key) */}
        {onSearchChange && (
          <div className="relative hidden md:block shrink-0 w-44">
            <Search size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery || ""}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder={searchPlaceholder}
              className="w-full h-8 pl-7 pr-6 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:border-[#0B2D6B]"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="Clear table filter"
                onClick={() => onSearchChange("")}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X size={12} />
              </button>
            )}
          </div>
        )}

        {/* Filters (N) Popover Button */}
        <div className="relative shrink-0">
          <button
            id="report-modify-filters-btn"
            type="button"
            onClick={() => setOpenMenu((m) => (m === "filters" ? null : "filters"))}
            className={`h-8 px-2.5 rounded-lg border text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
              activeFilterCount > 0 || openMenu === "filters"
                ? "bg-blue-50 border-blue-300 text-[#0B2D6B]"
                : "bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100"
            }`}
            title="Filter by Branch/Godown, Report By, Valuation Basis, Tender, Status & More"
          >
            <SlidersHorizontal size={13} />
            <span>Filters</span>
            {activeFilterCount > 0 && (
              <span className="px-1.5 py-0.2 rounded-full bg-[#0B2D6B] text-white text-[10px] font-mono">
                {activeFilterCount}
              </span>
            )}
          </button>

          {openMenu === "filters" && (
            <div className="absolute right-0 top-full mt-2 w-80 bg-white border border-slate-200 rounded-xl shadow-2xl p-3.5 z-50 whitespace-normal space-y-3 text-xs">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                  Report Criteria
                </span>
                {onOpenParameterModal && (
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenu(null);
                      onOpenParameterModal();
                    }}
                    className="text-[11px] font-bold text-[#0B2D6B] hover:underline cursor-pointer"
                  >
                    Multi-Select Modal...
                  </button>
                )}
              </div>

              {/* Store / Godown */}
              <div>
                <label className="text-[11px] font-semibold text-slate-500 flex items-center gap-1 mb-1">
                  <Store size={12} className="text-[#0B2D6B]" />
                  <span>{locationUi.locationApplicable ? `Store / ${caption}` : "Branch Scope"}</span>
                </label>
                {locationUi.locationApplicable ? (
                  <select
                    value={criteriaState?.warehouseId || "ALL"}
                    onChange={(e) => {
                      const val = e.target.value;
                      setCriteriaState?.((prev) => ({
                        ...prev,
                        warehouseId: val,
                        warehouseIds: val === "ALL" ? [] : [val],
                      }));
                    }}
                    className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs font-semibold text-slate-800 bg-slate-50"
                  >
                    <option value="ALL">All {caption}s</option>
                    {availableWarehouses.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name} {w.code ? `(${w.code})` : ""}
                      </option>
                    ))}
                  </select>
                ) : (
                  <div className="px-2.5 py-1.5 border border-slate-200 rounded-lg bg-slate-50 text-xs font-semibold text-slate-700">
                    {activeStoreName}
                  </div>
                )}
              </div>

              {/* Report By + Display Layout */}
              {criteriaState && setCriteriaState && (
                <>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <span className="block text-[11px] font-semibold text-slate-500 mb-1">Report By</span>
                      <div className="inline-flex w-full rounded-lg border border-slate-200 bg-slate-50 p-0.5">
                        <button
                          type="button"
                          onClick={() => setCriteriaState((p) => ({ ...p, viewMode: "detail" }))}
                          className={`flex-1 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                            criteriaState.viewMode === "detail" ? "bg-white text-[#0B2D6B] shadow-2xs" : "text-slate-500"
                          }`}
                        >
                          Detailed
                        </button>
                        <button
                          type="button"
                          onClick={() => setCriteriaState((p) => ({ ...p, viewMode: "summary" }))}
                          className={`flex-1 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                            criteriaState.viewMode === "summary" ? "bg-white text-[#0B2D6B] shadow-2xs" : "text-slate-500"
                          }`}
                        >
                          Summary
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-500 mb-1">Tender</label>
                      <select
                        value={filters.paymentMode || "All"}
                        onChange={(e) => {
                          const val = e.target.value;
                          setFilters({ ...filters, paymentMode: val });
                          setCriteriaState((p) => ({
                            ...p,
                            paymentModes: val === "All" ? [] : [val],
                          }));
                        }}
                        className="w-full px-2 py-1.5 border border-slate-200 rounded-lg text-xs font-semibold text-slate-800 bg-slate-50"
                      >
                        <option value="All">All Tenders</option>
                        <option value="CASH">Cash Only</option>
                        <option value="UPI">UPI / QR</option>
                        <option value="CARD">Card</option>
                        <option value="CREDIT">Credit</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-500 mb-1">Stock</label>
                      <select
                        value={criteriaState.stockFilter}
                        onChange={(e) =>
                          setCriteriaState((p) => ({
                            ...p,
                            stockFilter: e.target.value as ReportCriteriaState["stockFilter"],
                          }))
                        }
                        className="w-full px-2 py-1.5 border border-slate-200 rounded-lg text-xs font-semibold text-slate-800 bg-slate-50"
                      >
                        <option value="all">All Items</option>
                        <option value="positive">Positive Stock (&gt; 0)</option>
                        <option value="zero">Zero Balance (= 0)</option>
                        <option value="negative">Negative Balance (&lt; 0)</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-500 mb-1">Value Based</label>
                      <select
                        value={criteriaState.valuationBasis}
                        onChange={(e) =>
                          setCriteriaState((p) => ({
                            ...p,
                            valuationBasis: e.target.value as "cost" | "selling",
                          }))
                        }
                        className="w-full px-2 py-1.5 border border-slate-200 rounded-lg text-xs font-semibold text-slate-800 bg-slate-50"
                      >
                        <option value="cost">By Cost Price</option>
                        <option value="selling">By Selling Price</option>
                      </select>
                    </div>
                  </div>

                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer pt-1">
                    <input
                      type="checkbox"
                      checked={criteriaState.includeVoid}
                      onChange={(e) => setCriteriaState((p) => ({ ...p, includeVoid: e.target.checked }))}
                      className="rounded border-slate-300"
                    />
                    <span>Include Void / Cancelled</span>
                  </label>
                </>
              )}
            </div>
          )}
        </div>

        {/* Primary Action: View / Run (F8) */}
        <button
          id="report-viewer-run-f8-btn"
          type="button"
          onClick={onRunReport}
          disabled={loadingReports}
          className="shrink-0 h-8 px-3 bg-[#F16906] hover:bg-[#d95b00] text-white rounded-lg text-xs font-bold inline-flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer disabled:opacity-50"
          title="View / Refresh live data from PostgreSQL (F8)"
        >
          {loadingReports ? <RefreshCw size={13} className="animate-spin" /> : <Play size={12} />}
          <span>{loadingReports ? "Loading..." : "View / Run (F8)"}</span>
        </button>

        {/* Export ▾ Dropdown */}
        <div className="relative shrink-0">
          <button
            type="button"
            onClick={() => setOpenMenu((m) => (m === "export" ? null : "export"))}
            className="h-8 px-2.5 bg-slate-50 border border-slate-200 hover:bg-slate-100 text-slate-700 rounded-lg text-xs font-bold inline-flex items-center gap-1 transition-colors cursor-pointer"
          >
            <Download size={13} className="text-[#0B2D6B]" />
            <span>Export</span>
            <ChevronDown size={12} />
          </button>
          {openMenu === "export" && (
            <div className="absolute right-0 top-full mt-1.5 w-44 bg-white border border-slate-200 rounded-xl shadow-2xl py-1 z-50 text-xs">
              <button
                type="button"
                onClick={() => {
                  setOpenMenu(null);
                  onTriggerExport("XLSX");
                }}
                className="w-full text-left px-3.5 py-2 hover:bg-slate-50 text-slate-700 flex items-center gap-2 cursor-pointer"
              >
                <TableProperties size={13} className="text-emerald-600" /> Excel (.xlsx)
              </button>
              <button
                type="button"
                onClick={() => {
                  setOpenMenu(null);
                  onTriggerExport("PDF");
                }}
                className="w-full text-left px-3.5 py-2 hover:bg-slate-50 text-slate-700 flex items-center gap-2 cursor-pointer"
              >
                <FileBarChart size={13} className="text-rose-600" /> PDF Document
              </button>
              <button
                type="button"
                onClick={() => {
                  setOpenMenu(null);
                  onTriggerExport("CSV");
                }}
                className="w-full text-left px-3.5 py-2 hover:bg-slate-50 text-slate-700 flex items-center gap-2 cursor-pointer"
              >
                <Hash size={13} className="text-blue-600" /> CSV Format
              </button>
              <button
                type="button"
                onClick={() => {
                  setOpenMenu(null);
                  onTriggerExport("JSON");
                }}
                className="w-full text-left px-3.5 py-2 hover:bg-slate-50 text-slate-700 flex items-center gap-2 cursor-pointer"
              >
                <Database size={13} className="text-amber-600" /> JSON Object
              </button>
            </div>
          )}
        </div>

        {/* More ▾ Overflow Menu (Customize, Share, Schedule, Google Sheets, Print, Technical Details) */}
        <div className="relative shrink-0">
          <button
            id="report-header-more-btn"
            type="button"
            onClick={() => setOpenMenu((m) => (m === "more" ? null : "more"))}
            className="h-8 px-2.5 bg-slate-50 border border-slate-200 hover:bg-slate-100 text-slate-700 rounded-lg text-xs font-bold inline-flex items-center gap-1 transition-colors cursor-pointer"
            title="More actions: Customize, Share, Schedule, Google Sheets, Print, Technical Details"
          >
            <MoreVertical size={13} />
            <span className="hidden sm:inline">More</span>
            <ChevronDown size={11} />
          </button>

          {openMenu === "more" && (
            <div className="absolute right-0 top-full mt-1.5 w-52 bg-white border border-slate-200 rounded-xl shadow-2xl py-1.5 z-50 text-xs divide-y divide-slate-100">
              <div className="py-1">
                {onOpenParameterModal && (
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenu(null);
                      onOpenParameterModal();
                    }}
                    className="w-full text-left px-3.5 py-2 hover:bg-slate-50 text-slate-700 flex items-center gap-2 cursor-pointer font-medium"
                  >
                    <SlidersHorizontal size={13} className="text-blue-600" /> Parameter Dialog...
                  </button>
                )}
                {onOpenBuilder && (
                  <button
                    id="report-viewer-customize-builder-btn"
                    type="button"
                    onClick={() => {
                      setOpenMenu(null);
                      onOpenBuilder();
                    }}
                    className="w-full text-left px-3.5 py-2 hover:bg-slate-50 text-slate-700 flex items-center gap-2 cursor-pointer"
                  >
                    <SlidersHorizontal size={13} className="text-[#0B2D6B]" /> Customize in Builder
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setOpenMenu(null);
                    onOpenGoogleSheets();
                  }}
                  className="w-full text-left px-3.5 py-2 hover:bg-slate-50 text-slate-700 flex items-center gap-2 cursor-pointer"
                >
                  <FileSpreadsheet size={13} className="text-emerald-600" /> Open in Google Sheets
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOpenMenu(null);
                    recordAuditAction("PRINT", "reports", effectiveCode, `Report printed: ${title}`);
                    window.print();
                    showNotification("success", "Print view prepared for current report.");
                  }}
                  className="w-full text-left px-3.5 py-2 hover:bg-slate-50 text-slate-700 flex items-center gap-2 cursor-pointer"
                >
                  <Printer size={13} className="text-slate-600" /> Print Report
                </button>
              </div>

              <div className="py-1">
                <button
                  type="button"
                  onClick={() => {
                    setOpenMenu(null);
                    onOpenShareModal("Email");
                  }}
                  className="w-full text-left px-3.5 py-2 hover:bg-slate-50 text-slate-700 flex items-center gap-2 cursor-pointer"
                >
                  <Mail size={13} className="text-blue-500" /> Share via Email
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOpenMenu(null);
                    onOpenShareModal("WhatsApp");
                  }}
                  className="w-full text-left px-3.5 py-2 hover:bg-slate-50 text-slate-700 flex items-center gap-2 cursor-pointer"
                >
                  <MessageCircle size={13} className="text-emerald-500" /> Share via WhatsApp
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOpenMenu(null);
                    onOpenScheduleModal();
                  }}
                  className="w-full text-left px-3.5 py-2 hover:bg-slate-50 text-slate-700 flex items-center gap-2 cursor-pointer"
                >
                  <Clock size={13} className="text-amber-500" /> Schedule Delivery
                </button>
              </div>

              <div className="py-1">
                <button
                  type="button"
                  onClick={() => {
                    setOpenMenu(null);
                    onToggleTechnicalDetails();
                  }}
                  className="w-full text-left px-3.5 py-2 hover:bg-slate-50 text-slate-700 flex items-center gap-2 cursor-pointer"
                >
                  <Code size={13} className="text-indigo-500" />
                  <span>{showTechnicalDetails ? "Hide Technical Details" : "Technical Details"}</span>
                </button>
                {extraSecondaryActions}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
