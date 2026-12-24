/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 7.3.0
 * Created      : 2026-08-26
 * Modified     : 2026-12-24
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Compact Single-Line System Status Footer
 */

import React, { useEffect, useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { apiFetchV1, hasAuthSession } from "../../lib/apiFetchV1.ts";
import { useOfflineSyncStatus } from "../../sync/ProPosOfflineSyncEngine.ts";

interface WorkspaceStatusBarProps {
  activeModuleTitle: string;
  userName?: string;
  userRole?: string;
  isCompact?: boolean;
  onCycleBottomBar?: () => void;
  isBottomBarLocked?: boolean;
}

const readWorkspaceValue = (key: string) => {
  if (typeof window === "undefined") return "";
  return localStorage.getItem(key) || "";
};

function formatFinancialDate(): string {
  const stored = readWorkspaceValue("smriti_financial_date").trim();
  if (stored) return stored;
  const now = new Date();
  const day = String(now.getDate()).padStart(2, "0");
  const month = now.toLocaleString("en-US", { month: "short" });
  const year = now.getFullYear();
  return `${day}-${month}-${year}`;
}

export const WorkspaceStatusBar: React.FC<WorkspaceStatusBarProps> = ({
  userName,
  userRole,
  isCompact = false,
  onCycleBottomBar,
  isBottomBarLocked = false,
}) => {
  const [connectionStatus, setConnectionStatus] = useState<"checking" | "connected" | "unavailable">("checking");
  const [branchCode, setBranchCode] = useState("");
  const [branchName, setBranchName] = useState("");
  const [terminalId, setTerminalId] = useState("");
  const [financialDate, setFinancialDate] = useState(() => formatFinancialDate());
  const [clockLabel, setClockLabel] = useState(() =>
    new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false }),
  );
  const syncStats = useOfflineSyncStatus();

  const displayUserName = userName?.trim() || "Admin";
  const displayUserRole = userRole?.trim();

  useEffect(() => {
    const syncWorkspace = () => {
      setBranchCode(readWorkspaceValue("smriti_branch_code"));
      setBranchName(readWorkspaceValue("smriti_branch_name"));
      setTerminalId(readWorkspaceValue("smriti_terminal_id"));
      setFinancialDate(formatFinancialDate());
    };
    let isMounted = true;
    let checkInFlight = false;
    let retryAfterCurrentCheck = false;

    const checkApplicationConnection = async () => {
      if (checkInFlight) {
        retryAfterCurrentCheck = true;
        return;
      }
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        setConnectionStatus("unavailable");
        return;
      }
      if (!hasAuthSession()) {
        setConnectionStatus("unavailable");
        return;
      }

      checkInFlight = true;
      setConnectionStatus("checking");
      try {
        await apiFetchV1("/auth/me");
        if (isMounted) setConnectionStatus(typeof navigator === "undefined" || navigator.onLine ? "connected" : "unavailable");
      } catch {
        if (isMounted) setConnectionStatus("unavailable");
      } finally {
        checkInFlight = false;
        if (isMounted && retryAfterCurrentCheck) {
          retryAfterCurrentCheck = false;
          window.setTimeout(() => void checkApplicationConnection(), 0);
        }
      }
    };

    const updateOffline = () => setConnectionStatus("unavailable");

    syncWorkspace();
    void checkApplicationConnection();
    const connectionInterval = window.setInterval(() => void checkApplicationConnection(), 60_000);
    const clockInterval = window.setInterval(() => {
      setClockLabel(new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false }));
    }, 30_000);

    window.addEventListener("online", checkApplicationConnection);
    window.addEventListener("offline", updateOffline);
    window.addEventListener("smriti_company_context_updated", syncWorkspace);
    window.addEventListener("smriti_tenant_context_updated", syncWorkspace);
    window.addEventListener("storage", syncWorkspace);
    return () => {
      isMounted = false;
      window.clearInterval(connectionInterval);
      window.clearInterval(clockInterval);
      window.removeEventListener("online", checkApplicationConnection);
      window.removeEventListener("offline", updateOffline);
      window.removeEventListener("smriti_company_context_updated", syncWorkspace);
      window.removeEventListener("smriti_tenant_context_updated", syncWorkspace);
      window.removeEventListener("storage", syncWorkspace);
    };
  }, []);

  const terminalBranchDisplay = terminalId || branchCode || branchName || "001";
  const pendingCount = syncStats.queued + syncStats.failed + syncStats.needs_review;
  const statusLabel =
    connectionStatus === "connected"
      ? pendingCount > 0
        ? `Online (${pendingCount} queued)`
        : "Online (Synced)"
      : connectionStatus === "checking"
      ? "Checking Server..."
      : pendingCount > 0
      ? `Offline (${pendingCount} queued)`
      : "Offline";

  return (
    <footer
      data-bottombar-compact={isCompact ? "true" : "false"}
      data-testid="compact-system-status-footer"
      className={`relative inset-x-0 z-30 w-full ${
        isCompact ? "h-6" : "h-7"
      } border-t border-slate-700 bg-[#2b374b] dark:bg-slate-950 px-4 text-[11px] text-slate-200 select-none transition-[height] duration-150 motion-reduce:transition-none motion-reduce:duration-0`}
    >
      <div className="flex h-full w-full items-center justify-between gap-3 overflow-hidden whitespace-nowrap font-sans">
        <div className="flex min-w-0 items-center gap-3 overflow-hidden">
          <span className="truncate" title={branchName ? `${branchName} (${terminalBranchDisplay})` : terminalBranchDisplay}>
            <span className="text-slate-400">Terminal:</span>{" "}
            <span className="font-semibold text-white">{terminalBranchDisplay}</span>
          </span>

          <span className="h-3 w-px shrink-0 bg-slate-600" aria-hidden="true" />

          <span className="truncate">
            <span className="text-slate-400">User:</span>{" "}
            <span className="font-semibold text-white">{displayUserName}</span>
            {displayUserRole && <span className="hidden md:inline text-slate-400"> ({displayUserRole})</span>}
          </span>

          <span className="hidden sm:inline-block h-3 w-px shrink-0 bg-slate-600" aria-hidden="true" />

          <span className="hidden sm:inline truncate">
            <span className="text-slate-400">Financial Date:</span>{" "}
            <span className="font-semibold text-white">{financialDate}</span>
          </span>

          <span className="h-3 w-px shrink-0 bg-slate-600" aria-hidden="true" />

          <span
            className={`truncate font-medium ${
              connectionStatus === "connected"
                ? "text-emerald-300"
                : connectionStatus === "checking"
                ? "text-amber-300"
                : "text-rose-300"
            }`}
          >
            <span className="text-slate-400 font-normal">Status:</span> {statusLabel}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-3 text-slate-300">
          <button
            type="button"
            data-testid="footer-f9-dashboard-btn"
            onClick={() => window.dispatchEvent(new CustomEvent("smriti_open_f9_dashboard"))}
            title="Open Shoper-Style Business Analysis Dashboard (F9)"
            className="hidden md:inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-semibold text-amber-200 hover:bg-slate-700 hover:text-white cursor-pointer"
          >
            Dashboard (F9)
          </button>
          <span className="hidden xl:inline text-[11px] text-slate-300">
            Press <span className="font-mono text-amber-200">Alt + [Key]</span> for Menu
          </span>
          <span className="hidden sm:inline font-mono text-slate-200">{clockLabel}</span>
          {onCycleBottomBar && !isBottomBarLocked && (
            <button
              type="button"
              data-shell-toggle="bottomBar"
              onMouseDown={(e) => e.preventDefault()}
              onClick={onCycleBottomBar}
              aria-controls="workspace-bottom-bar"
              aria-expanded={!isCompact}
              aria-label={isCompact ? "Hide bottom bar" : "Collapse bottom bar"}
              title={isCompact ? "Hide bottom bar" : "Collapse bottom bar"}
              className="rounded p-0.5 text-slate-400 hover:bg-slate-700 hover:text-white cursor-pointer"
            >
              {isCompact ? <ChevronDown size={12} /> : <ChevronUp size={12} />}
            </button>
          )}
        </div>
      </div>
    </footer>
  );
};
