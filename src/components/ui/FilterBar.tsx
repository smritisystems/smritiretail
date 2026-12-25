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
 * Classification: Shared Module Search & Filter Bar Primitive ('/' Quick Focus)
 */

import React, { useEffect, useRef } from "react";
import { Search } from "lucide-react";

export interface FilterPillOption {
  id: string;
  label: string;
  icon?: React.ReactNode;
}

export interface FilterBarProps {
  searchQuery: string;
  onSearchChange: (value: string) => void;
  searchPlaceholder?: string;
  enableSlashShortcut?: boolean;
  filterLabel?: string;
  filterOptions?: FilterPillOption[];
  activeFilterId?: string;
  onFilterChange?: (id: string) => void;
  rightSlot?: React.ReactNode;
  className?: string;
}

/**
 * Shared table filter bar binding `/` (never Ctrl+F) to focus search,
 * with unified #0B2D6B active filter pills and optional controls.
 */
export const FilterBar: React.FC<FilterBarProps> = ({
  searchQuery,
  onSearchChange,
  searchPlaceholder = "Search records... (/)",
  enableSlashShortcut = true,
  filterLabel,
  filterOptions = [],
  activeFilterId,
  onFilterChange,
  rightSlot,
  className = "",
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!enableSlashShortcut) return;
    const handleSlash = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) {
        return;
      }
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      e.preventDefault();
      inputRef.current?.focus();
      inputRef.current?.select();
    };
    window.addEventListener("keydown", handleSlash);
    return () => window.removeEventListener("keydown", handleSlash);
  }, [enableSlashShortcut]);

  return (
    <div
      className={`w-full max-w-none flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xs ${className}`.trim()}
    >
      <div className="relative w-full sm:w-96">
        <Search className="h-3.5 w-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
        <input
          ref={inputRef}
          type="text"
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder={searchPlaceholder}
          className="w-full pl-8 pr-8 py-1.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg text-xs text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:border-[#0B2D6B] focus:bg-white dark:focus:bg-slate-900 transition-colors"
        />
        {enableSlashShortcut && (
          <kbd className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] font-mono bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 px-1.5 py-0.5 rounded border border-slate-200 dark:border-slate-700">
            /
          </kbd>
        )}
      </div>

      {(filterOptions.length > 0 || rightSlot) && (
        <div className="flex flex-wrap items-center gap-2 justify-end">
          {filterOptions.length > 0 && onFilterChange && (
            <div className="flex items-center gap-2 flex-wrap">
              {filterLabel && (
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  {filterLabel}
                </span>
              )}
              <div className="flex rounded-lg bg-slate-100 dark:bg-slate-800 p-1 border border-slate-200 dark:border-slate-700">
                {filterOptions.map((opt) => {
                  const active = activeFilterId === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onFilterChange(opt.id)}
                      className={`px-3 py-1 text-xs rounded-md font-medium flex items-center gap-1 transition-colors cursor-pointer ${
                        active
                          ? "bg-[#0B2D6B] text-white shadow-xs"
                          : "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                      }`}
                    >
                      {opt.icon}
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          {rightSlot}
        </div>
      )}
    </div>
  );
};
