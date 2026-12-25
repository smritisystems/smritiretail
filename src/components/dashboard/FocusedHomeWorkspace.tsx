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
 * Classification: De-Cluttered Progressive Disclosure Home Workspace (4-5 Daily Quick Actions)
 * Capability    : @SmritiCapability("SHELL", "FOCUSED_HOME")
 */

import React, { useEffect, useMemo } from "react";
import { filterNavigationTree } from "../shell/navigationAccess.ts";
import { useOptionalLayoutEngine } from "../../layout_engine/layout_store.tsx";

interface FocusedHomeWorkspaceProps {
  currentUser?: { role: string; name: string } | null;
  onNavigateTab?: (tab: string) => void;
}

interface HomeQuickCard {
  id: string;
  moduleId: string;
  title: string;
  description: string;
  icon: string;
  shortcutHint: string;
  altDigit: string;
}

const PRIMARY_DAILY_CARDS: HomeQuickCard[] = [
  {
    id: "new-bill",
    moduleId: "billing-workspace",
    title: "New Bill",
    description: "Create tax invoice or retail sale",
    icon: "receipt_long",
    shortcutHint: "Alt+1",
    altDigit: "1",
  },
  {
    id: "day-close",
    moduleId: "day-close",
    title: "Day Close",
    description: "Reconcile register & end shift",
    icon: "event_available",
    shortcutHint: "Alt+2",
    altDigit: "2",
  },
  {
    id: "pending-dues",
    moduleId: "business-ledger",
    title: "Pending Dues",
    description: "View unpaid invoices & collections",
    icon: "request_quote",
    shortcutHint: "Alt+3",
    altDigit: "3",
  },
  {
    id: "quick-stock",
    moduleId: "stock-ledger",
    title: "Quick Stock",
    description: "Check inventory count & alerts",
    icon: "inventory_2",
    shortcutHint: "Alt+4",
    altDigit: "4",
  },
  {
    id: "receive-stock",
    moduleId: "grn-studio",
    title: "Receive Stock",
    description: "Verify supplier GRN & inward stock",
    icon: "move_to_inbox",
    shortcutHint: "Alt+5",
    altDigit: "5",
  },
];

export const FocusedHomeWorkspace: React.FC<FocusedHomeWorkspaceProps> = ({
  currentUser,
  onNavigateTab,
}) => {
  const layoutEngine = useOptionalLayoutEngine();
  const resolvedNavigationIds = layoutEngine?.resolvedNavigationIds ?? null;

  const visibleCards = useMemo(() => {
    const allowed = filterNavigationTree(
      PRIMARY_DAILY_CARDS.map((card) => ({ id: card.moduleId, moduleId: card.moduleId })),
      resolvedNavigationIds,
    );
    const allowedSet = new Set(allowed.map((node) => node.moduleId || node.id));
    const filtered = PRIMARY_DAILY_CARDS.filter((card) => allowedSet.has(card.moduleId));
    return filtered.length > 0 ? filtered : PRIMARY_DAILY_CARDS.slice(0, 4);
  }, [resolvedNavigationIds]);

  useEffect(() => {
    if (!onNavigateTab) return;
    const handleHomeCardHotkey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || !e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable)
      ) {
        return;
      }
      const match = visibleCards.find((card) => card.altDigit === e.key);
      if (match) {
        e.preventDefault();
        onNavigateTab(match.moduleId);
      }
    };
    window.addEventListener("keydown", handleHomeCardHotkey);
    return () => window.removeEventListener("keydown", handleHomeCardHotkey);
  }, [visibleCards, onNavigateTab]);

  const displayName = currentUser?.name?.trim() || "Admin";
  const todayFormatted = new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  }).format(new Date());

  return (
    <section
      aria-label="Quick Access Dashboard"
      data-testid="focused-home-workspace"
      className="relative flex min-h-full w-full flex-col items-center justify-center bg-[#f4f7fb] dark:bg-slate-950 px-6 py-10 select-none"
    >
      <div className="w-full max-w-none px-4 lg:px-6 space-y-8 text-center">
        {/* Clean Centered Header */}
        <header className="space-y-1.5">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
            Welcome back, {displayName}
          </h1>
          <p className="text-xs sm:text-sm font-medium text-slate-500 dark:text-slate-400">
            Quick Access Dashboard <span className="mx-1.5 text-slate-300 dark:text-slate-600">|</span> {todayFormatted}
          </p>
        </header>

        {/* 4–5 Primary Daily Quick-Action Cards */}
        <div
          className={`grid grid-cols-1 sm:grid-cols-2 ${
            visibleCards.length >= 5 ? "lg:grid-cols-5" : "lg:grid-cols-4"
          } gap-4 text-left`}
        >
          {visibleCards.map((card) => (
            <button
              key={card.id}
              type="button"
              data-testid={`home-quick-card-${card.id}`}
              onClick={() => onNavigateTab?.(card.moduleId)}
              className="group relative flex flex-col justify-between rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm hover:border-[#0f2b63] dark:hover:border-blue-500 hover:shadow-md transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0f2b63]"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-slate-100 dark:bg-slate-800 text-[#0f2b63] dark:text-blue-400 group-hover:bg-[#0f2b63] group-hover:text-white transition-colors">
                  <span className="material-symbols-outlined text-[22px]">{card.icon}</span>
                </div>
                <kbd className="rounded bg-amber-50 dark:bg-amber-950/70 border border-amber-200/80 dark:border-amber-800 px-2 py-0.5 text-[10px] font-mono font-bold text-amber-800 dark:text-amber-300">
                  {card.shortcutHint}
                </kbd>
              </div>

              <div className="mt-4">
                <span className="block text-sm font-bold text-slate-900 dark:text-white">
                  {card.title}
                </span>
                <span className="mt-1 block text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                  {card.description}
                </span>
              </div>
            </button>
          ))}
        </div>

        {/* Minimal Watermark / Navigation Hint */}
        <div className="pt-4 flex flex-col items-center gap-2 text-slate-300 dark:text-slate-700">
          <span className="material-symbols-outlined text-[42px]" aria-hidden="true">
            shopping_cart
          </span>
          <p className="text-[11px] font-medium text-slate-400 dark:text-slate-500">
            Use the top navigation bar (<kbd className="font-mono">Alt + Key</kbd>) or press{" "}
            <kbd className="font-mono">Ctrl + K</kbd> to jump to any screen or report.
          </p>
        </div>
      </div>
    </section>
  );
};
