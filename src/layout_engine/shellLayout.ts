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
 * Classification: Internal — Unified Shell Layout Manifest & Scoped Persistence (Session 3b)
 */

export type Region3State = "expanded" | "collapsed" | "hidden";
export type ShellRegionName = "sidebar" | "topBar" | "bottomBar";
export type StatusStripState = "expanded" | "collapsed";

export interface ShellLayoutState {
  sidebar: Region3State;
  topBar: Region3State;
  bottomBar: Region3State;
  statusStrip?: StatusStripState;
}

export interface KioskLockConfig {
  locked?: boolean;
  allowedRegions?: ShellRegionName[];
  lockNotice?: string;
}

export interface ModuleLayoutManifest {
  moduleId: string;
  defaults: {
    sidebar: Region3State;
    topBar: Region3State;
    bottomBar: Region3State;
    statusStrip: StatusStripState;
  };
  kioskLock?: KioskLockConfig;
}

export const DEVICE_ID_STORAGE_KEY = "smriti_device_id";
export const SHELL_LAYOUT_KEY_PREFIX = "smriti_shell_layout";

export const BILLING_LAYOUT_MODULE_IDS = new Set([
  "billing-workspace",
  "pos",
  "credit-billing",
  "credit-note",
  "enterprise-billing-suite",
]);

export const STANDARD_DEFAULT_LAYOUT: ModuleLayoutManifest["defaults"] = {
  sidebar: "expanded",
  topBar: "expanded",
  bottomBar: "expanded",
  statusStrip: "expanded",
};

export const BILLING_DEFAULT_LAYOUT: ModuleLayoutManifest["defaults"] = {
  sidebar: "hidden",
  topBar: "collapsed",
  bottomBar: "hidden",
  statusStrip: "collapsed",
};

export const DEFAULT_MODULE_LAYOUT_MANIFESTS: Record<string, ModuleLayoutManifest> = {
  "billing-workspace": {
    moduleId: "billing-workspace",
    defaults: { ...BILLING_DEFAULT_LAYOUT },
  },
  pos: {
    moduleId: "pos",
    defaults: { ...BILLING_DEFAULT_LAYOUT },
  },
  "credit-billing": {
    moduleId: "credit-billing",
    defaults: { ...BILLING_DEFAULT_LAYOUT },
  },
  "credit-note": {
    moduleId: "credit-note",
    defaults: { ...BILLING_DEFAULT_LAYOUT },
  },
  "enterprise-billing-suite": {
    moduleId: "enterprise-billing-suite",
    defaults: { ...BILLING_DEFAULT_LAYOUT },
  },
};

function isValidRegion3State(value: unknown): value is Region3State {
  return value === "expanded" || value === "collapsed" || value === "hidden";
}

function isValidStatusStripState(value: unknown): value is StatusStripState {
  return value === "expanded" || value === "collapsed";
}

function normalizeKeySegment(value: string | null | undefined, fallback: string): string {
  const trimmed = typeof value === "string" ? value.trim() : "";
  if (!trimmed) return fallback;
  return trimmed.replace(/[^a-zA-Z0-9._-]/g, "_");
}

function getSafeLocalStorage(): Storage | null {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      return window.localStorage;
    }
    if (typeof localStorage !== "undefined") {
      return localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

/** Returns a stable browser-scoped device identifier persisted in `smriti_device_id`. */
export function getOrCreateDeviceId(): string {
  const storage = getSafeLocalStorage();
  if (!storage) return "server-device";

  const existing = storage.getItem(DEVICE_ID_STORAGE_KEY)?.trim();
  if (existing) return existing;

  const generated =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? `dev-${crypto.randomUUID()}`
      : `dev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

  try {
    storage.setItem(DEVICE_ID_STORAGE_KEY, generated);
  } catch {
    // Best-effort storage write in restricted contexts.
  }
  return generated;
}

/** Builds the composite storage key `smriti_shell_layout:<userId>:<deviceId>:<moduleId>`. */
export function buildShellLayoutStorageKey(
  userId: string | null | undefined,
  deviceId: string,
  moduleId: string,
): string {
  return [
    SHELL_LAYOUT_KEY_PREFIX,
    normalizeKeySegment(userId, "anonymous"),
    normalizeKeySegment(deviceId, "default-device"),
    normalizeKeySegment(moduleId, "dashboard"),
  ].join(":");
}

/** Resolves the effective manifest for a module, merging any runtime or test overrides. */
export function getModuleLayoutManifest(
  moduleId: string,
  overrides?: Record<string, Partial<ModuleLayoutManifest>>,
): ModuleLayoutManifest {
  const normalizedModuleId = moduleId || "dashboard";
  const baseDefaults = BILLING_LAYOUT_MODULE_IDS.has(normalizedModuleId)
    ? BILLING_DEFAULT_LAYOUT
    : STANDARD_DEFAULT_LAYOUT;
  const baseManifest = DEFAULT_MODULE_LAYOUT_MANIFESTS[normalizedModuleId] ?? {
    moduleId: normalizedModuleId,
    defaults: { ...baseDefaults },
  };
  const override = overrides?.[normalizedModuleId];
  if (!override) {
    return {
      moduleId: baseManifest.moduleId,
      defaults: { ...baseManifest.defaults },
      ...(baseManifest.kioskLock ? { kioskLock: { ...baseManifest.kioskLock } } : {}),
    };
  }

  return {
    moduleId: normalizedModuleId,
    defaults: {
      ...baseManifest.defaults,
      ...(override.defaults ?? {}),
    },
    kioskLock: override.kioskLock ?? baseManifest.kioskLock,
  };
}

/** Checks whether the user/hotkey is permitted to modify a shell region under `kioskLock`. */
export function isRegionAllowed(
  manifest: ModuleLayoutManifest,
  region: ShellRegionName,
): boolean {
  if (!manifest.kioskLock?.locked) return true;
  const allowed = manifest.kioskLock.allowedRegions ?? [];
  return allowed.includes(region);
}

/** Clamps a shell layout state so kiosk-locked regions always stay at manifest defaults. */
export function clampShellLayoutToManifest(
  state: Partial<ShellLayoutState>,
  manifest: ModuleLayoutManifest,
): ShellLayoutState {
  const sidebarCandidate = isValidRegion3State(state.sidebar)
    ? state.sidebar
    : manifest.defaults.sidebar;
  const topBarCandidate = isValidRegion3State(state.topBar)
    ? state.topBar
    : manifest.defaults.topBar;
  const bottomBarCandidate = isValidRegion3State(state.bottomBar)
    ? state.bottomBar
    : manifest.defaults.bottomBar;
  const statusStrip = isValidStatusStripState(state.statusStrip)
    ? state.statusStrip
    : manifest.defaults.statusStrip;

  return {
    sidebar: isRegionAllowed(manifest, "sidebar") ? sidebarCandidate : manifest.defaults.sidebar,
    topBar: isRegionAllowed(manifest, "topBar") ? topBarCandidate : manifest.defaults.topBar,
    bottomBar: isRegionAllowed(manifest, "bottomBar") ? bottomBarCandidate : manifest.defaults.bottomBar,
    statusStrip,
  };
}

/** Loads persisted shell layout scoped by `userId + deviceId + moduleId`, clamped to manifest. */
export function loadPersistedShellLayout(
  userId: string | null | undefined,
  deviceId: string,
  moduleId: string,
  manifest: ModuleLayoutManifest,
): ShellLayoutState {
  const storage = getSafeLocalStorage();
  if (!storage) {
    return clampShellLayoutToManifest(manifest.defaults, manifest);
  }

  const key = buildShellLayoutStorageKey(userId, deviceId, moduleId);
  const raw = storage.getItem(key);
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Partial<ShellLayoutState>;
      return clampShellLayoutToManifest(parsed, manifest);
    } catch {
      return clampShellLayoutToManifest(manifest.defaults, manifest);
    }
  }

  return clampShellLayoutToManifest(manifest.defaults, manifest);
}

/** Persists a manifest-clamped shell layout under `smriti_shell_layout:<userId>:<deviceId>:<moduleId>`. */
export function savePersistedShellLayout(
  userId: string | null | undefined,
  deviceId: string,
  moduleId: string,
  state: ShellLayoutState,
  manifest: ModuleLayoutManifest,
): ShellLayoutState {
  const clamped = clampShellLayoutToManifest(state, manifest);
  const storage = getSafeLocalStorage();
  if (storage) {
    try {
      const key = buildShellLayoutStorageKey(userId, deviceId, moduleId);
      storage.setItem(key, JSON.stringify(clamped));
    } catch {
      // Best-effort storage write.
    }
  }
  return clamped;
}

/** Computes the next 3-state transition in order: expanded -> collapsed -> hidden -> expanded. */
export function getNextRegion3State(current: Region3State): Region3State {
  if (current === "expanded") return "collapsed";
  if (current === "collapsed") return "hidden";
  return "expanded";
}

/** Determines whether focus mode (all toggleable chrome regions hidden) is active. */
export function isShellFocusModeActive(
  state: ShellLayoutState,
  manifest: ModuleLayoutManifest,
): boolean {
  const allRegions: ShellRegionName[] = ["sidebar", "topBar", "bottomBar"];
  const unlockedRegions = allRegions.filter((region) => isRegionAllowed(manifest, region));
  if (unlockedRegions.length === 0) return false;
  return unlockedRegions.every((region) => state[region] === "hidden");
}

/** Applies focus mode (`hidden` for all unlocked regions) or restores previous non-hidden states. */
export function applyFocusModeTransition(
  current: ShellLayoutState,
  enabled: boolean,
  savedSnapshot: ShellLayoutState | null | undefined,
  manifest: ModuleLayoutManifest,
): ShellLayoutState {
  if (enabled) {
    return clampShellLayoutToManifest(
      {
        sidebar: "hidden",
        topBar: "hidden",
        bottomBar: "hidden",
        statusStrip: current.statusStrip ?? manifest.defaults.statusStrip,
      },
      manifest,
    );
  }

  const candidateState = clampShellLayoutToManifest(
    {
      sidebar: savedSnapshot?.sidebar ?? manifest.defaults.sidebar,
      topBar: savedSnapshot?.topBar ?? manifest.defaults.topBar,
      bottomBar: savedSnapshot?.bottomBar ?? manifest.defaults.bottomBar,
      statusStrip: savedSnapshot?.statusStrip ?? current.statusStrip ?? manifest.defaults.statusStrip,
    },
    manifest,
  );

  if (!isShellFocusModeActive(candidateState, manifest)) {
    return candidateState;
  }

  return clampShellLayoutToManifest(
    {
      sidebar: candidateState.sidebar === "hidden" ? "expanded" : candidateState.sidebar,
      topBar: candidateState.topBar === "hidden" ? "expanded" : candidateState.topBar,
      bottomBar: candidateState.bottomBar === "hidden" ? "expanded" : candidateState.bottomBar,
      statusStrip: candidateState.statusStrip,
    },
    manifest,
  );
}
