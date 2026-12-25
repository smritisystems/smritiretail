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
 * Classification: Shared Module Sub-Navigation & Secondary Toolbar Primitive
 */

import React, { useState, useRef, useEffect } from "react";
import { ChevronDown } from "lucide-react";
import type { PageHeaderAction } from "./PageHeader";

export interface SubNavTabItem {
  id: string;
  label: string;
  icon?: React.ReactNode;
  title?: string;
}

export interface SubNavTabsProps {
  tabs: SubNavTabItem[];
  activeTabId: string;
  onChange: (tabId: string) => void;
  secondaryActions?: PageHeaderAction[];
  primaryAction?: PageHeaderAction;
  rightSlot?: React.ReactNode;
}

/**
 * Shared sub-navigation bar keeping left tabs clean (view/mode switches only,
 * unified Royal Navy #0B2D6B active accent) and right tools evenly spaced with
 * automatic dropdown grouping when secondary actions exceed 4 buttons.
 */
export const SubNavTabs: React.FC<SubNavTabsProps> = ({
  tabs,
  activeTabId,
  onChange,
  secondaryActions = [],
  primaryAction,
  rightSlot,
}) => {
  const [toolsOpen, setToolsOpen] = useState(false);
  const toolsRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!toolsOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (toolsRef.current && !toolsRef.current.contains(e.target as Node)) {
        setToolsOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [toolsOpen]);

  const inlineTools =
    secondaryActions.length > 4 ? secondaryActions.slice(0, 3) : secondaryActions;
  const overflowTools =
    secondaryActions.length > 4 ? secondaryActions.slice(3) : [];

  return (
    <div className="w-full max-w-none border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131b2e] px-4 lg:px-6 py-2 flex flex-wrap items-center justify-between gap-3 shrink-0">
      <div role="tablist" className="flex items-center gap-1.5 overflow-x-auto max-w-full">
        {tabs.map((tab) => {
          const isActive = tab.id === activeTabId;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              title={tab.title || tab.label}
              onClick={() => onChange(tab.id)}
              className={`h-8 px-3.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                isActive
                  ? "bg-[#0B2D6B] text-white shadow-xs"
                  : "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {(secondaryActions.length > 0 || primaryAction || rightSlot) && (
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {rightSlot}

          {inlineTools.map((tool) => (
            <button
              key={tool.id || tool.label}
              id={tool.id}
              data-testid={tool.id}
              type="button"
              disabled={tool.disabled}
              onClick={tool.onClick}
              title={tool.title || tool.label}
              aria-label={tool.ariaLabel || tool.label}
              className="h-8 px-3 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 font-medium text-xs rounded-lg border border-slate-200 dark:border-slate-700 shadow-2xs flex items-center gap-1.5 transition-colors disabled:opacity-45 cursor-pointer"
            >
              {tool.icon}
              <span>{tool.label}</span>
            </button>
          ))}

          {overflowTools.length > 0 && (
            <div ref={toolsRef} className="relative">
              <button
                type="button"
                onClick={() => setToolsOpen((v) => !v)}
                aria-expanded={toolsOpen}
                aria-haspopup="menu"
                className="h-8 px-3 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 font-medium text-xs rounded-lg border border-slate-200 dark:border-slate-700 shadow-2xs flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <span>More Tools</span>
                <ChevronDown size={13} />
              </button>
              {toolsOpen && (
                <div
                  role="menu"
                  className="absolute right-0 mt-1.5 w-48 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-xl py-1 z-50"
                >
                  {overflowTools.map((tool) => (
                    <button
                      key={tool.id || tool.label}
                      id={tool.id}
                      data-testid={tool.id}
                      type="button"
                      role="menuitem"
                      disabled={tool.disabled}
                      onClick={() => {
                        setToolsOpen(false);
                        tool.onClick();
                      }}
                      className="w-full text-left px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2 disabled:opacity-45 cursor-pointer"
                    >
                      {tool.icon}
                      <span>{tool.label}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {primaryAction && (
            <button
              id={primaryAction.id}
              data-testid={primaryAction.id}
              type="button"
              disabled={primaryAction.disabled}
              onClick={primaryAction.onClick}
              title={primaryAction.title || primaryAction.label}
              aria-label={primaryAction.ariaLabel || primaryAction.label}
              className="h-8 px-3.5 bg-[#F16906] hover:bg-[#d95b00] text-white font-bold text-xs rounded-lg shadow-xs flex items-center gap-1.5 transition-colors disabled:opacity-45 cursor-pointer"
            >
              {primaryAction.icon}
              <span>{primaryAction.label}</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
};
