/**
 * Project      : SMRITI Retail OS
 * Repository   : SMRITIRetailNX
 * Organization : AITDL NETWORKS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 6.99.35
 * Created      : 2026-07-10
 * Modified     : 2026-12-26
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: MOD-11 Viewer Action Toolbar Wrapper (Delegates to Canonical ReportHeader + Active Chip Strip)
 * @SmritiCapability({ entity: "report", capability: "report.prepared_service", role: "ADAPTER", canonicalOwner: "src/components/ReportDesignerTab.tsx" })
 */

import React from "react";
import { SlidersHorizontal, Terminal, X } from "lucide-react";
import {
  ReportHeader,
  type ActiveFilterBadge,
  type ReportCriteriaState,
} from "../ReportHeader";

export type { ActiveFilterBadge, ReportCriteriaState };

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
  activeFilterBadges?: ActiveFilterBadge[];
  onRemoveFilterBadge?: (badge: ActiveFilterBadge) => void;
  onClearAllFilters?: () => void;
  onOpenParameterModal?: () => void;
  searchQuery?: string;
  onSearchChange?: (q: string) => void;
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
  activeFilterBadges = [],
  onRemoveFilterBadge,
  onClearAllFilters,
  onOpenParameterModal,
  searchQuery,
  onSearchChange,
  onSwitchReport,
  showNotification,
}) => {
  return (
    <>
      <ReportHeader
        reportId={selectedReport?.id || "RPT-GEN"}
        title={selectedReport?.title || "Report"}
        subtitle={selectedReport?.description}
        reportCode={selectedReport?.code || selectedReport?.id}
        onBackToHub={() => {
          setSelectedReport(null);
          setActiveView("bi_center");
          setShowFullCatalogTable(false);
        }}
        breadcrumbs={breadcrumbs}
        drillLevel={drillLevel}
        onBreadcrumbClick={handleBreadcrumbClick}
        onSwitchReport={onSwitchReport}
        filters={filters}
        setFilters={setFilters}
        activeDatePreset={activeDatePreset}
        setDatePreset={setDatePreset}
        setActiveDatePreset={setActiveDatePreset}
        activeStoreName={activeStoreName}
        availableWarehouses={availableWarehouses}
        criteriaState={criteriaState}
        setCriteriaState={setCriteriaState}
        activeFilterCount={activeFilterBadges.length}
        searchQuery={searchQuery}
        onSearchChange={onSearchChange}
        loadingReports={loadingReports}
        onRunReport={() => setReportRefreshKey((key) => key + 1)}
        onOpenParameterModal={onOpenParameterModal}
        onOpenBuilder={() => {
          setActiveView("designer");
          showNotification("info", `Opened ${selectedReport.title} in SMRITI Report Builder.`);
        }}
        onTriggerExport={handleTriggerExport}
        onOpenGoogleSheets={handleOpenInGoogleSheets}
        onOpenShareModal={(type) => {
          setShareType(type);
          setShowShareModal(true);
        }}
        onOpenScheduleModal={() => setShowScheduleModal(true)}
        showTechnicalDetails={showTechnicalDetails}
        onToggleTechnicalDetails={() => setShowTechnicalDetails(!showTechnicalDetails)}
        showNotification={showNotification}
      />

      {activeFilterBadges.length > 0 && (
        <div
          id="report-active-filter-bar"
          className="min-h-[28px] px-3 py-1 bg-slate-50 border border-slate-200/80 rounded-lg flex flex-wrap items-center justify-between gap-2 text-[11px]"
        >
          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            <span className="font-bold text-slate-500 uppercase tracking-wide text-[10px]">
              Active:
            </span>
            {activeFilterBadges.map((badge) => (
              <span
                key={badge.key}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white text-slate-800 border border-slate-200 font-semibold shadow-2xs"
              >
                <span>{badge.label}</span>
                {onRemoveFilterBadge && (
                  <button
                    type="button"
                    aria-label={`Remove ${badge.label}`}
                    onClick={() => onRemoveFilterBadge(badge)}
                    className="p-0.5 rounded-full text-slate-400 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
                  >
                    <X size={10} />
                  </button>
                )}
              </span>
            ))}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {onClearAllFilters && (
              <button
                type="button"
                onClick={onClearAllFilters}
                className="text-[11px] font-semibold text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                Clear all
              </button>
            )}
            {onOpenParameterModal && (
              <button
                type="button"
                onClick={onOpenParameterModal}
                className="text-[11px] font-bold text-[#0B2D6B] hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                <SlidersHorizontal size={11} />
                <span>Modify</span>
              </button>
            )}
          </div>
        </div>
      )}

      {showTechnicalDetails && (
        <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs font-mono space-y-2">
          <div className="flex items-center justify-between border-b border-slate-200 pb-1.5">
            <span className="text-[#0B2D6B] font-bold uppercase text-[10px] flex items-center gap-1.5">
              <Terminal size={12} /> Execution Context & Metadata
            </span>
            <span className="text-slate-500 text-[10px]">
              Generated: {genericReportData?.generated_at || new Date().toISOString()}
            </span>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-[11px]">
            <div>
              <span className="text-slate-400 block text-[9px] uppercase">Report Code</span>
              <span className="text-slate-900 font-bold">{selectedReport?.id || "N/A"}</span>
            </div>
            <div>
              <span className="text-slate-400 block text-[9px] uppercase">Category / Format</span>
              <span className="text-slate-800">{selectedReport?.category || "Standard"} / {selectedReport?.format || "Grid"}</span>
            </div>
            <div>
              <span className="text-slate-400 block text-[9px] uppercase">Drill Level / Filter</span>
              <span className="text-slate-800">L{drillLevel} ({drillFilter || "None"})</span>
            </div>
            <div>
              <span className="text-slate-400 block text-[9px] uppercase">Rows Resolved</span>
              <span className="text-emerald-700 font-bold">{genericReportData?.lines?.length ?? genericReportData?.rows?.length ?? 0} records</span>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
