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
 * Classification: Canonical Report Layout Wrapper (Single Header + Conditional Chip Strip + Canvas)
 */

import React from "react";
import { SlidersHorizontal, Terminal, X } from "lucide-react";
import { ReportHeader, type ActiveFilterBadge, type ReportHeaderProps } from "./ReportHeader";

export interface ReportLayoutProps {
  headerProps: ReportHeaderProps;
  activeFilterBadges?: ActiveFilterBadge[];
  onRemoveFilterBadge?: (badge: ActiveFilterBadge) => void;
  onClearAllFilters?: () => void;
  showTechnicalDetails?: boolean;
  technicalContext?: {
    reportCode: string;
    category: string;
    format: string;
    drillLevel: number;
    drillFilter: string;
    rowCount: number;
    generatedAt?: string;
  };
  children: React.ReactNode;
}

export const ReportLayout: React.FC<ReportLayoutProps> = ({
  headerProps,
  activeFilterBadges = [],
  onRemoveFilterBadge,
  onClearAllFilters,
  showTechnicalDetails = false,
  technicalContext,
  children,
}) => {
  return (
    <div className="w-full max-w-none space-y-2.5">
      <ReportHeader {...headerProps} />

      {/* Option B Hybrid: Ultra-slim 28px Active Filter Chip Strip ONLY rendered when non-default filters exist */}
      {activeFilterBadges.length > 0 && (
        <div
          id="report-active-filter-bar"
          className="min-h-[28px] px-3 py-1 bg-slate-50 border border-slate-200/80 rounded-lg flex flex-wrap items-center justify-between gap-2 text-[11px]"
        >
          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            <span className="font-bold text-slate-500 uppercase tracking-wide text-[10px] mr-0.5">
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
            {headerProps.onOpenParameterModal && (
              <button
                type="button"
                onClick={headerProps.onOpenParameterModal}
                className="text-[11px] font-bold text-[#0B2D6B] hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                <SlidersHorizontal size={11} />
                <span>Modify</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Optional Technical Context Drawer (opened only via More ▾ -> Technical Details) */}
      {showTechnicalDetails && technicalContext && (
        <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs font-mono space-y-2">
          <div className="flex items-center justify-between border-b border-slate-200 pb-1.5">
            <span className="text-[#0B2D6B] font-bold uppercase text-[10px] flex items-center gap-1.5">
              <Terminal size={12} /> Execution Context & Metadata
            </span>
            <span className="text-slate-500 text-[10px]">
              Generated: {technicalContext.generatedAt || new Date().toISOString()}
            </span>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-[11px]">
            <div>
              <span className="text-slate-400 block text-[9px] uppercase">Report Code</span>
              <span className="text-slate-900 font-bold">{technicalContext.reportCode}</span>
            </div>
            <div>
              <span className="text-slate-400 block text-[9px] uppercase">Category / Format</span>
              <span className="text-slate-800">{technicalContext.category} / {technicalContext.format}</span>
            </div>
            <div>
              <span className="text-slate-400 block text-[9px] uppercase">Drill Level / Filter</span>
              <span className="text-slate-800">L{technicalContext.drillLevel} ({technicalContext.drillFilter || "None"})</span>
            </div>
            <div>
              <span className="text-slate-400 block text-[9px] uppercase">Rows Resolved</span>
              <span className="text-emerald-700 font-bold">{technicalContext.rowCount} records</span>
            </div>
          </div>
        </div>
      )}

      {/* Report Content Card */}
      <div className="bg-theme-surface-1 border border-theme-divider rounded-xl shadow-xs overflow-hidden">
        {children}
      </div>
    </div>
  );
};
