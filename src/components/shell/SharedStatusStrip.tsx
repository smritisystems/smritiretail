/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 7.2.0
 * Created      : 2026-12-14
 * Modified     : 2026-12-14
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Internal — Non-Hideable Shared Operational Status Strip (Session 3c)
 * Capability    : @SmritiCapability("SHELL", "SHARED_STATUS_STRIP")
 */

import React, { useEffect, useState } from "react";
import { AlertTriangle, ChevronDown, ChevronUp, RefreshCw, ShieldAlert, Wifi, WifiOff } from "lucide-react";
import type { POSProfile, Shift } from "../../types.js";
import {
  ProPosOfflineSyncEngine,
  useOfflineSyncStatus,
} from "../../sync/ProPosOfflineSyncEngine.ts";
import { useOptionalLayoutEngine, type StatusStripState } from "../../layout_engine/layout_store.tsx";
import { BILLING_LAYOUT_MODULE_IDS } from "../../layout_engine/shellLayout.ts";
import {
  getShellTelemetrySnapshot,
  resolveLiveShiftRegisterState,
  subscribeShellTelemetry,
  type ShellTelemetrySnapshot,
} from "../../layout_engine/shellTelemetry.ts";

export interface SharedStatusStripProps {
  activeModuleId?: string;
  shifts?: Shift[] | null;
  profiles?: POSProfile[] | null;
  isOnline?: boolean;
  sessionWarningOpen?: boolean;
  sessionRemainingSeconds?: number;
  sessionExpired?: boolean;
  source?: "shell" | "standalone";
  onRetrySync?: () => Promise<void> | void;
  onReauthenticate?: () => void;
}

export const SharedStatusStrip: React.FC<SharedStatusStripProps> = ({
  activeModuleId = "dashboard",
  shifts: shiftsProp,
  profiles: profilesProp,
  isOnline: isOnlineProp,
  sessionWarningOpen: sessionWarningProp,
  sessionRemainingSeconds: sessionRemainingProp,
  sessionExpired: sessionExpiredProp,
  source = "shell",
  onRetrySync,
  onReauthenticate,
}) => {
  const layoutEngine = useOptionalLayoutEngine();
  const [fallbackStripState, setFallbackStripState] = useState<StatusStripState>(() =>
    BILLING_LAYOUT_MODULE_IDS.has(activeModuleId) ? "collapsed" : "expanded",
  );
  const [browserOnline, setBrowserOnline] = useState<boolean>(() =>
    typeof navigator !== "undefined" ? navigator.onLine : true,
  );
  const syncStats = useOfflineSyncStatus();
  const [telemetry, setTelemetry] = useState<ShellTelemetrySnapshot>(() =>
    getShellTelemetrySnapshot(),
  );
  const [channelSessionExpired, setChannelSessionExpired] = useState<boolean>(false);
  const [isRetryingSync, setIsRetryingSync] = useState<boolean>(false);

  useEffect(() => {
    const unsubscribeTelemetry = subscribeShellTelemetry((snapshot) => {
      setTelemetry(snapshot);
      if (snapshot.isAuthenticated) {
        setChannelSessionExpired(false);
      }
    });

    const handleOnline = () => setBrowserOnline(true);
    const handleOffline = () => setBrowserOnline(false);
    const handleSessionCleared = () => setChannelSessionExpired(true);

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    window.addEventListener("smriti_auth_session_cleared", handleSessionCleared);

    let channel: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== "undefined") {
      try {
        channel = new BroadcastChannel("smriti_session_sync");
        channel.onmessage = (event) => {
          const msg = event.data as { type?: string };
          if (msg?.type === "LOGOUT") {
            setChannelSessionExpired(true);
          }
        };
      } catch {
        channel = null;
      }
    }

    return () => {
      unsubscribeTelemetry();
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("smriti_auth_session_cleared", handleSessionCleared);
      if (channel) {
        channel.close();
      }
    };
  }, []);

  const effectiveOnline = isOnlineProp !== undefined ? isOnlineProp : browserOnline;
  const effectiveShifts = shiftsProp !== undefined ? shiftsProp : telemetry.shifts;
  const effectiveProfiles = profilesProp !== undefined ? profilesProp : telemetry.profiles;
  const shiftRegister = resolveLiveShiftRegisterState(effectiveShifts, effectiveProfiles);

  const sessionExpiringSoon =
    sessionWarningProp !== undefined ? sessionWarningProp : telemetry.sessionWarningOpen;
  const remainingSeconds =
    sessionRemainingProp !== undefined ? sessionRemainingProp : telemetry.sessionRemainingSeconds;
  const sessionExpired =
    (sessionExpiredProp !== undefined ? sessionExpiredProp : telemetry.sessionExpired) ||
    channelSessionExpired;

  const stalledSyncCount = syncStats.needs_review + syncStats.rejected + syncStats.failed;
  const stalledSyncQueue = stalledSyncCount > 0;
  const offline = !effectiveOnline;
  const criticalLock =
    offline ||
    sessionExpiringSoon ||
    sessionExpired ||
    stalledSyncQueue ||
    shiftRegister.isUnavailable;

  const preferredStripState: StatusStripState = layoutEngine
    ? layoutEngine.getShellLayoutForModule(activeModuleId).statusStrip ?? "expanded"
    : fallbackStripState;
  const resolvedMode: StatusStripState = criticalLock ? "expanded" : preferredStripState;

  const handleToggleCollapse = () => {
    if (criticalLock) return;
    if (layoutEngine) {
      layoutEngine.toggleStatusStripState(activeModuleId);
      return;
    }
    setFallbackStripState((prev) => (prev === "expanded" ? "collapsed" : "expanded"));
  };

  const handleRetrySync = async () => {
    if (isRetryingSync) return;
    setIsRetryingSync(true);
    try {
      if (onRetrySync) {
        await onRetrySync();
      } else {
        await ProPosOfflineSyncEngine.flushSyncBatch();
      }
    } finally {
      setIsRetryingSync(false);
    }
  };

  const handleReauth = () => {
    if (onReauthenticate) {
      onReauthenticate();
    } else if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("smriti_request_reauth"));
    }
  };

  const alerts: string[] = [];
  if (offline) alerts.push(`Offline — queued: ${syncStats.queued}`);
  if (stalledSyncQueue) {
    const errTimestampLabel = syncStats.lastErrorTimestamp
      ? ` · Last error ${syncStats.lastErrorTimestamp}`
      : "";
    alerts.push(
      `Sync stalled (${syncStats.needs_review} review, ${syncStats.rejected} rejected, ${syncStats.failed} failed${errTimestampLabel})`,
    );
  }
  if (sessionExpired) alerts.push("Session expired — re-authentication required");
  else if (sessionExpiringSoon) alerts.push(`Session expiring in ${remainingSeconds}s`);
  if (shiftRegister.isUnavailable) alerts.push("Shift / register state unknown");

  const hideSecondaryStrip =
    source === "shell" &&
    !criticalLock &&
    !BILLING_LAYOUT_MODULE_IDS.has(activeModuleId);

  return (
    <div
      role="region"
      aria-label="Operational status strip"
      data-testid="shared-status-strip"
      data-strip-source={source}
      data-strip-state={resolvedMode}
      data-critical-lock={criticalLock ? "true" : "false"}
      className={`${
        hideSecondaryStrip ? "hidden " : ""
      }shrink-0 border-t px-3 font-mono text-[11px] select-none transition-colors motion-reduce:transition-none ${
        criticalLock
          ? "border-amber-400 bg-amber-50 text-amber-950 dark:border-amber-700 dark:bg-amber-950/90 dark:text-amber-100"
          : "border-[#c7d2e4] bg-[#f4f7fc] text-[#334155] dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300"
      } ${resolvedMode === "collapsed" ? "h-6 flex items-center justify-between" : "py-1.5"}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 w-full">
        {/* Core Telemetry Indicators */}
        <div className="flex flex-wrap items-center gap-3 min-w-0">
          <span
            data-testid="status-strip-connectivity"
            className={`inline-flex items-center gap-1 font-semibold ${
              effectiveOnline ? "text-emerald-700 dark:text-emerald-400" : "text-rose-700 dark:text-rose-300"
            }`}
          >
            {effectiveOnline ? <Wifi size={12} /> : <WifiOff size={12} />}
            <span>{effectiveOnline ? "ONLINE" : "OFFLINE"}</span>
          </span>

          <span className="h-3 w-px bg-slate-300 dark:bg-slate-700" aria-hidden="true" />

          <span
            data-testid="status-strip-sync-queue"
            data-last-error-at={syncStats.lastErrorTimestamp || ""}
            title={
              syncStats.lastErrorTimestamp
                ? `Last sync error at ${syncStats.lastErrorTimestamp}${syncStats.lastErrorMessage ? `: ${syncStats.lastErrorMessage}` : ""}`
                : undefined
            }
            className={stalledSyncQueue ? "font-semibold text-amber-800 dark:text-amber-300" : ""}
          >
            Sync Q: {syncStats.queued} pending
            {stalledSyncCount > 0 ? ` · ${stalledSyncCount} stalled` : ""}
          </span>

          <span className="h-3 w-px bg-slate-300 dark:bg-slate-700" aria-hidden="true" />

          <span
            data-testid="status-strip-session"
            className={sessionExpired || sessionExpiringSoon ? "font-semibold text-rose-700 dark:text-rose-300" : ""}
          >
            Session:{" "}
            {sessionExpired
              ? "Expired"
              : sessionExpiringSoon
                ? `Expiring (${remainingSeconds}s)`
                : "Active"}
          </span>

          <span className="h-3 w-px bg-slate-300 dark:bg-slate-700" aria-hidden="true" />

          <span
            data-testid="status-strip-shift-register"
            className={
              shiftRegister.isUnavailable
                ? "font-semibold text-amber-800 dark:text-amber-300"
                : shiftRegister.isShiftOpen
                  ? "text-emerald-700 dark:text-emerald-400"
                  : "text-amber-700 dark:text-amber-300"
            }
          >
            Reg: {shiftRegister.registerLabel} · Shift: {shiftRegister.shiftLabel}
          </span>
        </div>

        {/* Controls — collapsible to compact pill, NEVER hideable, disabled on critical lock */}
        <div className="flex items-center gap-2 shrink-0">
          {stalledSyncQueue && effectiveOnline && (
            <button
              type="button"
              data-testid="status-strip-retry-sync"
              onMouseDown={(e) => e.preventDefault()}
              onClick={handleRetrySync}
              disabled={isRetryingSync}
              className="inline-flex items-center gap-1 rounded bg-amber-600 px-2 py-0.5 text-[10px] font-bold text-white hover:bg-amber-700 disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw size={10} />
              <span>Retry Sync</span>
            </button>
          )}
          {sessionExpired && (
            <button
              type="button"
              data-testid="status-strip-reauth"
              onMouseDown={(e) => e.preventDefault()}
              onClick={handleReauth}
              className="inline-flex items-center gap-1 rounded bg-rose-600 px-2 py-0.5 text-[10px] font-bold text-white hover:bg-rose-700 cursor-pointer"
            >
              <ShieldAlert size={10} />
              <span>Re-authenticate</span>
            </button>
          )}
          <button
            type="button"
            data-testid="status-strip-toggle"
            disabled={criticalLock}
            aria-disabled={criticalLock}
            aria-expanded={resolvedMode === "expanded"}
            aria-label={
              criticalLock
                ? "Status strip locked open until active alert resolves"
                : resolvedMode === "expanded"
                  ? "Collapse status strip"
                  : "Expand status strip"
            }
            title={
              criticalLock
                ? "Cannot collapse while offline, session alert, stalled sync, or unknown shift exists"
                : resolvedMode === "expanded"
                  ? "Collapse status strip"
                  : "Expand status strip"
            }
            onMouseDown={(e) => e.preventDefault()}
            onClick={handleToggleCollapse}
            className="inline-flex items-center gap-1 rounded border border-slate-300 dark:border-slate-700 px-1.5 py-0.5 text-[10px] font-semibold hover:bg-slate-200/70 dark:hover:bg-slate-800 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            {resolvedMode === "expanded" ? <ChevronDown size={11} /> : <ChevronUp size={11} />}
            <span>{resolvedMode === "expanded" ? "Compact" : "Details"}</span>
          </button>
        </div>
      </div>

      {/* Expanded Remediation Alert Banner */}
      {resolvedMode === "expanded" && alerts.length > 0 && (
        <div
          data-testid="status-strip-alerts"
          className="mt-1 flex flex-wrap items-center gap-2 border-t border-amber-300/70 dark:border-amber-800 pt-1 text-[10px] font-semibold"
        >
          <AlertTriangle size={12} className="shrink-0 text-amber-700 dark:text-amber-300" />
          <span>{alerts.join(" | ")}</span>
        </div>
      )}
    </div>
  );
};
