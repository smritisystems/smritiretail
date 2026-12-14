/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 6.99.13
 * Created      : 2026-08-16
 * Modified     : 2026-10-25
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Navigation Rail (Persistent Global & Contextual Submenus)
 */

import React, { useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, X } from 'lucide-react';
import {
  BusinessContext,
  TransactionState,
  resolveNavigation,
  ContextualMenuItem,
} from './navigationResolver';
import { useLayoutEngine } from '../../layout_engine/layout_store';
import { filterContextualNavigation } from './navigationAccess';
import { REPORT_BUSINESS_AREAS } from '../reports/reportBusinessAreas';

export type NavRailState = 'EXPANDED' | 'COMPACT' | 'HIDDEN';

interface NavRailProps {
  railState: NavRailState;
  activeContext: BusinessContext;
  activeModuleId: string;
  documentId?: string;
  transactionState?: TransactionState;
  userRole?: string;
  isMobileDrawer?: boolean;
  onSelectModule: (moduleId: string) => void;
  onToggleRailState: () => void;
}

export const NavRail: React.FC<NavRailProps> = ({
  railState,
  activeContext,
  activeModuleId,
  documentId,
  transactionState,
  userRole,
  isMobileDrawer = false,
  onSelectModule,
  onToggleRailState,
}) => {
  const [isReportsExpanded, setIsReportsExpanded] = useState(true);
  const [isOtherModulesExpanded, setIsOtherModulesExpanded] = useState(false);
  const [activeSubActionId, setActiveSubActionId] = useState<string>('doc-overview');
  const { resolvedNavigationIds } = useLayoutEngine();

  if (railState === 'HIDDEN') {
    return null;
  }

  const isExpanded = railState === 'EXPANDED';

  // Resolve contextual navigation menu based on active context, document, and transaction state.
  const navData = resolveNavigation({
    context: activeContext,
    workspace: activeModuleId,
    documentId,
    transactionState,
    userRole,
    activeActionId: activeSubActionId,
  });

  const visibleNavigationItems = filterContextualNavigation(
    navData.items,
    activeModuleId,
    resolvedNavigationIds,
  );

  // Other persistent global categories (excluding current context)
  const otherCategories = (navData.globalCategories || []).filter(
    (c) => c.context !== activeContext && c.context !== 'launchpad',
  );

  const handleSubmenuActionClick = (actionId: string) => {
    setActiveSubActionId(actionId);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('smriti_contextual_action_selected', {
          detail: {
            actionId,
            documentId,
            transactionState,
            context: activeContext,
          },
        }),
      );
    }
  };

  return (
    <aside
      aria-label="Contextual navigation"
      className={`bg-theme-surface-2 border-r border-theme-border flex flex-col justify-between transition-all duration-200 motion-reduce:transition-none motion-reduce:duration-0 z-20 h-full select-none shrink-0 ${
        isExpanded ? 'w-64' : 'w-16'
      }`}
    >
      {/* Context Badge Header */}
      <div className="p-2.5 border-b border-theme-divider bg-theme-surface-1 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 truncate min-w-0">
          <div className="w-7 h-7 rounded-lg bg-theme-primary text-white flex items-center justify-center font-bold text-xs shrink-0 shadow-xs">
            <span className="material-symbols-outlined text-[18px]">{navData.contextIcon}</span>
          </div>
          {isExpanded && (
            <div className="truncate min-w-0">
              <span className="text-[10px] font-bold tracking-wider text-theme-muted uppercase block leading-tight">
                Active Context
              </span>
              <span className="text-xs font-bold text-theme-primary truncate block leading-tight">
                {navData.contextLabel}
              </span>
            </div>
          )}
        </div>
        {isExpanded && documentId && (
          <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-theme-selection text-theme-selection-text border border-theme-border shrink-0 uppercase font-semibold">
            {transactionState || 'DRAFT'}
          </span>
        )}
      </div>

      {/* Scrollable Navigation Items */}
      <div className="flex-1 overflow-y-auto overflow-x-hidden py-2 px-2 space-y-1">
        {visibleNavigationItems.map((item: ContextualMenuItem) => {
          const isActive = activeModuleId === item.id;
          const isDisabled = Boolean(item.disabled);
          const hasSubmenus = Boolean(item.submenus && item.submenus.length > 0);

          return (
            <div key={item.id} className="relative group/navitem">
              <button
                type="button"
                disabled={isDisabled}
                onClick={() => {
                  if (isDisabled) return;
                  onSelectModule(item.id);
                  if (item.id === 'report-designer') setIsReportsExpanded((prev) => !prev);
                }}
                title={
                  isDisabled
                    ? `${item.title} (${item.disabledReason || 'Action disabled'})`
                    : !isExpanded
                    ? item.title
                    : undefined
                }
                aria-label={`Open ${item.title}`}
                aria-current={isActive ? 'page' : undefined}
                className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-sm transition-all relative focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-theme-focus ${
                  isDisabled
                    ? 'opacity-40 bg-theme-surface-disabled text-theme-disabled cursor-not-allowed border border-dashed border-theme-border'
                    : isActive
                    ? 'bg-theme-primary text-white font-semibold shadow-xs'
                    : item.isNextBestAction
                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 font-semibold border border-emerald-500/25 hover:bg-emerald-500/25'
                    : 'text-theme-body hover:bg-theme-surface-hover hover:text-theme-primary'
                } ${!isExpanded ? 'justify-center px-0' : ''}`}
              >
                <span
                  className={`material-symbols-outlined text-[18px] shrink-0 ${
                    isDisabled
                      ? 'text-theme-disabled'
                      : isActive
                      ? 'text-white'
                      : item.isNextBestAction
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-theme-muted'
                  }`}
                >
                  {item.icon}
                </span>

                {isExpanded && (
                  <span className="truncate flex-1 text-left">{item.title}</span>
                )}

                {item.badgeCount !== undefined && item.badgeCount > 0 && (
                  <span
                    className={`text-[10px] font-bold px-1.5 py-0.2 rounded-full ${
                      isActive
                        ? 'bg-white text-theme-primary-active'
                        : 'bg-emerald-200 text-emerald-950'
                    } ${!isExpanded ? 'absolute top-1 right-1 text-[8px] px-1 py-0' : ''}`}
                  >
                    {item.badgeCount}
                  </span>
                )}
              </button>

              {/* Nested Contextual Document Submenu */}
              {hasSubmenus && isExpanded && (
                <div className="ml-6 mt-1 mb-1.5 pl-2.5 border-l-2 border-theme-primary/30 space-y-0.5">
                  <div className="px-2 py-0.5 text-[9px] font-mono font-bold uppercase tracking-wider text-theme-muted flex items-center justify-between">
                    <span>Document Actions</span>
                    {documentId && <span className="text-[8px] text-theme-primary truncate max-w-[80px]">{documentId}</span>}
                  </div>
                  {item.submenus!.map((subAction) => {
                    const isSubDisabled = Boolean(subAction.disabled);
                    const isSubActive = activeSubActionId === subAction.id;

                    return (
                      <button
                        key={subAction.id}
                        type="button"
                        disabled={isSubDisabled}
                        onClick={() => handleSubmenuActionClick(subAction.id)}
                        title={
                          isSubDisabled
                            ? `${subAction.title} (${subAction.disabledReason || 'Action unavailable'})`
                            : subAction.title
                        }
                        className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-md text-xs transition-colors text-left ${
                          isSubDisabled
                            ? 'opacity-35 text-theme-disabled cursor-not-allowed line-through'
                            : isSubActive
                            ? 'bg-theme-selection text-theme-selection-text font-semibold border border-theme-border'
                            : 'text-theme-body hover:bg-theme-surface-hover hover:text-theme-primary'
                        }`}
                      >
                        <span className="material-symbols-outlined text-[15px] shrink-0">
                          {subAction.icon}
                        </span>
                        <span className="truncate flex-1">{subAction.title}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {item.id === 'report-designer' && isActive && isExpanded && isReportsExpanded && (
                <div className="ml-8 mt-1 mb-2 pl-3 border-l border-theme-divider space-y-0.5">
                  <div className="px-2 py-1 text-[9px] font-bold uppercase tracking-wider text-theme-muted">
                    Reports by Business Area
                  </div>
                  {REPORT_BUSINESS_AREAS.map((studio) => (
                    <button
                      key={studio.id}
                      type="button"
                      onClick={() => {
                        window.dispatchEvent(
                          new CustomEvent('smriti_report_studio_select', {
                            detail: { studioId: studio.id },
                          }),
                        );
                        onSelectModule('report-designer');
                      }}
                      aria-label={`Open ${studio.label} report studio`}
                      className="w-full text-left px-2 py-1.5 rounded-md text-xs text-theme-body hover:bg-theme-surface-hover hover:text-theme-primary transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-theme-focus"
                    >
                      {studio.label}
                    </button>
                  ))}
                </div>
              )}

              {/* Disabled Action Explanation Tooltip */}
              {isDisabled && isExpanded && item.disabledReason && (
                <div className="hidden group-hover/navitem:block absolute left-2 top-full mt-1 bg-gray-900 text-white text-[10px] p-2 rounded-md shadow-lg z-50 max-w-xs">
                  {item.disabledReason}
                </div>
              )}
            </div>
          );
        })}

        {/* Persistent Global Navigation Accordion for Other Categories */}
        {isExpanded && otherCategories.length > 0 && (
          <div className="pt-2 mt-2 border-t border-theme-divider space-y-1">
            <button
              type="button"
              onClick={() => setIsOtherModulesExpanded((prev) => !prev)}
              className="w-full flex items-center justify-between px-2 py-1 text-[10px] font-mono font-bold uppercase text-theme-muted hover:text-theme-primary"
            >
              <span>Other Global Modules</span>
              {isOtherModulesExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            </button>

            {isOtherModulesExpanded && (
              <div className="space-y-1 pl-1">
                {otherCategories.map((cat) => (
                  <div key={cat.context} className="space-y-0.5">
                    <span className="text-[9px] font-bold text-theme-muted uppercase tracking-wider block px-1.5 pt-1">
                      {cat.label}
                    </span>
                    {cat.workspaces.filter((w) => w.id !== 'launchpad').map((ws) => (
                      <button
                        key={ws.id}
                        type="button"
                        onClick={() => onSelectModule(ws.id)}
                        className={`w-full flex items-center gap-2 px-2 py-1 rounded text-xs transition-colors ${
                          activeModuleId === ws.id
                            ? 'bg-theme-primary text-white font-medium'
                            : 'text-theme-body hover:bg-theme-surface-hover'
                        }`}
                      >
                        <span className="material-symbols-outlined text-[14px]">{ws.icon}</span>
                        <span className="truncate">{ws.title}</span>
                      </button>
                    ))}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Rail Footer Toggle */}
      <div className="p-2 border-t border-theme-divider bg-theme-surface-1 flex items-center justify-between">
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={onToggleRailState}
          aria-label={
            isMobileDrawer
              ? 'Close navigation menu'
              : isExpanded
              ? 'Collapse navigation rail'
              : 'Expand navigation rail'
          }
          title={
            isMobileDrawer
              ? 'Close navigation menu'
              : isExpanded
              ? 'Collapse navigation rail'
              : 'Expand navigation rail'
          }
          aria-expanded={isMobileDrawer ? undefined : isExpanded}
          aria-controls="workspace-navigation"
          className="w-full flex items-center justify-center gap-2 py-1.5 text-xs text-theme-muted hover:bg-theme-surface-hover hover:text-theme-primary rounded-md transition-colors font-medium cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-theme-focus"
        >
          {isMobileDrawer ? (
            <X size={16} />
          ) : isExpanded ? (
            <ChevronLeft size={16} />
          ) : (
            <ChevronRight size={16} />
          )}
          {isExpanded && <span>{isMobileDrawer ? 'Close Menu' : 'Collapse Menu'}</span>}
        </button>
      </div>
    </aside>
  );
};
