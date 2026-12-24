/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 6.99.1
 * Created      : 2026-08-16
 * Modified     : 2026-10-24
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Application Shell Layer (UX Mode Sensitive NavRail)
 */

import React, { useState, useEffect, useRef } from 'react';
import { GlobalHeader } from './GlobalHeader';
import { NavRail } from './NavRail';
import { BusinessContext, TransactionState } from './navigationResolver';
import { WorkspaceStatusBar } from './WorkspaceStatusBar';
import { SharedStatusStrip } from './SharedStatusStrip';
import { BreadcrumbProvider } from '../../navigation/breadcrumb/index.ts';
import { useLayoutEngine } from '../../layout_engine/layout_store.tsx';
import { isRegionAllowed } from '../../layout_engine/shellLayout.ts';

const TABLET_BREAKPOINT_PX = 1024;

function applyInertState(element: HTMLElement | null, inert: boolean): void {
  if (!element) return;
  if (inert) {
    element.setAttribute('inert', '');
  } else {
    element.removeAttribute('inert');
  }
  (element as HTMLElement & { inert?: boolean }).inert = inert;
}

interface AppShellProps {
  activeModuleId: string;
  activeModuleTitle: string;
  activeContext?: BusinessContext;
  documentId?: string;
  transactionState?: TransactionState;
  onSelectModule: (moduleId: string) => void;
  navigationHistory?: string[];
  onNavigateBack?: () => void;
  onNavigateHome: () => void;
  onLogout?: () => void;
  userName?: string;
  userRole?: string;
  zeroChromeFocus?: boolean;
  hideDesktopSidebar?: boolean;
  children: React.ReactNode;
}

const mapModuleToContext = (moduleId: string): BusinessContext => {
  if (['sales', 'crm', 'tax-invoice-print', 'ewaybill-management'].includes(moduleId)) {
    return 'sales';
  }
  if (['purchase', 'grn', 'supplier-mgmt', 'vendor-360', 'vendor-master', 'vendors', 'approval-matrix', 'procurement-visual-reports', 'procurement-reports', 'purchase-visual-reports'].includes(moduleId)) {
    return 'purchase';
  }
  if (['stock-ledger', 'barcode', 'inventory', 'terms-engine', 'price-revision'].includes(moduleId)) {
    return 'inventory';
  }
  if (['item-master', 'item-create-grid', 'customer-master', 'masters', 'document-series', 'databridge', 'data-bridge'].includes(moduleId)) {
    return 'masters';
  }
  if (['report-designer', 'visual-reports', 'visual-dashboard', 'business-ledger', 'audit-logs', 'accounting-sync', 'data-exchange'].includes(moduleId)) {
    return 'reports';
  }
  if (['staff-management', 'dev-tracker', 'wiki', 'about-smriti', 'legacy-migration', 'system-parameters', 'parameters-studio', 'sys-params', 'database-manager'].includes(moduleId)) {
    return 'system';
  }

  return 'launchpad';
};

export const AppShell: React.FC<AppShellProps> = ({
  activeModuleId,
  activeModuleTitle,
  activeContext,
  documentId,
  transactionState,
  onSelectModule,
  navigationHistory = [],
  onNavigateBack,
  onNavigateHome,
  onLogout,
  userName,
  userRole,
  zeroChromeFocus = false,
  hideDesktopSidebar = false,
  children,
}) => {
  const {
    uxMode,
    reloadResolvedMenus,
    setActiveLayoutModuleId,
    getShellLayoutForModule,
    getModuleManifest,
    setRegionState,
    cycleRegionState,
    toggleFocusMode,
    isFocusMode: storeFocusMode,
  } = useLayoutEngine();

  useEffect(() => {
    setActiveLayoutModuleId(activeModuleId);
  }, [activeModuleId, setActiveLayoutModuleId]);

  const hideNavRailForClassic = uxMode === 'classic' && (
    activeModuleId === 'dashboard' ||
    activeModuleId === 'billing-workspace' ||
    activeModuleId === 'pos' ||
    activeModuleId === 'launchpad' ||
    activeModuleId === 'workspaces'
  );

  const resolvedManifest = getModuleManifest(activeModuleId);
  const resolvedShellLayout = getShellLayoutForModule(activeModuleId);
  const sidebarState = resolvedShellLayout.sidebar;
  const topBarState = resolvedShellLayout.topBar;
  const bottomBarState = resolvedShellLayout.bottomBar;

  const sidebarAllowed = isRegionAllowed(resolvedManifest, 'sidebar');
  const topBarAllowed = isRegionAllowed(resolvedManifest, 'topBar');
  const bottomBarAllowed = isRegionAllowed(resolvedManifest, 'bottomBar');
  const isAnyFocusAllowed = sidebarAllowed || topBarAllowed || bottomBarAllowed;
  const isFocusMode = storeFocusMode || (
    sidebarState === 'hidden' && topBarState === 'hidden' && bottomBarState === 'hidden'
  );

  const [isMobileViewport, setIsMobileViewport] = useState(() =>
    typeof window !== 'undefined' && window.innerWidth <= TABLET_BREAKPOINT_PX,
  );
  const [isMobileNavOpen, setIsMobileNavOpen] = useState(false);
  const mobileNavigationRef = useRef<HTMLDivElement | null>(null);
  const topBarRegionRef = useRef<HTMLDivElement | null>(null);
  const railRegionRef = useRef<HTMLDivElement | null>(null);
  const bottomBarRegionRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (userName?.trim() || userRole?.trim()) {
      void reloadResolvedMenus();
    }
  }, [userName, userRole, reloadResolvedMenus]);

  useEffect(() => {
    const updateViewport = () => {
      const isCompact = window.innerWidth <= TABLET_BREAKPOINT_PX;
      setIsMobileViewport(isCompact);
      if (!isCompact) setIsMobileNavOpen(false);
    };
    updateViewport();
    window.addEventListener('resize', updateViewport);
    return () => window.removeEventListener('resize', updateViewport);
  }, []);

  useEffect(() => {
    if (!isMobileNavOpen) return;
    const previouslyFocused = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
    const drawer = mobileNavigationRef.current;
    const getFocusableItems = () => Array.from(
      drawer?.querySelectorAll<HTMLElement>(
        'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
      ) ?? [],
    ).filter((element) => element.getClientRects().length > 0);

    const focusFrame = window.requestAnimationFrame(() => {
      const activeNavigationItem = drawer?.querySelector<HTMLElement>('[aria-current="page"]');
      (activeNavigationItem ?? getFocusableItems()[0] ?? drawer)?.focus();
    });

    const handleDrawerKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setIsMobileNavOpen(false);
        return;
      }
      if (event.key !== 'Tab') return;

      const focusableItems = getFocusableItems();
      const first = focusableItems[0];
      const last = focusableItems[focusableItems.length - 1];
      if (!first || !last) {
        event.preventDefault();
        drawer?.focus();
        return;
      }

      const focusIsOutsideDrawer = !drawer?.contains(document.activeElement);
      if (event.shiftKey && (document.activeElement === first || focusIsOutsideDrawer)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || focusIsOutsideDrawer)) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleDrawerKeyDown);
    return () => {
      window.cancelAnimationFrame(focusFrame);
      document.removeEventListener('keydown', handleDrawerKeyDown);
      if (previouslyFocused?.isConnected) previouslyFocused.focus();
    };
  }, [isMobileNavOpen]);

  const handleToggleNavRail = () => {
    if (!sidebarAllowed) {
      return;
    }
    if (isMobileViewport) {
      if (sidebarState === 'hidden') {
        setRegionState('sidebar', 'expanded', activeModuleId);
        setIsMobileNavOpen(true);
        return;
      }
      setIsMobileNavOpen((open) => !open);
      return;
    }
    if (sidebarState === 'expanded') {
      setRegionState('sidebar', 'collapsed', activeModuleId);
    } else {
      setRegionState('sidebar', 'expanded', activeModuleId);
    }
  };

  const handleToggleFocusMode = () => {
    if (!isAnyFocusAllowed) {
      return;
    }
    setIsMobileNavOpen(false);
    toggleFocusMode(activeModuleId);
  };

  const handleCycleTopBar = () => {
    if (!topBarAllowed) return;
    cycleRegionState('topBar', activeModuleId);
  };

  const handleCycleBottomBar = () => {
    if (!bottomBarAllowed) return;
    cycleRegionState('bottomBar', activeModuleId);
  };

  const resolvedContext = activeContext || mapModuleToContext(activeModuleId);
  const canNavigateBack = navigationHistory.length > 1;
  const handleNavModuleSelect = (moduleId: string) => {
    onSelectModule(moduleId);
    setIsMobileNavOpen(false);
  };

  useEffect(() => {
    if (!zeroChromeFocus) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.altKey && event.key === 'Escape') {
        event.preventDefault();
        onNavigateHome();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [zeroChromeFocus, onNavigateHome]);

  const isTopBarHidden = !zeroChromeFocus && topBarState === 'hidden';
  const isRailHidden = !zeroChromeFocus && (
    (hideDesktopSidebar && !isMobileViewport) ||
    hideNavRailForClassic ||
    (!isMobileViewport && sidebarState === 'hidden') ||
    (isMobileViewport && !sidebarAllowed && sidebarState === 'hidden')
  );
  const isBottomBarHidden = !zeroChromeFocus && bottomBarState === 'hidden';

  useEffect(() => {
    applyInertState(topBarRegionRef.current, zeroChromeFocus || isTopBarHidden);
  }, [zeroChromeFocus, isTopBarHidden]);

  useEffect(() => {
    applyInertState(railRegionRef.current, zeroChromeFocus || isRailHidden);
  }, [zeroChromeFocus, isRailHidden]);

  useEffect(() => {
    applyInertState(bottomBarRegionRef.current, zeroChromeFocus || isBottomBarHidden);
  }, [zeroChromeFocus, isBottomBarHidden]);

  return (
    <BreadcrumbProvider
      activeModuleId={activeModuleId}
      userRole={userRole}
      onNavigate={onSelectModule}
    >
      <div
        data-shell-root="true"
        data-kiosk-locked={resolvedManifest.kioskLock?.locked ? 'true' : undefined}
        data-viewport-mode={isMobileViewport ? 'compact' : 'desktop'}
        data-testid={zeroChromeFocus ? 'appshell-zero-chrome-focus' : 'appshell-standard'}
        className="flex flex-col h-screen w-screen overflow-hidden bg-[#f8f9ff] dark:bg-[#121721] text-[#0b1c30] dark:text-[#f8fafc] font-sans antialiased"
      >
        {/* Top Header Chrome Region — unmounted in zeroChromeFocus; preserved with CSS + stable inert ref when hidden */}
        <div
          ref={topBarRegionRef}
          id="workspace-top-bar"
          data-shell-region="topBar"
          data-region-state={topBarState}
          aria-hidden={zeroChromeFocus || isTopBarHidden ? true : undefined}
          className={zeroChromeFocus || isTopBarHidden ? 'hidden h-0 overflow-hidden pointer-events-none shrink-0' : 'shrink-0'}
        >
          {!zeroChromeFocus && (
            <GlobalHeader
              activeModuleId={activeModuleId}
              activeModuleTitle={activeModuleTitle}
              onNavigateHome={onNavigateHome}
              onNavigateBack={onNavigateBack}
              canNavigateBack={canNavigateBack}
              onToggleNavRail={handleToggleNavRail}
              isNavRailCollapsed={sidebarState === 'collapsed' || sidebarState === 'hidden'}
              showNavigationToggle={(!hideDesktopSidebar || isMobileViewport) && !hideNavRailForClassic && sidebarAllowed}
              isMobileViewport={isMobileViewport}
              isMobileNavOpen={isMobileNavOpen}
              isFocusMode={isFocusMode}
              onToggleFocusMode={handleToggleFocusMode}
              onSelectModule={onSelectModule}
              onLogout={onLogout}
              userName={userName}
              userRole={userRole}
              topBarState={topBarState}
              onToggleTopBar={handleCycleTopBar}
              isTopBarLocked={!topBarAllowed}
              isFocusLocked={!isAnyFocusAllowed}
            />
          )}
        </div>

        {/* Outside Top Edge Reveal / Focus Exit Handle (always outside inert wrapper) */}
        {!zeroChromeFocus && isTopBarHidden && (topBarAllowed || (isFocusMode && isAnyFocusAllowed)) && (
          <div
            data-shell-edge="topBar"
            className="bg-[#24389c] text-white h-8 px-3 flex items-center justify-between border-b border-[#3f51b5] text-xs font-medium z-30 select-none shrink-0"
          >
            <div className="flex items-center gap-2">
              <span className="bg-[#abf4ac] text-[#002107] text-[10px] font-bold px-2 py-0.5 rounded-md">
                {isFocusMode ? 'FOCUS MODE' : 'HEADER HIDDEN'}
              </span>
              <span className="font-semibold">{activeModuleTitle}</span>
            </div>
            <div className="flex items-center gap-2">
              {topBarAllowed && (
                <button
                  type="button"
                  data-shell-reveal="topBar"
                  aria-controls="workspace-top-bar"
                  aria-expanded={false}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => setRegionState('topBar', 'expanded', activeModuleId)}
                  className="text-xs text-indigo-100 hover:text-white bg-white/10 hover:bg-white/20 px-2 py-0.5 rounded-md cursor-pointer"
                >
                  Reveal Header
                </button>
              )}
              {isFocusMode && isAnyFocusAllowed && (
                <button
                  type="button"
                  data-shell-toggle="exit-focus"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={handleToggleFocusMode}
                  className="bg-[#3f51b5] hover:bg-indigo-600 text-white text-xs px-2.5 py-0.5 rounded-md flex items-center gap-1 font-semibold cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[16px]">fullscreen_exit</span> Exit Focus
                </button>
              )}
            </div>
          </div>
        )}

        {/* Main Content Body — single invariant wrapper keeping rail slot + <main> fixed */}
        <div className="flex-1 flex min-h-0 overflow-hidden relative">
          {/* Edge Reveal Trigger for hidden sidebar (outside inert wrapper) */}
          {!zeroChromeFocus && !hideDesktopSidebar && !hideNavRailForClassic && isRailHidden && sidebarAllowed && (
            <button
              type="button"
              data-shell-reveal="sidebar"
              aria-controls="workspace-navigation"
              aria-expanded={false}
              aria-label="Reveal navigation sidebar"
              title="Reveal navigation sidebar"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                setRegionState('sidebar', 'expanded', activeModuleId);
                if (isMobileViewport) setIsMobileNavOpen(true);
              }}
              className="fixed left-0 top-1/2 -translate-y-1/2 z-30 h-14 w-2.5 hover:w-5 focus:w-5 bg-theme-primary/80 hover:bg-theme-primary text-white rounded-r-md flex items-center justify-center shadow-md transition-all duration-150 motion-reduce:transition-none cursor-pointer"
            >
              <span className="sr-only">Reveal navigation sidebar</span>
            </button>
          )}

          {/* User-collapsible Navigation Rail Region:
              unmounted in zeroChromeFocus; preserved with CSS + stable inert ref during interactive hide */}
          <div
            ref={railRegionRef}
            aria-hidden={zeroChromeFocus || isRailHidden ? true : undefined}
            data-shell-region="rail"
            data-region-state={sidebarState}
            className={zeroChromeFocus || isRailHidden ? 'hidden w-0 h-0 overflow-hidden pointer-events-none shrink-0' : 'relative h-full shrink-0'}
          >
            {!zeroChromeFocus && !hideNavRailForClassic && (
              <>
                <button
                  type="button"
                  aria-label="Close navigation drawer"
                  aria-hidden="true"
                  tabIndex={-1}
                  className={!isRailHidden && isMobileViewport && isMobileNavOpen
                    ? 'fixed left-0 right-0 top-12 bottom-8 z-30 bg-slate-950/40'
                    : 'hidden'}
                  onClick={() => setIsMobileNavOpen(false)}
                />
                <div
                  ref={mobileNavigationRef}
                  id="workspace-navigation"
                  aria-hidden={isRailHidden || (isMobileViewport && !isMobileNavOpen)}
                  role={!isRailHidden && isMobileViewport && isMobileNavOpen ? 'dialog' : undefined}
                  aria-modal={!isRailHidden && isMobileViewport && isMobileNavOpen ? true : undefined}
                  aria-label={!isRailHidden && isMobileViewport && isMobileNavOpen ? 'Workspace navigation' : undefined}
                  tabIndex={!isRailHidden && isMobileViewport && isMobileNavOpen ? -1 : undefined}
                  className={isMobileViewport
                    ? `fixed left-0 top-12 bottom-8 z-40 h-auto shadow-2xl ${!isRailHidden && isMobileNavOpen ? 'block' : 'hidden'}`
                    : 'relative h-full shrink-0'}
                >
                  <NavRail
                    railState={isMobileViewport ? 'EXPANDED' : (sidebarState === 'expanded' ? 'EXPANDED' : 'COMPACT')}
                    activeContext={resolvedContext}
                    activeModuleId={activeModuleId}
                    documentId={documentId}
                    transactionState={transactionState}
                    userRole={userRole}
                    isMobileDrawer={isMobileViewport}
                    onSelectModule={handleNavModuleSelect}
                    onToggleRailState={handleToggleNavRail}
                  />
                </div>
              </>
            )}
          </div>

          {/* Workspace Canvas Area — permanently fixed slot, never remounted on zeroChromeFocus or region toggle */}
          <main
            aria-hidden={!zeroChromeFocus && isMobileViewport && isMobileNavOpen ? true : undefined}
            className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden bg-[#f8f9ff] dark:bg-[#121721] relative"
          >
            {children}
          </main>
        </div>

        {/* Bottom Status Bar Chrome Region — unmounted in zeroChromeFocus; preserved with CSS + stable inert ref when hidden */}
        <div
          ref={bottomBarRegionRef}
          id="workspace-bottom-bar"
          data-shell-region="bottomBar"
          data-region-state={bottomBarState}
          aria-hidden={zeroChromeFocus || isBottomBarHidden || (isMobileViewport && isMobileNavOpen) ? true : undefined}
          className={zeroChromeFocus || isBottomBarHidden ? 'hidden h-0 overflow-hidden pointer-events-none shrink-0' : 'shrink-0'}
        >
          {!zeroChromeFocus && (
            <WorkspaceStatusBar
              activeModuleTitle={activeModuleTitle}
              userName={userName}
              userRole={userRole}
              isCompact={bottomBarState === 'collapsed'}
              onCycleBottomBar={handleCycleBottomBar}
              isBottomBarLocked={!bottomBarAllowed}
            />
          )}
        </div>

        {/* Bottom Edge Reveal Handle when bottomBar is hidden interactively */}
        {!zeroChromeFocus && isBottomBarHidden && bottomBarAllowed && (
          <button
            type="button"
            data-shell-reveal="bottomBar"
            aria-controls="workspace-bottom-bar"
            aria-expanded={false}
            aria-label="Reveal bottom bar"
            title="Reveal bottom bar"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setRegionState('bottomBar', 'expanded', activeModuleId)}
            className="fixed bottom-7 left-1/2 -translate-x-1/2 z-30 h-2.5 hover:h-5 focus:h-5 px-4 bg-[#eef3fa] dark:bg-slate-900 border-x border-t border-[#c7d2e4] dark:border-slate-700 text-[#475569] dark:text-slate-300 rounded-t-md text-[10px] font-mono shadow-sm transition-all duration-150 motion-reduce:transition-none cursor-pointer"
          >
            <span className="sr-only">Reveal bottom bar</span>
          </button>
        )}

        {/* Shared Non-Hideable Status Strip (always visible in interactive shell; force-expands on alerts) */}
        {!zeroChromeFocus && (
          <SharedStatusStrip
            activeModuleId={activeModuleId}
            source="shell"
          />
        )}
      </div>
    </BreadcrumbProvider>
  );
};
