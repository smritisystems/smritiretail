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
  Terminal, FileSpreadsheet, SlidersHorizontal,
} from "lucide-react";
import { recordAuditAction } from "../../../lib/apiFetchV1";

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
  showNotification,
}) => {
  return (
    <>
          {/* Enhanced Action Toolbar */}
          <div className="bg-theme-surface-1 border border-theme-divider rounded-2xl p-4 shadow-xl flex flex-wrap items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-3">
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
                <span>← Back to Reporting Center</span>
              </button>
              <div>
                <h3 className="text-sm font-bold text-theme-body flex items-center gap-2">
                  {selectedReport.title}
                </h3>
                <p className="text-[10px] text-theme-muted">
                  Interactive transaction matrices with multi-stage drilling
                </p>
              </div>
            </div>

            {/* Universal Controls */}
            <div className="flex flex-wrap items-center gap-2">

              <button
                type="button"
                onClick={() => setReportRefreshKey((key) => key + 1)}
                disabled={loadingReports}
                className="px-3 py-2 bg-theme-primary/10 border border-theme-primary/30 hover:bg-theme-primary/20 text-theme-primary rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                title="Reload this report from the database"
              >
                <RefreshCw size={13} className={loadingReports ? "animate-spin" : ""} />
                Refresh Data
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

          {/* Table Filters for detailed views */}
          <div className="bg-theme-surface-1 border border-theme-divider rounded-2xl p-4 shadow-md grid grid-cols-1 md:grid-cols-4 gap-3 shrink-0 text-xs">
            <div className="space-y-1">
              <label className="text-theme-muted font-bold">START DATE</label>
              <input
                type="date"
                value={filters.startDate}
                onChange={(e) => setFilters({...filters, startDate: e.target.value})}
                className="w-full bg-theme-surface-2 border border-theme-divider rounded-lg px-2.5 py-1.5 text-theme-body focus:outline-none focus:border-blue-500"
              />
            </div>
            <div className="space-y-1">
              <label className="text-theme-muted font-bold">END DATE</label>
              <input
                type="date"
                value={filters.endDate}
                onChange={(e) => setFilters({...filters, endDate: e.target.value})}
                className="w-full bg-theme-surface-2 border border-theme-divider rounded-lg px-2.5 py-1.5 text-theme-body focus:outline-none focus:border-blue-500"
              />
            </div>
            <div className="space-y-1">
              <label className="text-theme-muted font-bold">PRODUCT GROUP</label>
              <select
                value={filters.productGroup}
                onChange={(e) => setFilters({...filters, productGroup: e.target.value})}
                className="w-full bg-theme-surface-2 border border-theme-divider rounded-lg px-2.5 py-1.5 text-theme-body focus:outline-none focus:border-blue-500 cursor-pointer"
              >
                <option value="All">All Categories</option>
                <option value="Apparel">Apparel only</option>
                <option value="Footwear">Footwear only</option>
                <option value="Accessories">Accessories only</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-theme-muted font-bold">PAYMENT TYPE</label>
              <select
                value={filters.paymentMode}
                onChange={(e) => setFilters({...filters, paymentMode: e.target.value})}
                className="w-full bg-theme-surface-2 border border-theme-divider rounded-lg px-2.5 py-1.5 text-theme-body focus:outline-none focus:border-blue-500 cursor-pointer"
              >
                <option value="All">All Modes (Cash/UPI/Card)</option>
                <option value="Cash">Cash Only</option>
                <option value="UPI">UPI Only</option>
                <option value="Card">Card Only</option>
              </select>
            </div>
          </div>
    </>
  );
};
