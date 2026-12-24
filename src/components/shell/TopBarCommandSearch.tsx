/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 7.3.0
 * Created      : 2026-12-24
 * Modified     : 2026-12-24
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Top-Bar Fuzzy Menu & Report Command Search (Ctrl+K)
 * Capability    : @SmritiCapability("SHELL", "COMMAND_SEARCH")
 */

import React, { useEffect, useMemo, useRef, useState } from "react";
import { Search, X } from "lucide-react";
import { REPORT_BUSINESS_AREAS } from "../reports/reportBusinessAreas.ts";

export interface CommandSearchEntry {
  id: string;
  label: string;
  category: string;
  moduleId?: string;
  actionId?: string;
  icon?: string;
  shortcut?: string;
  keywords: string;
}

interface TopBarCommandSearchProps {
  entries: CommandSearchEntry[];
  onSelectEntry: (entry: CommandSearchEntry) => void;
  onOpenRecordSearch?: () => void;
}

function fuzzyScore(query: string, target: string): number {
  const q = query.trim().toLowerCase();
  const t = target.toLowerCase();
  if (!q) return 1;
  if (t === q) return 120;
  if (t.startsWith(q)) return 100;
  const idx = t.indexOf(q);
  if (idx >= 0) return 80 - Math.min(idx, 30);

  // Ordered subsequence fuzzy match
  let qi = 0;
  let gapPenalty = 0;
  for (let ti = 0; ti < t.length && qi < q.length; ti += 1) {
    if (t[ti] === q[qi]) {
      qi += 1;
    } else if (qi > 0) {
      gapPenalty += 1;
    }
  }
  if (qi === q.length) {
    return Math.max(10, 50 - Math.min(gapPenalty, 35));
  }
  return 0;
}

export const TopBarCommandSearch: React.FC<TopBarCommandSearchProps> = ({
  entries,
  onSelectEntry,
  onOpenRecordSearch,
}) => {
  const [query, setQuery] = useState("");
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const combinedCatalog = useMemo<CommandSearchEntry[]>(() => {
    const map = new Map<string, CommandSearchEntry>();
    for (const item of entries) {
      const key = `${item.moduleId || item.actionId || item.id}::${item.label}`;
      if (!map.has(key)) map.set(key, item);
    }
    for (const area of REPORT_BUSINESS_AREAS) {
      const key = `report-designer::${area.label}`;
      if (!map.has(key)) {
        map.set(key, {
          id: `report-area-${area.id}`,
          label: `${area.label} Reports`,
          category: "Reports",
          moduleId: "report-designer",
          icon: area.icon,
          keywords: `reports analytics bi ${area.label} ${area.id}`,
        });
      }
    }
    return Array.from(map.values());
  }, [entries]);

  const matches = useMemo(() => {
    const q = query.trim();
    const scored = combinedCatalog
      .map((entry) => {
        const labelScore = fuzzyScore(q, entry.label);
        const keywordScore = fuzzyScore(q, `${entry.category} ${entry.keywords}`) * 0.75;
        const score = q ? Math.max(labelScore, keywordScore) : 1;
        return { entry, score };
      })
      .filter((item) => item.score > 0);

    scored.sort((a, b) => b.score - a.score || a.entry.label.localeCompare(b.entry.label));
    return scored.slice(0, 12).map((item) => item.entry);
  }, [combinedCatalog, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, isOpen]);

  // Global Ctrl+K focuses the right-side "Search Menu Item..." input cleanly
  useEffect(() => {
    const handleGlobalCtrlK = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "k") {
        const inputEl = inputRef.current;
        if (!inputEl || inputEl.closest("[inert]")) return;
        e.preventDefault();
        e.stopPropagation();
        setIsOpen(true);
        inputEl.focus();
        inputEl.select();
      }
    };
    window.addEventListener("keydown", handleGlobalCtrlK, { capture: true });
    return () => window.removeEventListener("keydown", handleGlobalCtrlK, { capture: true });
  }, []);

  // Close popover on outside click
  useEffect(() => {
    const onMouseDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener("mousedown", onMouseDown);
    return () => document.removeEventListener("mousedown", onMouseDown);
  }, []);

  const chooseEntry = (entry: CommandSearchEntry) => {
    setIsOpen(false);
    setQuery("");
    inputRef.current?.blur();
    onSelectEntry(entry);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setIsOpen(true);
      setActiveIndex((prev) => (matches.length ? (prev + 1) % matches.length : 0));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setIsOpen(true);
      setActiveIndex((prev) => (matches.length ? (prev - 1 + matches.length) % matches.length : 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const target = matches[activeIndex];
      if (target) {
        chooseEntry(target);
      }
    } else if (e.key === "Escape") {
      e.preventDefault();
      setIsOpen(false);
      inputRef.current?.blur();
    }
  };

  return (
    <div ref={containerRef} className="relative w-56 lg:w-72 shrink-0">
      <div className="relative flex items-center">
        <Search
          size={14}
          className="absolute left-2.5 text-slate-400 pointer-events-none"
        />
        <input
          ref={inputRef}
          id="topbar-menu-search"
          data-testid="topbar-command-search-input"
          type="text"
          role="combobox"
          aria-expanded={isOpen}
          aria-controls="topbar-command-search-list"
          aria-label="Search Menu Item"
          value={query}
          placeholder="Search Menu Item..."
          onFocus={() => setIsOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setIsOpen(true);
          }}
          onKeyDown={handleKeyDown}
          className="w-full h-8 rounded-md bg-white text-slate-900 placeholder:text-slate-400 pl-8 pr-14 text-xs font-medium border border-slate-300/80 shadow-2xs focus:outline-none focus:ring-2 focus:ring-amber-300"
        />
        {query ? (
          <button
            type="button"
            onClick={() => {
              setQuery("");
              inputRef.current?.focus();
            }}
            aria-label="Clear menu search"
            className="absolute right-2 p-0.5 text-slate-400 hover:text-slate-700 cursor-pointer"
          >
            <X size={13} />
          </button>
        ) : (
          <kbd className="absolute right-2 rounded border border-slate-200 bg-slate-100 px-1.5 py-0.5 text-[10px] font-mono text-slate-500 pointer-events-none">
            Ctrl+K
          </kbd>
        )}
      </div>

      {isOpen && (
        <div
          id="topbar-command-search-list"
          role="listbox"
          data-testid="topbar-command-search-results"
          className="absolute right-0 mt-1.5 w-80 sm:w-96 max-h-96 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 shadow-2xl py-1.5 z-[120]"
        >
          <div className="px-3 py-1 text-[10px] font-mono uppercase tracking-wider text-slate-400 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
            <span>Screens, Reports &amp; Sub-Menus</span>
            <span>↑↓ Select · ↵ Open</span>
          </div>

          {matches.length === 0 ? (
            <div className="px-4 py-5 text-center text-xs text-slate-500 dark:text-slate-400">
              No menu items or reports match &ldquo;{query}&rdquo;.
            </div>
          ) : (
            <div className="py-1">
              {matches.map((entry, idx) => {
                const isSelected = idx === activeIndex;
                return (
                  <button
                    key={entry.id}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => chooseEntry(entry)}
                    className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                      isSelected
                        ? "bg-blue-50 dark:bg-slate-800 text-[#0f2b63] dark:text-blue-300 font-semibold"
                        : "hover:bg-slate-50 dark:hover:bg-slate-800/60"
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      {entry.icon && (
                        <span className="material-symbols-outlined text-[16px] text-slate-400 shrink-0">
                          {entry.icon}
                        </span>
                      )}
                      <div className="min-w-0">
                        <div className="truncate">{entry.label}</div>
                        <div className="text-[10px] text-slate-400 truncate">{entry.category}</div>
                      </div>
                    </div>
                    {entry.shortcut && (
                      <kbd className="shrink-0 rounded bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 px-1.5 py-0.5 text-[10px] font-mono text-amber-800 dark:text-amber-300">
                        {entry.shortcut}
                      </kbd>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {onOpenRecordSearch && (
            <div className="border-t border-slate-100 dark:border-slate-800 px-3 py-1.5 bg-slate-50/70 dark:bg-slate-950/40 flex items-center justify-between">
              <span className="text-[10px] text-slate-500">Need items, customers, or invoices?</span>
              <button
                type="button"
                onClick={() => {
                  setIsOpen(false);
                  onOpenRecordSearch();
                }}
                className="text-[11px] font-semibold text-[#0f2b63] dark:text-blue-400 hover:underline cursor-pointer"
              >
                Search Records (F2)
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
