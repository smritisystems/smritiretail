/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 7.4.0
 * Created      : 2026-12-25
 * Modified     : 2026-12-25
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Shared Enterprise Page Header Primitive
 */

import React, { useState, useRef, useEffect } from "react";
import { ChevronDown } from "lucide-react";

export interface PageHeaderKpi {
  label: string;
  value: string | number;
  icon?: React.ReactNode;
  tone?: "neutral" | "success" | "warning";
}

export interface PageHeaderAction {
  id?: string;
  label: string;
  icon?: React.ReactNode;
  onClick: () => void;
  title?: string;
  ariaLabel?: string;
  disabled?: boolean;
}

export interface PageHeaderProps {
  icon?: React.ReactNode;
  title: string;
  subtitle?: string;
  badge?: string;
  kpis?: PageHeaderKpi[];
  primaryAction?: PageHeaderAction;
  secondaryActions?: PageHeaderAction[];
  rightSlot?: React.ReactNode;
  compact?: boolean;
}

/**
 * Shared module banner using SMRITI Navy (#0B2D6B) with high-contrast KPIs,
 * a single primary CTA (#F16906), and automatic overflow grouping (>4 tools).
 * Never renders duplicate sync badges or page-level close icons.
 */
export const PageHeader: React.FC<PageHeaderProps> = ({
  icon,
  title,
  subtitle,
  badge,
  kpis = [],
  primaryAction,
  secondaryActions = [],
  rightSlot,
  compact = false,
}) => {
  const [overflowOpen, setOverflowOpen] = useState(false);
  const overflowRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!overflowOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (overflowRef.current && !overflowRef.current.contains(e.target as Node)) {
        setOverflowOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [overflowOpen]);

  const inlineActions =
    secondaryActions.length > 4 ? secondaryActions.slice(0, 3) : secondaryActions;
  const overflowActions =
    secondaryActions.length > 4 ? secondaryActions.slice(3) : [];

  return (
    <header
      className={`w-full max-w-none bg-[#0B2D6B] text-white border-b border-white/15 px-4 lg:px-6 ${
        compact ? "py-2.5" : "py-3"
      } flex flex-wrap items-center justify-between gap-3 shrink-0 shadow-xs`}
    >
      <div className="flex items-center gap-3 min-w-0">
        {icon && (
          <div className="h-9 w-9 rounded-lg bg-white/10 border border-white/20 flex items-center justify-center shrink-0 text-amber-300">
            {icon}
          </div>
        )}
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-base font-bold tracking-tight text-white truncate">
              {title}
            </h1>
            {badge && (
              <span className="px-2 py-0.5 text-[10px] font-semibold rounded-md bg-white/15 text-slate-100 border border-white/20">
                {badge}
              </span>
            )}
          </div>
          {subtitle && (
            <p className="text-xs text-slate-200 mt-0.5 truncate">{subtitle}</p>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 shrink-0">
        {kpis.length > 0 && (
          <div className="hidden lg:flex items-center gap-2 px-3 py-1 rounded-lg bg-white/10 border border-white/20 text-xs text-white">
            {kpis.map((kpi, idx) => (
              <React.Fragment key={kpi.label}>
                {idx > 0 && <span className="text-white/25" aria-hidden="true">|</span>}
                <div
                  className={`flex items-center gap-1.5 ${
                    kpi.tone === "success"
                      ? "text-emerald-200"
                      : kpi.tone === "warning"
                      ? "text-amber-200"
                      : "text-slate-100"
                  }`}
                >
                  {kpi.icon}
                  <span className="font-bold text-white tabular-nums">{kpi.value}</span>
                  <span className="text-slate-200">{kpi.label}</span>
                </div>
              </React.Fragment>
            ))}
          </div>
        )}

        {rightSlot}

        {inlineActions.map((act) => (
          <button
            key={act.id || act.label}
            id={act.id}
            type="button"
            disabled={act.disabled}
            onClick={act.onClick}
            title={act.title || act.label}
            aria-label={act.ariaLabel || act.label}
            className="h-8 px-3 rounded-lg bg-white/10 hover:bg-white/20 border border-white/20 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors disabled:opacity-45 cursor-pointer"
          >
            {act.icon}
            <span>{act.label}</span>
          </button>
        ))}

        {overflowActions.length > 0 && (
          <div ref={overflowRef} className="relative">
            <button
              type="button"
              onClick={() => setOverflowOpen((v) => !v)}
              aria-expanded={overflowOpen}
              aria-haspopup="menu"
              className="h-8 px-3 rounded-lg bg-white/10 hover:bg-white/20 border border-white/20 text-white text-xs font-semibold flex items-center gap-1 transition-colors cursor-pointer"
            >
              <span>More</span>
              <ChevronDown size={13} />
            </button>
            {overflowOpen && (
              <div
                role="menu"
                className="absolute right-0 mt-1.5 w-48 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-xl py-1 z-50 text-slate-800 dark:text-slate-100"
              >
                {overflowActions.map((act) => (
                  <button
                    key={act.id || act.label}
                    id={act.id}
                    type="button"
                    role="menuitem"
                    disabled={act.disabled}
                    onClick={() => {
                      setOverflowOpen(false);
                      act.onClick();
                    }}
                    className="w-full text-left px-3 py-2 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2 disabled:opacity-45 cursor-pointer"
                  >
                    {act.icon}
                    <span>{act.label}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {primaryAction && (
          <button
            id={primaryAction.id}
            type="button"
            disabled={primaryAction.disabled}
            onClick={primaryAction.onClick}
            title={primaryAction.title || primaryAction.label}
            aria-label={primaryAction.ariaLabel || primaryAction.label}
            className="h-8 px-3.5 rounded-lg bg-[#F16906] hover:bg-[#d95b00] text-white text-xs font-bold flex items-center gap-1.5 shadow-sm transition-colors disabled:opacity-45 cursor-pointer"
          >
            {primaryAction.icon}
            <span>{primaryAction.label}</span>
          </button>
        )}
      </div>
    </header>
  );
};
