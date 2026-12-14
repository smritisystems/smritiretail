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
 * Classification: Internal — Shared Shell Operational Telemetry & Live Shift/Register Resolver (Session 3c)
 */

import type { POSProfile, Shift } from "../types.js";

export interface ShiftRegisterSummary {
  registerLabel: string;
  shiftLabel: string;
  isShiftOpen: boolean;
  isUnavailable: boolean;
}

export interface ShellTelemetrySnapshot {
  shifts: Shift[] | null;
  profiles: POSProfile[] | null;
  sessionWarningOpen: boolean;
  sessionRemainingSeconds: number;
  sessionExpired: boolean;
  isAuthenticated: boolean;
}

const DEFAULT_SNAPSHOT: ShellTelemetrySnapshot = {
  shifts: null,
  profiles: null,
  sessionWarningOpen: false,
  sessionRemainingSeconds: 0,
  sessionExpired: false,
  isAuthenticated: false,
};

let currentSnapshot: ShellTelemetrySnapshot = { ...DEFAULT_SNAPSHOT };
const listeners = new Set<(snapshot: ShellTelemetrySnapshot) => void>();

/**
 * Resolves live register & shift status from real POS profiles and shifts without hardcoded fallback.
 * When live shift or register data is unavailable, returns `"unknown"` and `isUnavailable: true`.
 */
export function resolveLiveShiftRegisterState(
  shifts?: Array<Shift & { register_code?: string; counter_id?: string; shift_code?: string }> | null,
  profiles?: Array<POSProfile & { code?: string }> | null,
): ShiftRegisterSummary {
  const hasShifts = Array.isArray(shifts) && shifts.length > 0;
  const hasProfiles = Array.isArray(profiles) && profiles.length > 0;

  if (!hasShifts || !hasProfiles) {
    const knownProfile = hasProfiles
      ? profiles[0]?.code || profiles[0]?.name || profiles[0]?.id || "unknown"
      : "unknown";
    return {
      registerLabel: knownProfile || "unknown",
      shiftLabel: "unknown",
      isShiftOpen: false,
      isUnavailable: true,
    };
  }

  const openShift = shifts.find((s) => String(s?.status || "").trim().toUpperCase() === "OPEN") || null;
  const candidateShift = openShift || shifts[0] || null;
  const matchedProfile = candidateShift?.profileId
    ? profiles.find((p) => p.id === candidateShift.profileId)
    : profiles[0];

  const registerLabel =
    matchedProfile?.code?.trim() ||
    matchedProfile?.name?.trim() ||
    candidateShift?.register_code?.trim() ||
    candidateShift?.counter_id?.trim() ||
    candidateShift?.profileId?.trim() ||
    profiles[0]?.name?.trim() ||
    profiles[0]?.id?.trim() ||
    "unknown";

  if (!openShift) {
    return {
      registerLabel,
      shiftLabel: "NO OPEN SHIFT",
      isShiftOpen: false,
      isUnavailable: registerLabel === "unknown",
    };
  }

  const shiftLabel =
    openShift.shift_code?.trim() ||
    openShift.id?.trim() ||
    "Open";

  return {
    registerLabel,
    shiftLabel,
    isShiftOpen: true,
    isUnavailable: registerLabel === "unknown",
  };
}

export function getShellTelemetrySnapshot(): ShellTelemetrySnapshot {
  return currentSnapshot;
}

export function setShellTelemetrySnapshot(partial: Partial<ShellTelemetrySnapshot>): void {
  currentSnapshot = {
    ...currentSnapshot,
    ...partial,
  };
  for (const listener of listeners) {
    try {
      listener(currentSnapshot);
    } catch {
      // Ignore individual subscriber failures.
    }
  }
}

export function resetShellTelemetrySnapshot(): void {
  currentSnapshot = { ...DEFAULT_SNAPSHOT };
  for (const listener of listeners) {
    try {
      listener(currentSnapshot);
    } catch {
      // Ignore individual subscriber failures.
    }
  }
}

export function subscribeShellTelemetry(
  listener: (snapshot: ShellTelemetrySnapshot) => void,
): () => void {
  listeners.add(listener);
  listener(currentSnapshot);
  return () => {
    listeners.delete(listener);
  };
}
