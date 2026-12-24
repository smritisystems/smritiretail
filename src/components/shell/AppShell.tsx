/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 7.3.0
 * Created      : 2026-08-16
 * Modified     : 2026-12-24
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Application Shell Layer (Sidebar-Free Progressive Top-Bar Architecture)
 */

import React, { useState, useEffect, useRef } from "react";
import { GlobalHeader } from "./GlobalHeader";
import { WorkspaceStatusBar } from "./WorkspaceStatusBar";
import { SharedStatusStrip } from "./SharedStatusStrip";
import { BreadcrumbProvider } from "../../navigation/breadcrumb/index.ts";
import { useLayoutEngine } from "../../layout_engine/layout_store.tsx";
import { isRegionAllowed } from "../../layout_engine/shellLayout.ts";

const TABLET_BREAKPOINT_PX = 1024;

function applyInertState(element: HTMLElement | null, inert: boolean): void {
  if (!element) return;
  if (inert) {
    element.setAttribute("inert", "");
  } else {
    element.removeAttribute("inert");
  }
  (element as HTMLElement & { inert?: boolean }).inert = inert;
}

interface AppShellProps {
  activeModuleId: string;
  activeModuleTitle: string;
  activeContext?: unknown;
  documentId?: string;
  transactionState?: unknown;
  onSelectModule: (moduleId: string) => void;
  navigationHistory?: string[];
  onNavigateBack?: () => void;
  onNavigateHome: () => void;
  onLogout?: () => void;
  userName?: string;
  userRole?: string;
  zeroChromeFocus?: boolean;
  children: React.ReactNode;
}

export const AppShell: React.FC<AppShellProps> = ({
  activeModuleId,
  activeModuleTitle,
  onSelectModule,
  navigationHistory = [],
  onNavigateBack,
  onNavigateHome,
  onLogout,
  userName,
  userRole,
  zeroChromeFocus = false,
  children,
}) => {
  const {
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

  const resolvedManifest = getModuleManifest(activeModuleId);
  const resolvedShellLayout = getShellLayoutForModule(activeModuleId);
  const topBarState = resolvedShellLayout.topBar;
  const bottomBarState = resolvedShellLayout.bottomBar;

  const topBarAllowed = isRegionAllowed(resolvedManifest, "topBar");
  const bottomBarAllowed = isRegionAllowed(resolvedManifest, "bottomBar");
  const isAnyFocusAllowed = topBarAllowed || bottomBarAllowed;
  const isFocusMode =
    storeFocusMode || (topBarState === "hidden" && bottomBarState === "hidden");

  const [isMobileViewport, setIsMobileViewport] = useState(() =>
    typeof window !== "undefined" && window.innerWidth <= TABLET_BREAKPOINT_PX,
  );
  const topBarRegionRef = useRef<HTMLDivElement | null>(null);
  const bottomBarRegionRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (userName?.trim() || userRole?.trim()) {
      void reloadResolvedMenus();
    }
  }, [userName, userRole, reloadResolvedMenus]);

  useEffect(() => {
    const updateViewport = () => {
      setIsMobileViewport(window.innerWidth <= TABLET_BREAKPOINT_PX);
    };
    updateViewport();
    window.addEventListener("resize", updateViewport);
    return () => window.removeEventListener("resize", updateViewport);
  }, []);

  const handleToggleFocusMode = () => {
    if (!isAnyFocusAllowed) return;
    toggleFocusMode(activeModuleId);
  };

  const handleCycleTopBar = () => {
    if (!topBarAllowed) return;
    cycleRegionState("topBar", activeModuleId);
  };

  const handleCycleBottomBar = () => {
    if (!bottomBarAllowed) return;
    cycleRegionState("bottomBar", activeModuleId);
  };

  const canNavigateBack = navigationHistory.length > 1;

  useEffect(() => {
    if (!zeroChromeFocus) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.altKey && event.key === "Escape") {
        event.preventDefault();
        onNavigateHome();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [zeroChromeFocus, onNavigateHome]);

  const isTopBarHidden = !zeroChromeFocus && topBarState === "hidden";
  const isBottomBarHidden = !zeroChromeFocus && bottomBarState === "hidden";

  useEffect(() => {
    applyInertState(topBarRegionRef.current, zeroChromeFocus || isTopBarHidden);
  }, [zeroChromeFocus, isTopBarHidden]);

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
        data-kiosk-locked={resolvedManifest.kioskLock?.locked ? "true" : undefined}
        data-viewport-mode={isMobileViewport ? "compact" : "desktop"}
        data-testid={zeroChromeFocus ? "appshell-zero-chrome-focus" : "appshell-standard"}
        className="flex flex-col h-screen w-screen overflow-hidden bg-[#f8f9ff] dark:bg-[#121721] text-[#0b1c30] dark:text-[#f8fafc] font-sans antialiased"
      >
        {/* Top Header Chrome Region */}
        <div
          ref={topBarRegionRef}
          id="workspace-top-bar"
          data-shell-region="topBar"
          data-region-state={topBarState}
          aria-hidden={zeroChromeFocus || isTopBarHidden ? true : undefined}
          className={
            zeroChromeFocus || isTopBarHidden
              ? "hidden h-0 overflow-hidden pointer-events-none shrink-0"
              : "shrink-0"
          }
        >
          {!zeroChromeFocus && (
            <GlobalHeader
              activeModuleId={activeModuleId}
              activeModuleTitle={activeModuleTitle}
              onNavigateHome={onNavigateHome}
              onNavigateBack={onNavigateBack}
              canNavigateBack={canNavigateBack}
              isMobileViewport={isMobileViewport}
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

        {/* Outside Top Edge Reveal / Focus Exit Handle */}
        {!zeroChromeFocus && isTopBarHidden && (topBarAllowed || (isFocusMode && isAnyFocusAllowed)) && (
          <div
            data-shell-edge="topBar"
            className="bg-[#24389c] text-white h-8 px-3 flex items-center justify-between border-b border-[#3f51b5] text-xs font-medium z-30 select-none shrink-0"
          >
            <div className="flex items-center gap-2">
              <span className="bg-[#abf4ac] text-[#002107] text-[10px] font-bold px-2 py-0.5 rounded-md">
                {isFocusMode ? "FOCUS MODE" : "HEADER HIDDEN"}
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
                  onClick={() => setRegionState("topBar", "expanded", activeModuleId)}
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

        {/* Full-Width 100% Viewport Workspace Canvas (Zero Sidebar) */}
        <div className="flex-1 flex min-h-0 overflow-hidden relative">
          <main className="flex-1 flex flex-col w-full min-w-0 min-h-0 overflow-hidden bg-[#f8f9ff] dark:bg-[#121721] relative">
            {children}
          </main>
        </div>

        {/* Bottom Status Bar Chrome Region */}
        <div
          ref={bottomBarRegionRef}
          id="workspace-bottom-bar"
          data-shell-region="bottomBar"
          data-region-state={bottomBarState}
          aria-hidden={zeroChromeFocus || isBottomBarHidden ? true : undefined}
          className={
            zeroChromeFocus || isBottomBarHidden
              ? "hidden h-0 overflow-hidden pointer-events-none shrink-0"
              : "shrink-0"
          }
        >
          {!zeroChromeFocus && (
            <WorkspaceStatusBar
              activeModuleTitle={activeModuleTitle}
              userName={userName}
              userRole={userRole}
              isCompact={bottomBarState === "collapsed"}
              onCycleBottomBar={handleCycleBottomBar}
              isBottomBarLocked={!bottomBarAllowed}
            />
          )}
        </div>

        {/* Bottom Edge Reveal Handle */}
        {!zeroChromeFocus && isBottomBarHidden && bottomBarAllowed && (
          <button
            type="button"
            data-shell-reveal="bottomBar"
            aria-controls="workspace-bottom-bar"
            aria-expanded={false}
            aria-label="Reveal bottom bar"
            title="Reveal bottom bar"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setRegionState("bottomBar", "expanded", activeModuleId)}
            className="fixed bottom-7 left-1/2 -translate-x-1/2 z-30 h-2.5 hover:h-5 focus:h-5 px-4 bg-[#eef3fa] dark:bg-slate-900 border-x border-t border-[#c7d2e4] dark:border-slate-700 text-[#475569] dark:text-slate-300 rounded-t-md text-[10px] font-mono shadow-sm transition-all duration-150 motion-reduce:transition-none cursor-pointer"
          >
            <span className="sr-only">Reveal bottom bar</span>
          </button>
        )}

        {/* Shared Non-Hideable Status Strip */}
        {!zeroChromeFocus && <SharedStatusStrip activeModuleId={activeModuleId} source="shell" />}
      </div>
    </BreadcrumbProvider>
  );
};
