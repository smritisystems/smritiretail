/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah <AITDL-Architect>
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 1.0.0
 * Created      : 2026-12-26
 * Modified     : 2026-12-26
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: POS Till Accountability — Topbar Cash Limit Status Badge (Track 1B)
 */

import React, { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Banknote } from "lucide-react";
import { apiFetchV1 } from "../../../lib/apiFetchV1.ts";

export interface TillCashLimitStatus {
  shift_id: string;
  register_id: string;
  register_name?: string | null;
  current_cash: number;
  max_cash_limit: number | null;
  alert_threshold_pct: number;
  utilization_pct: number;
  status: "OK" | "WARNING" | "EXCEEDED";
}

interface TillCashStatusBadgeProps {
  shiftId?: string | null;
  onTriggerCashLift?: () => void;
}

export const TillCashStatusBadge: React.FC<TillCashStatusBadgeProps> = ({
  shiftId,
  onTriggerCashLift,
}) => {
  const [statusData, setStatusData] = useState<TillCashLimitStatus | null>(null);

  const fetchStatus = useCallback(async () => {
    if (!shiftId) {
      setStatusData(null);
      return;
    }
    try {
      const res = await apiFetchV1<TillCashLimitStatus>(
        `/pos/tills/shifts/${encodeURIComponent(shiftId)}/cash-limit-status`,
      );
      if (res && typeof res.current_cash !== "undefined") {
        setStatusData({
          ...res,
          current_cash: Number(res.current_cash || 0),
          max_cash_limit: res.max_cash_limit !== null && res.max_cash_limit !== undefined ? Number(res.max_cash_limit) : null,
          utilization_pct: Number(res.utilization_pct || 0),
        });
      }
    } catch {
      // Silent fail if shift closed or endpoint unavailable in offline mode
    }
  }, [shiftId]);

  useEffect(() => {
    void fetchStatus();
  }, [fetchStatus]);

  useEffect(() => {
    const onRefresh = () => {
      void fetchStatus();
    };
    window.addEventListener("smriti:till-cash-updated", onRefresh);
    return () => window.removeEventListener("smriti:till-cash-updated", onRefresh);
  }, [fetchStatus]);

  if (!shiftId || !statusData) return null;

  const isExceeded = statusData.status === "EXCEEDED";
  const isWarning = statusData.status === "WARNING";
  const toneClass = isExceeded
    ? "bg-red-50 border-red-300 text-red-800 dark:bg-red-950/40 dark:border-red-800 dark:text-red-300"
    : isWarning
      ? "bg-amber-50 border-amber-300 text-amber-800 dark:bg-amber-950/40 dark:border-amber-800 dark:text-amber-300"
      : "bg-slate-50 border-slate-200 text-slate-700 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-200";

  const limitText =
    statusData.max_cash_limit !== null && statusData.max_cash_limit > 0
      ? `₹${statusData.current_cash.toLocaleString("en-IN", { maximumFractionDigits: 0 })} / ₹${statusData.max_cash_limit.toLocaleString("en-IN", { maximumFractionDigits: 0 })}`
      : `Till ₹${statusData.current_cash.toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;

  return (
    <button
      type="button"
      onClick={onTriggerCashLift}
      data-testid="till-cash-limit-badge"
      title={
        isExceeded
          ? `Till limit exceeded (${statusData.utilization_pct}%). Click to perform Cash Lift.`
          : isWarning
            ? `Till cash approaching limit (${statusData.utilization_pct}%). Click to perform Cash Lift.`
            : "Current cash in till drawer. Click to perform Cash Lift or Till Transfer."
      }
      className={`hidden xl:flex items-center gap-1.5 border px-2.5 py-1 rounded-full text-xs font-mono font-semibold cursor-pointer transition shadow-2xs ${toneClass}`}
    >
      {isExceeded || isWarning ? <AlertTriangle size={13} /> : <Banknote size={13} />}
      <span>{limitText}</span>
      {isExceeded && (
        <span className="ml-1 px-1.5 py-0.5 rounded bg-red-600 text-white text-[10px] font-sans font-bold uppercase">
          Cash Lift
        </span>
      )}
    </button>
  );
};

export default TillCashStatusBadge;
