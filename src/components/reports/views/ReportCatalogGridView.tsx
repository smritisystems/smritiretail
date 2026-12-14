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
 * Classification: MOD-11 Full Catalog & Studio View
 * @SmritiCapability({ entity: "report", capability: "report.prepared_service", role: "ADAPTER", canonicalOwner: "src/components/ReportDesignerTab.tsx" })
 */

import React from "react";
import {
  LayoutGrid, ShieldCheck, Clock, Search, Plus, Database, CheckSquare, Trash2,
  BarChart3, Calendar, RefreshCw, ShieldAlert, Play, Square, FileSpreadsheet,
  ArrowRight, TrendingUp, FileText, Receipt, Coins, Truck, Boxes, Store,
} from "lucide-react";
import { ReportStudioChartPanel } from "../ReportStudioChartPanel";
import { REPORT_BUSINESS_AREAS } from "../reportBusinessAreas";

export interface ReportCatalogGridViewProps {
  activeView: string;
  showFullCatalogTable: boolean;
  setSelectedReport: (r: any | null) => void;
  activeStudio: string;
  setActiveStudio: (s: string) => void;
  setActiveView: (v: "bi_center" | "designer" | "viewer") => void;
  onNavigateTab?: (tab: string) => void;
  activeRole: string;
  setActiveRole: (r: string) => void;
  activeDatePreset: string;
  setDatePreset: (p: "today" | "yesterday" | "week" | "month" | "all") => void;
  setActiveDatePreset: (p: "today" | "yesterday" | "week" | "month" | "all" | "custom") => void;
  filters: any;
  setFilters: React.Dispatch<React.SetStateAction<any>>;
  activeStoreName: string;
  availableBranches: any[];
  isLocationsManagementEnabled: boolean;
  selectedStoreScope: string;
  setSelectedStoreScope: (s: string) => void;
  searchQuery: string;
  setSearchQuery: (q: string) => void;
  loading: boolean;
  lastRefreshedAt: Date | null;
  fetchStudios: () => void;
  totalReportCount: number;
  currentStudioReports: any[];
  filteredReports: any[];
  activeSubcategoryCount: number;
  activeBusinessArea: any;
  purchaseStudioTotals: { totalOutstanding: number; totalOrders: number; totalReceived: number; chartData: any[] };
  schedules: any[];
  handleLaunchStandardReport: (type: "sales_register" | "cashier_summary" | "purchase_register" | "stock_on_hand") => void;
  runReport: (report: any) => void;
  canPerformAction: (action: string, reportId?: string) => boolean;
  handleDeleteSchedule: (id: string) => void;
  setShowBalanceSheetModal: (v: boolean) => void;
  setShowPLDashboardModal: (v: boolean) => void;
  setShowScheduleModal: (v: boolean) => void;
  showNotification: (type: "success" | "error" | "info", text: string) => void;
}

export const ReportCatalogGridView: React.FC<ReportCatalogGridViewProps> = ({
  activeView,
  showFullCatalogTable,
  setSelectedReport,
  activeStudio,
  setActiveStudio,
  setActiveView,
  onNavigateTab,
  activeRole,
  setActiveRole,
  activeDatePreset,
  setDatePreset,
  setActiveDatePreset,
  filters,
  setFilters,
  activeStoreName,
  availableBranches,
  isLocationsManagementEnabled,
  selectedStoreScope,
  setSelectedStoreScope,
  searchQuery,
  setSearchQuery,
  loading,
  lastRefreshedAt,
  fetchStudios,
  totalReportCount,
  currentStudioReports,
  filteredReports,
  activeSubcategoryCount,
  activeBusinessArea,
  purchaseStudioTotals,
  schedules,
  handleLaunchStandardReport,
  runReport,
  canPerformAction,
  handleDeleteSchedule,
  setShowBalanceSheetModal,
  setShowPLDashboardModal,
  setShowScheduleModal,
  showNotification,
}) => {
  return (
    <>
      {/* Header Controller Bar (Only in Catalog View) */}
      {activeView === "bi_center" && showFullCatalogTable && (
      <div className="bg-theme-surface-1 border border-theme-border rounded-xl p-4 flex flex-col md:flex-row items-start md:items-center justify-between gap-3 shadow-xs">
        <div>
          <div className="flex items-center space-x-2">
            <h2 className="text-lg font-bold text-theme-body tracking-tight">SMRITI BI &amp; Reporting Center</h2>
            <span className="bg-blue-50 text-blue-700 border border-blue-200 text-[10px] font-bold px-2 py-0.5 rounded font-mono uppercase">
              Studios v2.2
            </span>
          </div>
            <p className="text-xs text-theme-muted font-mono mt-0.5">
            Report Designer Studio / governed analytics workspace for live retail reporting, publishing, and distribution.
          </p>
        </div>

          <div className="flex items-center gap-2 self-stretch md:self-auto flex-wrap">
            {/* View Mode Segmented Switcher */}
            <div className="inline-flex rounded-lg border border-theme-border bg-theme-surface-2 p-0.5 text-xs font-semibold">
              <button
                type="button"
                id="report-tab-bi-catalog-btn"
                onClick={() => setActiveView("bi_center")}
                className={`px-3 py-1.5 rounded-md flex items-center gap-1.5 transition-colors cursor-pointer ${
                  activeView === "bi_center"
                    ? "bg-theme-surface-1 text-theme-primary shadow-xs font-bold"
                    : "text-theme-muted hover:text-theme-body"
                }`}
              >
                <LayoutGrid size={13} />
                <span>BI Catalog</span>
              </button>
              <button
                type="button"
                id="report-tab-report-builder-btn"
                onClick={() => setActiveView("designer")}
                className={`px-3 py-1.5 rounded-md flex items-center gap-1.5 transition-colors cursor-pointer ${
                  "bg-theme-surface-1 text-theme-primary shadow-xs font-bold"
                }`}
              >
                <FileText size={13} />
                <span>Report Builder</span>
              </button>
              <button
                type="button"
                id="report-tab-visual-reports-btn"
                onClick={() => {
                  if (onNavigateTab) {
                    onNavigateTab("visual-reports");
                  } else {
                    window.dispatchEvent(new CustomEvent("navigate-tab", { detail: { tab: "visual-reports" } }));
                  }
                }}
                className="px-3 py-1.5 rounded-md flex items-center gap-1.5 text-blue-600 hover:text-blue-700 hover:bg-blue-50/50 font-bold transition-colors cursor-pointer"
                title="Switch to Visual Reports Dashboard (Orders, Packing & Stock Flow)"
              >
                <BarChart3 size={13} className="text-blue-600" />
                <span>Visual Reports</span>
              </button>
            </div>

            <button
              type="button"
              id="reports-new-report-btn"
              onClick={() => {
                setActiveView("designer");
                showNotification("success", "SMRITI Report Builder opened for custom report design.");
              }}
              className="px-3 py-2 bg-theme-primary hover:bg-theme-primary-hover text-white rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
            >
              <Plus size={13} /> New Report
            </button>
            <button
              type="button"
              onClick={() => showNotification("success", "New dashboard workspace ready for configuration.")}
              className="px-3 py-2 bg-theme-surface-2 hover:bg-theme-surface-hover text-theme-body border border-theme-border rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <LayoutGrid size={13} /> New Dashboard
            </button>
            <button
              type="button"
              onClick={fetchStudios}
              disabled={loading}
              className="px-3 py-2 bg-theme-surface-2 hover:bg-theme-surface-hover text-theme-body border border-theme-border rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              title="Reload the complete report catalogue from the database"
            >
              <RefreshCw size={13} className={loading ? "animate-spin" : ""} /> Reports List
            </button>
            <button
              type="button"
              id="reports-balance-sheet-btn"
              onClick={() => setShowBalanceSheetModal(true)}
              className="px-3 py-2 bg-theme-surface-2 hover:bg-theme-surface-hover text-theme-body border border-theme-border rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
              title="Open Consolidated Multi-Branch Balance Sheet Report"
            >
              <FileSpreadsheet size={13} className="text-blue-600" />
              <span>Balance Sheet</span>
            </button>
            <button
              type="button"
              id="reports-pnl-dashboard-btn"
              onClick={() => setShowPLDashboardModal(true)}
              className="px-3 py-2 bg-theme-surface-2 hover:bg-theme-surface-hover text-theme-body border border-theme-border rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
              title="Inspect Branch Profit & Loss, COGS, Margins & Shrinkage"
            >
              <TrendingUp size={13} className="text-emerald-600" />
              <span>Branch P&amp;L</span>
            </button>
            <button
              type="button"
              id="reports-schedule-distribution-btn"
              onClick={() => setShowScheduleModal(true)}
              className="px-3 py-2 bg-theme-surface-2 hover:bg-theme-surface-hover text-theme-body border border-theme-border rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
              title="Automate Report Distribution via Cron & Dispatch Channels"
            >
              <Calendar size={13} className="text-purple-600" />
              <span>Schedule</span>
            </button>
            {lastRefreshedAt && (
              <span className="hidden xl:flex items-center gap-1 text-[10px] text-theme-muted font-mono whitespace-nowrap" title={lastRefreshedAt.toLocaleString()}>
                <Clock size={12} className="text-emerald-600" /> Live | {lastRefreshedAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
              </span>
            )}
          </div>

        {/* RBAC Role Swapper for Instant Interactive Testing */}
        <div className="flex items-center gap-2 self-stretch md:self-auto bg-theme-surface-2 border border-theme-border px-3 py-1.5 rounded-lg text-xs">
          <div className="flex items-center gap-1.5">
            <ShieldCheck className="text-emerald-600" size={14} />
            <span className="font-semibold text-theme-muted font-mono text-[11px]">Simulate Role:</span>
          </div>
          <select
            value={activeRole}
            onChange={(e) => {
              setActiveRole(e.target.value);
              setActiveView("bi_center");
              setSelectedReport(null);
              showNotification("success", `Active session mutated. Operating under role: ${e.target.value}`);
            }}
            className="bg-theme-surface-1 border border-theme-border rounded-md px-2 py-1 text-xs text-theme-body font-bold focus:outline-none focus:border-theme-primary cursor-pointer"
          >
            <option value="Store Manager">Store Manager (RBAC Level 3)</option>
            <option value="Cashier">Cashier (RBAC Level 1 - Rule 10 Active)</option>
            <option value="Report User">Report User (RBAC Level 2 - Read-Only/Print/Export)</option>
            <option value="CEO">CEO / Admin (RBAC Level 5)</option>
          </select>
        </div>
      </div>
      )}

      {activeView === "bi_center" && showFullCatalogTable && (
        <div className="bg-theme-surface-1 border border-theme-border rounded-xl px-4 py-3 shadow-xs flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-theme-body whitespace-nowrap mr-1">
              <Calendar size={14} className="text-theme-primary" />
              <span>Reporting Period</span>
            </div>
            {/* Quick 1-Click Presets */}
            <div className="flex items-center gap-1 bg-theme-surface-2 p-1 rounded-lg border border-theme-border text-xs font-semibold">
              <button
                type="button"
                onClick={() => setDatePreset("today")}
                className={`px-2.5 py-1 rounded-md transition-colors ${
                  activeDatePreset === "today"
                    ? "bg-theme-primary text-white font-bold shadow-xs"
                    : "text-theme-muted hover:text-theme-body"
                }`}
              >
                Today
              </button>
              <button
                type="button"
                onClick={() => setDatePreset("yesterday")}
                className={`px-2.5 py-1 rounded-md transition-colors ${
                  activeDatePreset === "yesterday"
                    ? "bg-theme-primary text-white font-bold shadow-xs"
                    : "text-theme-muted hover:text-theme-body"
                }`}
              >
                Yesterday
              </button>
              <button
                type="button"
                onClick={() => setDatePreset("week")}
                className={`px-2.5 py-1 rounded-md transition-colors ${
                  activeDatePreset === "week"
                    ? "bg-theme-primary text-white font-bold shadow-xs"
                    : "text-theme-muted hover:text-theme-body"
                }`}
              >
                This Week
              </button>
              <button
                type="button"
                onClick={() => setDatePreset("month")}
                className={`px-2.5 py-1 rounded-md transition-colors ${
                  activeDatePreset === "month"
                    ? "bg-theme-primary text-white font-bold shadow-xs"
                    : "text-theme-muted hover:text-theme-body"
                }`}
              >
                This Month
              </button>
              <button
                type="button"
                onClick={() => setDatePreset("all")}
                className={`px-2.5 py-1 rounded-md transition-colors ${
                  activeDatePreset === "all"
                    ? "bg-theme-primary text-white font-bold shadow-xs"
                    : "text-theme-muted hover:text-theme-body"
                }`}
              >
                FY 2026-27
              </button>
            </div>

            {/* Store Scope: Default Single Store vs Conditional Multi-Location Switcher */}
            {!isLocationsManagementEnabled ? (
              <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-theme-surface-2 border border-theme-border text-xs">
                <Store size={13} className="text-blue-500 shrink-0" />
                <span className="font-semibold text-theme-body truncate max-w-[140px]">{activeStoreName}</span>
                <span className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-emerald-500/10 text-emerald-600 border border-emerald-500/20 uppercase font-mono">
                  Single Store
                </span>
              </div>
            ) : (
              <div className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-theme-surface-2 border border-blue-500/40 text-xs">
                <Store size={13} className="text-blue-500 shrink-0" />
                <select
                  value={selectedStoreScope}
                  onChange={(e) => setSelectedStoreScope(e.target.value)}
                  className="bg-transparent text-theme-body font-bold text-xs focus:outline-none cursor-pointer"
                >
                  <option value="CURRENT_STORE">📍 {activeStoreName} (This Outlet)</option>
                  {availableBranches.map((b: any) => (
                    <option key={b.id} value={b.id}>🏢 {b.name} ({b.code})</option>
                  ))}
                  <option value="ALL_STORES_CONSOLIDATED">🌐 All Stores (Consolidated)</option>
                </select>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <label className="flex items-center gap-1.5 text-theme-muted">
              <span>From</span>
              <input
                type="date"
                value={filters.startDate}
                onChange={(e) => {
                  setActiveDatePreset("custom");
                  setFilters({ ...filters, startDate: e.target.value });
                }}
                className="bg-theme-surface-2 border border-theme-border rounded-lg px-2 py-1 text-theme-body focus:outline-none focus:border-theme-primary font-mono"
              />
            </label>
            <label className="flex items-center gap-1.5 text-theme-muted">
              <span>To</span>
              <input
                type="date"
                value={filters.endDate}
                onChange={(e) => {
                  setActiveDatePreset("custom");
                  setFilters({ ...filters, endDate: e.target.value });
                }}
                className="bg-theme-surface-2 border border-theme-border rounded-lg px-2 py-1 text-theme-body focus:outline-none focus:border-theme-primary font-mono"
              />
            </label>
            <button
              type="button"
              onClick={() => {
                setDatePreset("all");
                setFilters({
                  startDate: "2026-04-01",
                  endDate: new Date().toISOString().split("T")[0],
                  productGroup: "All",
                  paymentMode: "All",
                });
              }}
              className="px-2.5 py-1 text-theme-muted hover:text-theme-body border border-theme-border rounded-lg bg-theme-surface-2 hover:bg-theme-surface-hover font-semibold transition-colors cursor-pointer"
            >
              Reset
            </button>
          </div>
        </div>
      )}

      {/* Main View Manager */}
      {activeView === "bi_center" && showFullCatalogTable && (
        <div className="space-y-5">
            {loading ? (
              <div className="bg-theme-surface-1 border border-theme-border rounded-xl h-96 flex flex-col items-center justify-center text-center shadow-xs">
                <RefreshCw className="animate-spin text-theme-primary mb-3" size={28} />
                <p className="text-xs text-theme-muted font-mono">Retrieving active registry records...</p>
              </div>
            ) : (
              <>
                {/* 🌟 STANDARD DAILY RETAIL REPORTS HERO DASHBOARD */}
                <div className="bg-gradient-to-r from-theme-surface-1 via-theme-surface-2 to-theme-surface-1 border border-theme-border rounded-2xl p-5 shadow-xs space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-theme-divider pb-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="material-symbols-outlined text-theme-primary text-xl">star</span>
                        <h2 className="text-sm font-bold uppercase tracking-wider text-theme-body font-mono">
                          Standard Daily Retail Reports
                        </h2>
                        <span className="text-[9px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 border border-emerald-500/20 uppercase font-mono">
                          Core ERP
                        </span>
                      </div>
                      <p className="text-xs text-theme-muted mt-0.5">
                        Essential daily transaction registers used by retail store managers, cashiers, and accountants.
                      </p>
                    </div>
                    {/* Store Scope Badge in Hero Dashboard */}
                    <div className="flex items-center gap-2">
                      <div className="flex items-center gap-1.5 px-3 py-1 rounded-lg bg-theme-surface-1 border border-theme-border text-xs">
                        <Store size={14} className="text-blue-500 shrink-0" />
                        <span className="font-bold text-theme-body font-mono">{activeStoreName}</span>
                        {!isLocationsManagementEnabled ? (
                          <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-600 border border-emerald-500/20 uppercase font-mono">
                            Single Store Mode
                          </span>
                        ) : (
                          <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-blue-500/10 text-blue-600 border border-blue-500/20 uppercase font-mono">
                            Multi-Location
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                    {/* Card 1: Daily Sales Register */}
                    <div
                      onClick={() => handleLaunchStandardReport("sales_register")}
                      className="group bg-theme-surface-1 hover:bg-theme-surface-2 border border-theme-border hover:border-blue-500/50 rounded-xl p-4 transition-all duration-200 cursor-pointer shadow-xs hover:shadow-md flex flex-col justify-between"
                    >
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <div className="w-8 h-8 rounded-lg bg-blue-500/10 text-blue-600 flex items-center justify-center">
                            <Receipt size={17} />
                          </div>
                          <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-blue-500/10 text-blue-600 font-mono">
                            DAILY POS
                          </span>
                        </div>
                        <h3 className="text-xs font-bold text-theme-body group-hover:text-blue-500 transition-colors">
                          Daily Sales Register
                        </h3>
                        <p className="text-[11px] text-theme-muted line-clamp-2 leading-relaxed">
                          Line-item breakdown: Invoice #, Article No, Barcode, Size, Qty, Rate, Discount, GST & Net ₹.
                        </p>
                      </div>
                      <div className="mt-3.5 pt-2.5 border-t border-theme-divider/60 flex items-center justify-between text-[11px] font-semibold text-blue-500">
                        <span>Open Sales Register</span>
                        <ArrowRight size={13} className="group-hover:translate-x-1 transition-transform" />
                      </div>
                    </div>

                    {/* Card 2: Cashier & Payment Summary */}
                    <div
                      onClick={() => handleLaunchStandardReport("cashier_summary")}
                      className="group bg-theme-surface-1 hover:bg-theme-surface-2 border border-theme-border hover:border-emerald-500/50 rounded-xl p-4 transition-all duration-200 cursor-pointer shadow-xs hover:shadow-md flex flex-col justify-between"
                    >
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <div className="w-8 h-8 rounded-lg bg-emerald-500/10 text-emerald-600 flex items-center justify-center">
                            <Coins size={17} />
                          </div>
                          <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-600 font-mono">
                            CASH CLOSING
                          </span>
                        </div>
                        <h3 className="text-xs font-bold text-theme-body group-hover:text-emerald-500 transition-colors">
                          Cashier & Tender Summary
                        </h3>
                        <p className="text-[11px] text-theme-muted line-clamp-2 leading-relaxed">
                          Daily cash, UPI / QR, credit card, and customer credit collections broken down by shift.
                        </p>
                      </div>
                      <div className="mt-3.5 pt-2.5 border-t border-theme-divider/60 flex items-center justify-between text-[11px] font-semibold text-emerald-500">
                        <span>Open Cash Summary</span>
                        <ArrowRight size={13} className="group-hover:translate-x-1 transition-transform" />
                      </div>
                    </div>

                    {/* Card 3: Purchase Inward Register */}
                    <div
                      onClick={() => handleLaunchStandardReport("purchase_register")}
                      className="group bg-theme-surface-1 hover:bg-theme-surface-2 border border-theme-border hover:border-amber-500/50 rounded-xl p-4 transition-all duration-200 cursor-pointer shadow-xs hover:shadow-md flex flex-col justify-between"
                    >
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <div className="w-8 h-8 rounded-lg bg-amber-500/10 text-amber-600 flex items-center justify-center">
                            <Truck size={17} />
                          </div>
                          <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-600 font-mono">
                            GOODS INWARD
                          </span>
                        </div>
                        <h3 className="text-xs font-bold text-theme-body group-hover:text-amber-500 transition-colors">
                          Purchase Inward Register
                        </h3>
                        <p className="text-[11px] text-theme-muted line-clamp-2 leading-relaxed">
                          Supplier receipts, delivery terms (Door vs Ex-Factory), transporter LR, landed costs & GST.
                        </p>
                      </div>
                      <div className="mt-3.5 pt-2.5 border-t border-theme-divider/60 flex items-center justify-between text-[11px] font-semibold text-amber-500">
                        <span>Open Inward Register</span>
                        <ArrowRight size={13} className="group-hover:translate-x-1 transition-transform" />
                      </div>
                    </div>

                    {/* Card 4: Current Stock on Hand */}
                    <div
                      onClick={() => handleLaunchStandardReport("stock_on_hand")}
                      className="group bg-theme-surface-1 hover:bg-theme-surface-2 border border-theme-border hover:border-purple-500/50 rounded-xl p-4 transition-all duration-200 cursor-pointer shadow-xs hover:shadow-md flex flex-col justify-between"
                    >
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <div className="w-8 h-8 rounded-lg bg-purple-500/10 text-purple-600 flex items-center justify-center">
                            <Boxes size={17} />
                          </div>
                          <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-purple-500/10 text-purple-600 font-mono">
                            STOCK VALUATION
                          </span>
                        </div>
                        <h3 className="text-xs font-bold text-theme-body group-hover:text-purple-500 transition-colors">
                          Current Stock on Hand
                        </h3>
                        <p className="text-[11px] text-theme-muted line-clamp-2 leading-relaxed">
                          Live warehouse stock balance by article, category, size, with unit cost and total valuation.
                        </p>
                      </div>
                      <div className="mt-3.5 pt-2.5 border-t border-theme-divider/60 flex items-center justify-between text-[11px] font-semibold text-purple-500">
                        <span>Open Stock Valuation</span>
                        <ArrowRight size={13} className="group-hover:translate-x-1 transition-transform" />
                      </div>
                    </div>
                  </div>
                </div>

                {/* Active Studio Details Card */}
                <div className="bg-theme-surface-1 border border-theme-border rounded-xl p-5 shadow-xs relative">
                  <div className="flex items-center gap-2.5 mb-1">
                    <span className="material-symbols-outlined text-[24px] text-theme-primary">
                      {activeBusinessArea?.icon}
                    </span>
                    <h3 className="text-base font-bold text-theme-body tracking-tight">
                      {activeStudio === "all_reports" ? "All Reports" : `${activeBusinessArea?.label} Reports`}
                    </h3>
                  </div>
                  <p className="text-xs text-theme-muted font-mono">
                    Browse {currentStudioReports.length} reports. Access is checked under SMRITI RBAC guidelines.
                  </p>
                </div>

                {/* KPI Cards section based on selected studio */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {activeStudio === "sales_studio" && (
                    <>
                      <div className="bg-theme-surface-1 border border-theme-border rounded-xl p-4 shadow-xs space-y-1">
                        <div className="text-[10px] font-bold font-mono tracking-wider text-theme-muted uppercase">AGGREGATE SALES (TODAY)</div>
                        <div className="text-xl font-bold text-emerald-700 font-mono">₹1,46,850.00</div>
                        <div className="text-[10px] text-emerald-600 font-mono font-bold">↑ 14.5% vs previous shift</div>
                      </div>
                      <div className="bg-theme-surface-1 border border-theme-border rounded-xl p-4 shadow-xs space-y-1">
                        <div className="text-[10px] font-bold font-mono tracking-wider text-theme-muted uppercase">AVERAGE BASKET SIZE</div>
                        <div className="text-xl font-bold text-theme-primary font-mono">₹1,005.00</div>
                        <div className="text-[10px] text-theme-muted font-mono">From 146 receipts</div>
                      </div>
                      <div className="bg-theme-surface-1 border border-theme-border rounded-xl p-4 shadow-xs space-y-1">
                        <div className="text-[10px] font-bold font-mono tracking-wider text-theme-muted uppercase">SALES RETURN VALUE</div>
                        <div className="text-xl font-bold text-indigo-700 font-mono">₹3,450.00</div>
                        <div className="text-[10px] text-theme-muted font-mono">2.3% of volume</div>
                      </div>
                    </>
                  )}

                  {activeStudio === "purchase_studio" && (
                    <>
                      <div className="bg-theme-surface-1 border border-theme-border rounded-xl p-4 shadow-xs space-y-1">
                        <div className="text-[10px] font-bold font-mono tracking-wider text-theme-muted uppercase">SUPPLIER PAYABLES OUTSTANDING</div>
                        <div className="text-xl font-bold text-amber-700 font-mono">
                          ₹{purchaseStudioTotals.totalOutstanding.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </div>
                        <div className="text-[10px] text-amber-600 font-mono font-bold">Consolidated Trade Payables</div>
                      </div>
                      <div className="bg-theme-surface-1 border border-theme-border rounded-xl p-4 shadow-xs space-y-1">
                        <div className="text-[10px] font-bold font-mono tracking-wider text-theme-muted uppercase">ACTIVE PURCHASE ORDERS</div>
                        <div className="text-xl font-bold text-theme-primary font-mono">{purchaseStudioTotals.totalOrders} Issued</div>
                        <div className="text-[10px] text-theme-muted font-mono">Authoritative Ledger Records</div>
                      </div>
                      <div className="bg-theme-surface-1 border border-theme-border rounded-xl p-4 shadow-xs space-y-1">
                        <div className="text-[10px] font-bold font-mono tracking-wider text-theme-muted uppercase">TOTAL GOODS RECEIVED</div>
                        <div className="text-xl font-bold text-emerald-700 font-mono">
                          ₹{purchaseStudioTotals.totalReceived.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </div>
                        <div className="text-[10px] text-emerald-600 font-mono font-bold">100% Inward Fulfilled</div>
                      </div>
                    </>
                  )}

                  {activeStudio !== "sales_studio" && activeStudio !== "purchase_studio" && (
                    <>
                      <div className="bg-theme-surface-1 border border-theme-border rounded-xl p-4 shadow-xs space-y-1">
                        <div className="text-[10px] font-bold font-mono tracking-wider text-theme-muted uppercase">REPORTS IN CATEGORY</div>
                        <div className="text-xl font-bold text-theme-body font-mono">{currentStudioReports.length}</div>
                        <div className="text-[10px] text-theme-muted font-mono">Available in this business area</div>
                      </div>
                      <div className="bg-theme-surface-1 border border-theme-border rounded-xl p-4 shadow-xs space-y-1">
                        <div className="text-[10px] font-bold font-mono tracking-wider text-theme-muted uppercase">SUB-CATEGORIES</div>
                        <div className="text-xl font-bold text-theme-body font-mono">{activeSubcategoryCount}</div>
                        <div className="text-[10px] text-theme-muted font-mono">Report types in this area</div>
                      </div>
                      <div className="bg-theme-surface-1 border border-theme-border rounded-xl p-4 shadow-xs space-y-1">
                        <div className="text-[10px] font-bold font-mono tracking-wider text-theme-muted uppercase">TOTAL REPORTS</div>
                        <div className="text-xl font-bold text-theme-primary font-mono">{totalReportCount}</div>
                        <div className="text-[10px] text-theme-muted font-mono">Across the full report catalog</div>
                      </div>
                    </>
                  )}
                </div>

                <ReportStudioChartPanel activeStudio={activeStudio} />
                {/* Reports Registry List for selected Studio */}
                <div className="bg-theme-surface-1 border border-theme-border rounded-xl shadow-xs overflow-hidden">
                  <div className="p-3 border-b border-theme-divider bg-theme-surface-2 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
                    <h4 className="text-xs font-bold text-theme-body flex items-center gap-2 uppercase font-mono tracking-wider">
                      <Database size={14} className="text-theme-primary" />
                      Reports in this Category
                    </h4>

                    {/* Report Search Bar */}
                    <div className="relative w-full sm:w-64">
                      <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-theme-muted" />
                      <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Search reports..."
                        className="w-full bg-theme-surface-1 border border-theme-border rounded-lg pl-9 pr-3 py-1.5 text-xs text-theme-body placeholder-theme-muted focus:outline-none focus:border-theme-primary font-medium"
                      />
                    </div>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="bg-theme-surface-3/50 text-theme-muted uppercase font-mono tracking-wider border-b border-theme-divider text-[10px]">
                          <th className="px-5 py-3">Report ID</th>
                          <th className="px-5 py-3">Report Name</th>
                          <th className="px-5 py-3">Sub-Category</th>
                          <th className="px-5 py-3">Visual Format</th>
                          <th className="px-5 py-3">Drill-Down Capability</th>
                          <th className="px-5 py-3 text-right">Run / Execute</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredReports.length === 0 ? (
                          <tr>
                            <td colSpan={6} className="px-5 py-8 text-center text-theme-muted">
                              No reports matched search criteria, or active role has restricted view scope.
                            </td>
                          </tr>
                        ) : (
                          filteredReports.map((r: any) => {
                            const isAllowed = canPerformAction("view", r.id);
                            return (
                              <tr
                                key={r.id}
                                className={`border-b border-theme-divider/60 transition-colors ${
                                  isAllowed
                                    ? "hover:bg-theme-surface-hover cursor-pointer"
                                    : "opacity-45 bg-rose-50 cursor-not-allowed"
                                }`}
                                onClick={() => isAllowed && runReport(r)}
                              >
                                <td className="px-5 py-3 font-mono font-bold text-theme-primary">{r.id}</td>
                                <td className="px-5 py-3">
                                  <div className="font-bold text-theme-body">{r.title}</div>
                                  <div className="text-[10px] text-theme-muted mt-0.5">{r.description}</div>
                                </td>
                                <td className="px-5 py-3 text-theme-muted">{r.category}</td>
                                <td className="px-5 py-3">
                                  <span className="px-2 py-0.5 text-[9px] uppercase font-bold tracking-wider rounded bg-theme-surface-2 text-theme-muted border border-theme-border font-mono">
                                    {r.format}
                                  </span>
                                </td>
                                <td className="px-5 py-3">
                                  {r.drillDownEnabled ? (
                                    <span className="text-emerald-700 font-semibold flex items-center gap-1 text-[11px]">
                                      <CheckSquare size={12} /> True
                                    </span>
                                  ) : (
                                    <span className="text-theme-muted flex items-center gap-1 text-[11px]">
                                      <Square size={12} /> False
                                    </span>
                                  )}
                                </td>
                                <td className="px-5 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                                  {isAllowed ? (
                                    <button
                                      onClick={() => runReport(r)}
                                      className="px-3 py-1.5 bg-theme-primary hover:bg-theme-primary-hover text-white rounded-lg text-[10px] font-bold flex items-center gap-1 shadow-xs transition-colors cursor-pointer"
                                    >
                                      <Play size={10} /> Run Report
                                    </button>
                                  ) : (
                                    <span className="text-rose-700 font-mono font-bold text-[10px] uppercase flex items-center gap-1 justify-end">
                                      <ShieldAlert size={12} /> Locked
                                    </span>
                                  )}
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Persistent Automated schedules tracker */}
                {schedules.length > 0 && (
                  <div className="bg-theme-surface-1 border border-theme-divider rounded-2xl p-5 shadow-xl">
                    <h4 className="text-xs font-bold text-theme-body uppercase tracking-wider font-sans mb-3 flex items-center gap-2">
                      <Clock size={14} className="text-blue-400" />
                      Active Automated Schedules ({schedules.length})
                    </h4>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {schedules.map((sch) => (
                        <div key={sch.id} className="p-3.5 bg-theme-surface-2 border border-theme-divider rounded-xl flex items-center justify-between hover:border-blue-500/30 transition-colors">
                          <div className="space-y-1 max-w-[280px]">
                            <div className="text-xs font-bold text-theme-body truncate">{sch.report_name}</div>
                            <div className="text-[10px] font-mono text-theme-muted flex flex-wrap gap-1.5 items-center">
                              <span className="bg-blue-500/10 text-blue-400 border border-blue-500/20 px-1.5 py-0.5 rounded uppercase text-[8px] font-bold">
                                {sch.frequency}
                              </span>
                              <span className="text-theme-muted">•</span>
                              <span>To: {sch.delivery_target}</span>
                            </div>
                            <div className="text-[9px] text-theme-muted font-mono bg-theme-surface-3 px-1.5 py-0.5 rounded border border-theme-divider inline-block">
                              Cron: {sch.cron_expression}
                            </div>
                          </div>
                          <button
                            onClick={() => handleDeleteSchedule(sch.id)}
                            className="p-2 text-theme-muted hover:text-rose-400 bg-theme-surface-3 hover:bg-rose-500/10 rounded-lg transition-colors border border-theme-divider"
                            title="Cancel Automated Delivery"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
      )}
    </>
  );
};
