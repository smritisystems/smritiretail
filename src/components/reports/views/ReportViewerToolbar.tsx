/**
 * Project      : SMRITI Retail OS
 * Repository   : SMRITIRetailNX
 * Organization : AITDL NETWORKS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 6.99.33
 * Created      : 2026-07-10
 * Modified     : 2026-12-14
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: MOD-11 Viewer Action Toolbar & Filters
 * @SmritiCapability({ entity: "report", capability: "report.prepared_service", role: "ADAPTER", canonicalOwner: "src/components/ReportDesignerTab.tsx" })
 */

import React from "react";
import { motion } from "motion/react";
import {
  MessageCircle, Mail, Printer, FileBarChart, Clock, Download, Database,
  ChevronDown, Share2, TableProperties, Hash, RefreshCw, ArrowLeft, Code,
  Terminal, FileSpreadsheet, SlidersHorizontal, Calendar, Store, Play,
} from "lucide-react";
import { recordAuditAction } from "../../../lib/apiFetchV1";
import { useLocationUiConfig } from "../../../utils/locationPreferences";
import { getSmritiReportSpec, SMRITI_REPORT_SPECS } from "../smritiReportRegistry";

export interface ReportCriteriaState {
  viewMode: "detail" | "summary";
  stockFilter: "all" | "positive" | "zero" | "negative";
  valuationBasis: "cost" | "selling";
  includeVoid: boolean;
  warehouseId: string;
}

export interface ReportViewerToolbarProps {
  selectedReport: any;
  setSelectedReport: (r: any | null) => void;
  setActiveView: (v: "bi_center" | "designer" | "viewer") => void;
  setShowFullCatalogTable: (v: boolean) => void;
  setReportRefreshKey: React.Dispatch<React.SetStateAction<number>>;
  loadingReports: boolean;
  handleTriggerExport: (format: string) => void;
  handleOpenInGoogleSheets: () => void;
  setShareType: (t: "Email" | "WhatsApp") => void;
  setShowShareModal: (v: boolean) => void;
  setShowScheduleModal: (v: boolean) => void;
  showTechnicalDetails: boolean;
  setShowTechnicalDetails: (v: boolean) => void;
  breadcrumbs: any[];
  handleBreadcrumbClick: (index: number) => void;
  drillLevel: number;
  drillFilter: string;
  genericReportData: any;
  filters: any;
  setFilters: React.Dispatch<React.SetStateAction<any>>;
  activeDatePreset?: "today" | "yesterday" | "week" | "month" | "all" | "custom";
  setDatePreset?: (p: "today" | "yesterday" | "week" | "month" | "all") => void;
  setActiveDatePreset?: (p: "today" | "yesterday" | "week" | "month" | "all" | "custom") => void;
  activeStoreName?: string;
  availableWarehouses?: Array<{ id: string; code?: string; name: string }>;
  criteriaState?: ReportCriteriaState;
  setCriteriaState?: React.Dispatch<React.SetStateAction<ReportCriteriaState>>;
  onSwitchReport?: (reportId: string) => void;
  showNotification: (type: "success" | "error" | "info", text: string) => void;
}

export const ReportViewerToolbar: React.FC<ReportViewerToolbarProps> = ({
  selectedReport,
  setSelectedReport,
  setActiveView,
  setShowFullCatalogTable,
  setReportRefreshKey,
  loadingReports,
  handleTriggerExport,
  handleOpenInGoogleSheets,
  setShareType,
  setShowShareModal,
  setShowScheduleModal,
  showTechnicalDetails,
  setShowTechnicalDetails,
  breadcrumbs,
  handleBreadcrumbClick,
  drillLevel,
  drillFilter,
  genericReportData,
  filters,
  setFilters,
  activeDatePreset = "all",
  setDatePreset,
  setActiveDatePreset,
  activeStoreName = "Main Store",
  availableWarehouses = [],
  criteriaState,
  setCriteriaState,
  onSwitchReport,
  showNotification,
}) => {
  const locationUi = useLocationUiConfig();
  const caption = locationUi.locationCaption || "Godown";
  const reportSpec = getSmritiReportSpec(selectedReport?.id);
  const siblingReports = reportSpec
    ? Object.values(SMRITI_REPORT_SPECS).filter((s) => s.reportGroup === reportSpec.reportGroup)
    : [];

  return (
    <>
          {/* Enhanced Action Toolbar */}
          <div className="bg-theme-surface-1 border border-theme-divider rounded-2xl p-4 shadow-xs flex flex-wrap items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-3 flex-wrap">
              <button
                id="report-viewer-back-to-hub-btn"
                onClick={() => {
                  setSelectedReport(null);
                  setActiveView("bi_center");
                  setShowFullCatalogTable(false);
                }}
                className="flex items-center gap-1.5 px-3.5 py-2 border border-blue-200 text-blue-700 hover:bg-blue-50 bg-white rounded-xl text-xs font-bold transition-all shadow-xs cursor-pointer"
                title="Return to Reporting Center Hub"
              >
                <ArrowLeft size={14} />
                <span>Back to Hub</span>
              </button>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  {reportSpec?.menuPath && (
                    <span className="text-[10px] font-mono font-bold uppercase px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200">
                      {reportSpec.menuPath}
                    </span>
                  )}
                  <h3 className="text-sm font-bold text-theme-body">
                    {selectedReport.title}
                  </h3>
                  <span className="text-[10px] font-mono text-theme-muted">#{selectedReport.id}</span>
                </div>
                <p className="text-[11px] text-theme-muted mt-0.5">
                  {reportSpec?.description || selectedReport?.description || "Live transactional register with totals & export"}
                </p>
              </div>
              {onSwitchReport && siblingReports.length > 1 && (
                <select
                  aria-label="Switch Report in Group"
                  value={selectedReport.id}
                  onChange={(e) => onSwitchReport(e.target.value)}
                  className="ml-1 px-2.5 py-1.5 rounded-lg border border-theme-divider bg-theme-surface-2 text-xs font-semibold text-theme-body focus:outline-none focus:border-blue-500 cursor-pointer"
                >
                  {siblingReports.map((s) => (
                    <option key={s.reportId} value={s.reportId}>
                      {s.title}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {/* Universal Controls */}
            <div className="flex flex-wrap items-center gap-2">

              <button
                type="button"
                id="report-viewer-run-f8-btn"
                onClick={() => setReportRefreshKey((key) => key + 1)}
                disabled={loadingReports}
                className="px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                title="View / Refresh live data from PostgreSQL (F8)"
              >
                {loadingReports ? <RefreshCw size={13} className="animate-spin" /> : <Play size={13} />}
                <span>{loadingReports ? "Loading..." : "View / Run (F8)"}</span>
              </button>

              {/* Customize in Report Builder Button */}
              <button
                type="button"
                id="report-viewer-customize-builder-btn"
                onClick={() => {
                  setActiveView("designer");
                  showNotification("info", `Opened ${selectedReport.title} in SMRITI Report Builder.`);
                }}
                className="px-3 py-2 bg-theme-surface-2 border border-theme-divider hover:border-blue-500/30 text-theme-body rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                title="Customize columns, layout, and filters in Report Builder"
              >
                <SlidersHorizontal size={13} className="text-blue-500" />
                Customize in Builder
              </button>

              {/* Export Dropdown menu */}
              <div className="relative group">
                <button className="px-3 py-2 bg-theme-surface-2 border border-theme-divider hover:border-blue-500/30 text-theme-body rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors">
                  <Download size={13} className="text-blue-400" /> Export <ChevronDown size={12} />
                </button>
                <div className="absolute right-0 top-full mt-1.5 w-40 bg-theme-surface-1 border border-theme-divider rounded-xl shadow-2xl py-1 z-40 hidden group-hover:block hover:block font-sans text-xs">
                  <button onClick={() => handleTriggerExport("XLSX")} className="w-full text-left px-3.5 py-2 hover:bg-theme-surface-2 text-theme-body flex items-center gap-2">
                    <TableProperties size={13} className="text-emerald-500" /> Excel Spreadsheet
                  </button>
                  <button onClick={() => handleTriggerExport("PDF")} className="w-full text-left px-3.5 py-2 hover:bg-theme-surface-2 text-theme-body flex items-center gap-2">
                    <FileBarChart size={13} className="text-rose-500" /> PDF Document
                  </button>
                  <button onClick={() => handleTriggerExport("CSV")} className="w-full text-left px-3.5 py-2 hover:bg-theme-surface-2 text-theme-body flex items-center gap-2">
                    <Hash size={13} className="text-blue-500" /> CSV Format
                  </button>
                  <button onClick={() => handleTriggerExport("JSON")} className="w-full text-left px-3.5 py-2 hover:bg-theme-surface-2 text-theme-body flex items-center gap-2">
                    <Database size={13} className="text-amber-500" /> JSON Object
                  </button>
                </div>
              </div>

              {/* Share Menu */}
              <div className="relative group">
                <button className="px-3 py-2 bg-theme-surface-2 border border-theme-divider hover:border-blue-500/30 text-theme-body rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors">
                  <Share2 size={13} className="text-violet-400" /> Share <ChevronDown size={12} />
                </button>
                <div className="absolute right-0 top-full mt-1.5 w-44 bg-theme-surface-1 border border-theme-divider rounded-xl shadow-2xl py-1 z-40 hidden group-hover:block hover:block font-sans text-xs">
                  <button
                    onClick={() => {
                      setShareType("Email");
                      setShowShareModal(true);
                    }}
                    className="w-full text-left px-3.5 py-2 hover:bg-theme-surface-2 text-theme-body flex items-center gap-2"
                  >
                    <Mail size={13} className="text-blue-400" /> Email Attachment
                  </button>
                  <button
                    onClick={() => {
                      setShareType("WhatsApp");
                      setShowShareModal(true);
                    }}
                    className="w-full text-left px-3.5 py-2 hover:bg-theme-surface-2 text-theme-body flex items-center gap-2"
                  >
                    <MessageCircle size={13} className="text-emerald-400" /> WhatsApp Direct Link
                  </button>
                </div>
              </div>

              {/* Automated Scheduler Button */}
              <button
                onClick={() => setShowScheduleModal(true)}
                className="px-3 py-2 bg-theme-surface-2 border border-theme-divider hover:border-blue-500/30 text-theme-body rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors"
              >
                <Clock size={13} className="text-amber-400" /> Schedule Delivery
              </button>

              {/* Technical Details Toggle */}
              <button
                onClick={() => setShowTechnicalDetails(!showTechnicalDetails)}
                className={`px-3 py-2 border rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors ${
                  showTechnicalDetails
                    ? "bg-blue-600/20 border-blue-500/50 text-blue-400"
                    : "bg-theme-surface-2 border-theme-divider hover:border-blue-500/30 text-theme-body"
                }`}
                title="Toggle technical parameters and API metadata"
              >
                <Code size={13} className="text-indigo-400" /> Technical Details
              </button>

              {/* Google Sheets Live Web Integration */}
              <button
                onClick={handleOpenInGoogleSheets}
                className="px-3 py-2 bg-emerald-600/10 hover:bg-emerald-600/20 border border-emerald-500/30 text-emerald-400 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                title="Open active report in Google Sheets (sheets.new)"
              >
                <FileSpreadsheet size={13} className="text-emerald-400" />
                <span>Google Sheets</span>
              </button>

              {/* Print Engine */}
              <button
                onClick={() => {
                  recordAuditAction("PRINT", "reports", selectedReport?.id || "RPT-GEN", `Report printed: ${selectedReport?.title || "Standard Report"}`);
                  window.print();
                  showNotification("success", "SMRITI print compiler dispatched. Readying thermal layout spool.");
                }}
                className="px-3 py-2 bg-theme-surface-2 border border-theme-divider hover:border-blue-500/30 text-theme-body rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Printer size={13} className="text-theme-muted" /> Print
              </button>
            </div>
          </div>

          {/* Drill-Down Path / Breadcrumb Indicator */}
          <div className="bg-theme-surface-2 border border-theme-divider rounded-xl px-4 py-2.5 flex items-center gap-2 text-xs overflow-x-auto whitespace-nowrap scrollbar-none shrink-0 shadow-md">
            <span className="font-mono text-[10px] tracking-wider text-theme-muted uppercase font-bold flex items-center gap-1">
              <Database size={11} className="text-indigo-400" /> Drill path:
            </span>
            <div className="flex items-center gap-1.5 font-sans">
              {breadcrumbs.map((bc, index) => {
                const isLast = index === breadcrumbs.length - 1;
                return (
                  <React.Fragment key={index}>
                    {index > 0 && <span className="text-theme-muted font-bold">/</span>}
                    <button
                      onClick={() => handleBreadcrumbClick(index)}
                      className={`font-semibold hover:underline ${
                        isLast ? "text-blue-400 cursor-default" : "text-theme-body hover:text-blue-300"
                      }`}
                      disabled={isLast}
                    >
                      {bc.title}
                    </button>
                  </React.Fragment>
                );
              })}
            </div>
          </div>

          {/* Collapsible Technical Details Panel */}
          {showTechnicalDetails && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              className="bg-theme-surface-2/90 border border-theme-divider rounded-2xl p-4 shadow-inner text-xs font-mono space-y-2.5"
            >
              <div className="flex items-center justify-between border-b border-theme-divider/50 pb-2">
                <span className="text-blue-400 font-bold uppercase text-[10px] flex items-center gap-1.5">
                  <Terminal size={12} /> Execution Context & Metadata
                </span>
                <span className="text-theme-muted text-[10px]">
                  Generated: {genericReportData?.generated_at || new Date().toISOString()}
                </span>
              </div>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-[11px]">
                <div>
                  <span className="text-theme-muted block text-[9px] uppercase">Report Code</span>
                  <span className="text-theme-body font-bold">{selectedReport?.id || "N/A"}</span>
                </div>
                <div>
                  <span className="text-theme-muted block text-[9px] uppercase">Category / Format</span>
                  <span className="text-theme-body">{selectedReport?.category || "Standard"} / {selectedReport?.format || "Grid"}</span>
                </div>
                <div>
                  <span className="text-theme-muted block text-[9px] uppercase">Drill Level / Filter</span>
                  <span className="text-theme-body">L{drillLevel} ({drillFilter || "None"})</span>
                </div>
                <div>
                  <span className="text-theme-muted block text-[9px] uppercase">Rows Resolved</span>
                  <span className="text-emerald-400 font-bold">{genericReportData?.lines?.length ?? genericReportData?.rows?.length ?? 0} records</span>
                </div>
              </div>
            </motion.div>
          )}

          {/* SMRITI Retail OS Selection Criteria Bar */}
          <div className="bg-theme-surface-1 border border-theme-divider rounded-2xl p-4 shadow-xs space-y-3 shrink-0 text-xs">
            {/* Row 1: Date Presets & Location Scope */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              {(!reportSpec || reportSpec.criteria.supportsDateRange) ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-bold text-theme-muted uppercase flex items-center gap-1 mr-1">
                    <Calendar size={13} className="text-blue-600" /> Period:
                  </span>
                  {setDatePreset && (
                    <div className="inline-flex items-center gap-1 bg-theme-surface-2 p-0.5 rounded-lg border border-theme-divider">
                      {(["today", "yesterday", "week", "month", "all"] as const).map((preset) => {
                        const labels = {
                          today: "Today",
                          yesterday: "Yesterday",
                          week: "7 Days",
                          month: "This Month",
                          all: "FY 2026-27",
                        };
                        const active = activeDatePreset === preset;
                        return (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => setDatePreset(preset)}
                            className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                              active
                                ? "bg-blue-600 text-white shadow-2xs font-bold"
                                : "text-theme-muted hover:text-theme-body"
                            }`}
                          >
                            {labels[preset]}
                          </button>
                        );
                      })}
                    </div>
                  )}
                  <div className="flex items-center gap-1.5 ml-1">
                    <input
                      type="date"
                      aria-label="From Date"
                      value={filters.startDate}
                      onChange={(e) => {
                        setActiveDatePreset?.("custom");
                        setFilters({ ...filters, startDate: e.target.value });
                      }}
                      className="bg-theme-surface-2 border border-theme-divider rounded-lg px-2 py-1 text-theme-body font-mono text-[11px] focus:outline-none focus:border-blue-500"
                    />
                    <span className="text-theme-muted">to</span>
                    <input
                      type="date"
                      aria-label="To Date"
                      value={filters.endDate}
                      onChange={(e) => {
                        setActiveDatePreset?.("custom");
                        setFilters({ ...filters, endDate: e.target.value });
                      }}
                      className="bg-theme-surface-2 border border-theme-divider rounded-lg px-2 py-1 text-theme-body font-mono text-[11px] focus:outline-none focus:border-blue-500"
                    />
                  </div>
                </div>
              ) : (
                <div className="flex items-center gap-2 text-xs text-theme-muted font-mono">
                  <Calendar size={13} className="text-blue-600" />
                  <span>As on Current Business State ({new Date().toLocaleDateString("en-IN")})</span>
                </div>
              )}

              {/* Location / Godown Scope */}
              <div className="flex items-center gap-2">
                {locationUi.locationApplicable ? (
                  <label className="flex items-center gap-1.5 text-[11px] font-semibold text-theme-muted">
                    <Store size={13} className="text-blue-600" />
                    <span>{caption}:</span>
                    <select
                      value={criteriaState?.warehouseId || "ALL"}
                      onChange={(e) =>
                        setCriteriaState?.((prev) => ({ ...prev, warehouseId: e.target.value }))
                      }
                      className="bg-theme-surface-2 border border-theme-divider rounded-lg px-2.5 py-1 text-xs font-semibold text-theme-body focus:outline-none focus:border-blue-500 cursor-pointer"
                    >
                      <option value="ALL">All {caption}s</option>
                      {availableWarehouses.map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.name} {w.code ? `(${w.code})` : ""}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-theme-surface-2 border border-theme-divider text-[11px] font-semibold text-theme-body">
                    <Store size={12} className="text-blue-600" />
                    <span>{activeStoreName}</span>
                  </span>
                )}
              </div>
            </div>

            {/* Row 2: Dynamic SMRITI Retail OS Domain Options */}
            {(reportSpec?.criteria.supportsViewMode ||
              reportSpec?.criteria.supportsStockFilter ||
              reportSpec?.criteria.supportsValuationBasis ||
              reportSpec?.criteria.supportsIncludeVoid ||
              reportSpec?.criteria.supportsPaymentMode) &&
              criteriaState &&
              setCriteriaState && (
                <div className="flex flex-wrap items-center gap-4 pt-2.5 border-t border-theme-divider/60">
                  {reportSpec.criteria.supportsViewMode && (
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] font-bold text-theme-muted uppercase">Report By:</span>
                      <div className="inline-flex rounded-lg border border-theme-divider bg-theme-surface-2 p-0.5">
                        <button
                          type="button"
                          onClick={() => setCriteriaState((p) => ({ ...p, viewMode: "detail" }))}
                          className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                            criteriaState.viewMode === "detail"
                              ? "bg-theme-surface-1 text-blue-700 font-bold shadow-2xs"
                              : "text-theme-muted"
                          }`}
                        >
                          {reportSpec.criteria.viewModeLabels?.detail || "Detailed"}
                        </button>
                        <button
                          type="button"
                          onClick={() => setCriteriaState((p) => ({ ...p, viewMode: "summary" }))}
                          className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                            criteriaState.viewMode === "summary"
                              ? "bg-theme-surface-1 text-blue-700 font-bold shadow-2xs"
                              : "text-theme-muted"
                          }`}
                        >
                          {reportSpec.criteria.viewModeLabels?.summary || "Summary"}
                        </button>
                      </div>
                    </div>
                  )}

                  {reportSpec.criteria.supportsStockFilter && (
                    <label className="flex items-center gap-1.5 text-[11px] font-bold text-theme-muted uppercase">
                      <span>Stock:</span>
                      <select
                        value={criteriaState.stockFilter}
                        onChange={(e) =>
                          setCriteriaState((p) => ({
                            ...p,
                            stockFilter: e.target.value as ReportCriteriaState["stockFilter"],
                          }))
                        }
                        className="bg-theme-surface-2 border border-theme-divider rounded-lg px-2 py-1 text-xs font-semibold text-theme-body cursor-pointer"
                      >
                        <option value="all">All Items</option>
                        <option value="positive">Positive Stock (&gt; 0)</option>
                        <option value="zero">Zero Balance (= 0)</option>
                        <option value="negative">Negative Balance (&lt; 0)</option>
                      </select>
                    </label>
                  )}

                  {reportSpec.criteria.supportsValuationBasis && (
                    <label className="flex items-center gap-1.5 text-[11px] font-bold text-theme-muted uppercase">
                      <span>Value Based:</span>
                      <select
                        value={criteriaState.valuationBasis}
                        onChange={(e) =>
                          setCriteriaState((p) => ({
                            ...p,
                            valuationBasis: e.target.value as "cost" | "selling",
                          }))
                        }
                        className="bg-theme-surface-2 border border-theme-divider rounded-lg px-2 py-1 text-xs font-semibold text-theme-body cursor-pointer"
                      >
                        <option value="cost">By Cost Price</option>
                        <option value="selling">By Selling Price</option>
                      </select>
                    </label>
                  )}

                  {reportSpec.criteria.supportsPaymentMode && (
                    <label className="flex items-center gap-1.5 text-[11px] font-bold text-theme-muted uppercase">
                      <span>Tender:</span>
                      <select
                        value={filters.paymentMode}
                        onChange={(e) => setFilters({ ...filters, paymentMode: e.target.value })}
                        className="bg-theme-surface-2 border border-theme-divider rounded-lg px-2 py-1 text-xs font-semibold text-theme-body cursor-pointer"
                      >
                        <option value="All">All Tenders</option>
                        <option value="CASH">Cash Only</option>
                        <option value="UPI">UPI / QR</option>
                        <option value="CARD">Card</option>
                        <option value="CREDIT">Credit</option>
                      </select>
                    </label>
                  )}

                  {reportSpec.criteria.supportsIncludeVoid && (
                    <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-theme-body cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={criteriaState.includeVoid}
                        onChange={(e) =>
                          setCriteriaState((p) => ({ ...p, includeVoid: e.target.checked }))
                        }
                        className="rounded border-theme-divider"
                      />
                      <span>Include Void / Cancelled</span>
                    </label>
                  )}
                </div>
              )}
          </div>
    </>
  );
};
