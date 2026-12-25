/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 6.27.3
 * Created      : 2026-07-12
 * Modified     : 2026-10-24
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 */

import { humanizeFieldName, MSG } from "../utils/userMessages";

/**
 * Universal client fetch helper for FastAPI Core API (/api/v1/*)
 * Uses HttpOnly cookie authentication and X-Company-Code & X-Branch-Code multi-tenant routing headers.
 * Includes one-shot silent token refresh on 401 to prevent session disruption during retail shifts.
 */

// Guard flag: prevents concurrent silent refresh storms if multiple requests 401 simultaneously
let _refreshingToken = false;
let _refreshWaiters: Array<(refreshed: boolean) => void> = [];

const AUTH_STORAGE_KEYS = [
  "smriti_auth_present",
  "smriti_company_id",
  "smriti_company_code",
  "smriti_branch_id",
  "smriti_branch_code",
  "smriti_company_name",
  "smriti_branch_name",
  "smriti_last_activity",
];

const LEGACY_AUTH_STORAGE_KEYS = [
  "smriti_jwt_token",
  "smriti_session_token",
  "smriti_refresh_token",
];

export function normalizeCompanyId(raw: string | null | undefined): string {
  const value = String(raw ?? "").trim();
  if (!value) return "COMP-001";
  const upper = value.toUpperCase();
  if (/^COMP-[A-Z0-9]+$/i.test(upper)) return upper;
  if (/^[A-Z0-9]{3}$/.test(upper) && upper !== "000" && upper !== "SYS") return `COMP-${upper}`;
  return upper;
}

export function normalizeBranchId(raw: string | null | undefined): string {
  const value = String(raw ?? "").trim();
  if (!value) return "MAIN";
  const upper = value.toUpperCase();
  if (["MAIN", "BR-MAIN", "BR-MAIN-001", "HEAD", "HO"].includes(upper)) return "MAIN";
  if (upper.startsWith("BR-")) return upper;
  return upper;
}


function safeGetItem(key: string): string | null {
  if (typeof window !== "undefined" && typeof window.localStorage !== "undefined") {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  }
  return null;
}

export function persistTenantContext(params: {
  companyId?: string | null;
  companyCode?: string | null;
  branchId?: string | null;
  branchCode?: string | null;
  companyName?: string | null;
  branchName?: string | null;
  companyAddress?: string | null;
  companyGstin?: string | null;
  companyPhone?: string | null;
  companyEmail?: string | null;
  companyLogoUrl?: string | null;
}): void {
  if (typeof window === "undefined") return;

  const normalizedCompanyId = normalizeCompanyId(params.companyId);
  const normalizedBranchId = normalizeBranchId(params.branchId);

  localStorage.setItem("smriti_company_id", normalizedCompanyId);
  localStorage.setItem("smriti_branch_id", normalizedBranchId);

  const syncOptionalValue = (key: string, value: string | null | undefined) => {
    if (value === undefined) return;
    const normalized = String(value ?? "").trim();
    if (normalized) localStorage.setItem(key, normalized);
    else localStorage.removeItem(key);
  };

  syncOptionalValue("smriti_company_code", params.companyCode);
  syncOptionalValue("smriti_branch_code", params.branchCode);
  syncOptionalValue("smriti_company_name", params.companyName);
  syncOptionalValue("smriti_branch_name", params.branchName);
  syncOptionalValue("smriti_company_address", params.companyAddress);
  syncOptionalValue("smriti_company_gstin", params.companyGstin);
  syncOptionalValue("smriti_company_phone", params.companyPhone);
  syncOptionalValue("smriti_company_email", params.companyEmail);
  syncOptionalValue("smriti_company_logo_url", params.companyLogoUrl);

  window.dispatchEvent(new CustomEvent("smriti_tenant_context_updated", { detail: params }));
}

export function clearTenantContext(): void {
  if (typeof window === "undefined") return;
  for (const key of [
    "smriti_company_id",
    "smriti_company_code",
    "smriti_branch_id",
    "smriti_branch_code",
    "smriti_company_name",
    "smriti_branch_name",
    "smriti_company_address",
    "smriti_company_gstin",
    "smriti_company_phone",
    "smriti_company_email",
    "smriti_company_logo_url",
  ]) {
    localStorage.removeItem(key);
  }
  window.dispatchEvent(new CustomEvent("smriti_tenant_context_updated", { detail: null }));
}

export function getTenantCompanyContext(): {
  companyId: string;
  companyCode: string;
  companyName: string;
  branchId: string;
  branchCode: string;
  branchName: string;
  companyAddress: string;
  companyGstin: string;
  companyPhone: string;
  companyEmail: string;
  companyLogoUrl: string;
} {
  if (typeof window === "undefined") {
    return {
      companyId: "",
      companyCode: "",
      companyName: "",
      branchId: "",
      branchCode: "",
      branchName: "",
      companyAddress: "",
      companyGstin: "",
      companyPhone: "",
      companyEmail: "",
      companyLogoUrl: "",
    };
  }
  return {
    companyId: localStorage.getItem("smriti_company_id") || "",
    companyCode: localStorage.getItem("smriti_company_code") || "",
    companyName: localStorage.getItem("smriti_company_name") || "",
    branchId: localStorage.getItem("smriti_branch_id") || "",
    branchCode: localStorage.getItem("smriti_branch_code") || "",
    branchName: localStorage.getItem("smriti_branch_name") || "",
    companyAddress: localStorage.getItem("smriti_company_address") || "",
    companyGstin: localStorage.getItem("smriti_company_gstin") || "",
    companyPhone: localStorage.getItem("smriti_company_phone") || "",
    companyEmail: localStorage.getItem("smriti_company_email") || "",
    companyLogoUrl: localStorage.getItem("smriti_company_logo_url") || "",
  };
}

export function getCsrfToken(): string | null {
  if (typeof document === "undefined") return null;
  const csrfCookie = document.cookie
    .split(";")
    .map((cookie) => cookie.trim())
    .find((cookie) => cookie.startsWith("csrf_token="));
  if (!csrfCookie) return null;
  return decodeURIComponent(csrfCookie.slice("csrf_token=".length));
}

export function setAuthSessionPresent(present: boolean): void {
  if (typeof window === "undefined") return;
  if (present) localStorage.setItem("smriti_auth_present", "1");
  else localStorage.removeItem("smriti_auth_present");
}

export function hasAuthSession(): boolean {
  return safeGetItem("smriti_auth_present") === "1";
}

export function clearLegacyAuthTokens(): void {
  if (typeof window !== "undefined") {
    try {
      LEGACY_AUTH_STORAGE_KEYS.forEach((key) => localStorage.removeItem(key));
    } catch {
      // Storage may be disabled by the browser.
    }
  }
  if (typeof document !== "undefined") {
    for (const name of ["access_token", "smriti_jwt_token", "token"]) {
      document.cookie = `${name}=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Lax`;
    }
  }
}

export function clearAuthSession(reason?: string): void {
  if (typeof window !== "undefined") {
    clearLegacyAuthTokens();
    for (const key of AUTH_STORAGE_KEYS) {
      localStorage.removeItem(key);
    }
    window.dispatchEvent(new CustomEvent("smriti_auth_session_cleared", { detail: { reason } }));
  } else {
    for (const key of [...AUTH_STORAGE_KEYS, ...LEGACY_AUTH_STORAGE_KEYS]) {
      try {
        localStorage.removeItem(key);
      } catch {
        // no-op in non-browser contexts
      }
    }
  }
}

async function _attemptSilentRefresh(): Promise<boolean> {
  if (typeof window === "undefined") return false;
  // If a refresh is already in-flight, queue up and wait for it
  if (_refreshingToken) {
    return new Promise((resolve) => { _refreshWaiters.push(resolve); });
  }

  _refreshingToken = true;
  try {
    const refreshRes = await fetch("/api/v1/auth/refresh", {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "X-Auth-Transport": "cookie",
        ...(getCsrfToken() ? { "X-CSRF-Token": getCsrfToken()! } : {}),
      },
    });
    if (refreshRes.ok) {
      setAuthSessionPresent(true);
      _refreshWaiters.forEach((resolve) => resolve(true));
      _refreshWaiters = [];
      _refreshingToken = false;
      return true;
    }
  } catch {
    // Network failure during refresh
  }

  // Refresh failed — clear all auth state
  clearAuthSession("refresh_failed");
  _refreshWaiters.forEach((resolve) => resolve(false));
  _refreshWaiters = [];
  _refreshingToken = false;
  return false;
}

function _buildHeaders(companyCode: string, companyId: string, options: RequestInit): Headers {
  const headers = new Headers(options.headers || {});
  if (typeof window !== "undefined") headers.set("X-Auth-Transport", "cookie");
  const method = (options.method || "GET").toUpperCase();
  if (["POST", "PUT", "PATCH", "DELETE"].includes(method)) {
    const csrfToken = getCsrfToken();
    if (csrfToken) headers.set("X-CSRF-Token", csrfToken);
  }
  if (companyCode && !headers.has("X-Company-Code")) headers.set("X-Company-Code", companyCode);
  if (companyId && !headers.has("X-Company-ID")) headers.set("X-Company-ID", companyId);
  const branchId = safeGetItem("smriti_branch_id") || "MAIN";
  if (branchId && !headers.has("X-Branch-ID")) headers.set("X-Branch-ID", branchId);
  if (branchId && !headers.has("X-Branch-Code")) headers.set("X-Branch-Code", branchId);
  if (!headers.has("Content-Type") && options.body !== undefined && options.body !== null && !(options.body instanceof FormData)) {
    headers.set("Content-Type", "application/json");
  }
  return headers;
}

export interface ApiRequestOptions extends Omit<RequestInit, "body"> {
  body?: BodyInit | Record<string, unknown> | null;
  params?: Record<string, unknown> | URLSearchParams;
  skipAuthRefresh?: boolean;
}

function applyQueryParams(url: string, params?: Record<string, unknown> | URLSearchParams): string {
  if (!params) return url;

  const searchParams = new URLSearchParams();

  if (params instanceof URLSearchParams) {
    params.forEach((value, key) => searchParams.append(key, value));
  } else {
    Object.entries(params).forEach(([key, value]) => {
      if (value === undefined || value === null) return;
      if (Array.isArray(value)) {
        value.forEach((item) => searchParams.append(key, String(item)));
      } else {
        searchParams.append(key, String(value));
      }
    });
  }

  if (!searchParams.toString()) return url;
  const separator = url.includes("?") ? "&" : "?";
  return `${url}${separator}${searchParams.toString()}`;
}

export async function apiFetchV1<T = any>(endpoint: string, options: ApiRequestOptions = {}): Promise<T> {
  const companyCode = safeGetItem("smriti_company_code") || "001";
  const companyId = safeGetItem("smriti_company_id") || "COMP-001";

  const requestInit: RequestInit = {
    ...options,
    body: undefined,
  };
  if (
    options.body !== undefined &&
    options.body !== null &&
    !(options.body instanceof FormData) &&
    !(options.body instanceof URLSearchParams) &&
    !(options.body instanceof Blob) &&
    !(options.body instanceof ArrayBuffer) &&
    !(ArrayBuffer.isView(options.body)) &&
    typeof options.body !== "string"
  ) {
    requestInit.body = JSON.stringify(options.body);
  } else if (options.body !== undefined && options.body !== null) {
    requestInit.body = options.body as BodyInit;
  }

  // Sanitize endpoint string — remove any embedded docker hostname prefixes.
  // Handles both http://smriti-api:8000/... and bare smriti-api:8000/... forms.
  let cleanEndpoint = endpoint
    .replace(/https?:\/\/python-core(:[0-9]+)?/gi, "")
    .replace(/https?:\/\/smriti-api(:[0-9]+)?/gi, "")
    .replace(/https?:\/\/localhost(:[0-9]+)?/gi, "")
    .replace(/https?:\/\/127\.0\.0\.1(:[0-9]+)?/gi, "")
    // Bare (no-protocol) Docker hostnames — e.g. "smriti-api:8000/api/v1/..."
    .replace(/^python-core(:[0-9]+)?\//gi, "/")
    .replace(/^smriti-api(:[0-9]+)?\//gi, "/")
    // Strip accidental Express-style parameter colon prefixes in URL path segments (e.g. "/orders/:1" -> "/orders/1")
    .replace(/\/:(?=[a-zA-Z0-9_-]+)/g, "/");

  if (cleanEndpoint.startsWith("/api/v1")) {
    cleanEndpoint = cleanEndpoint.replace(/^\/api\/v1/, "");
  }

  const baseUrl = typeof window !== "undefined" && window.location?.origin
    ? ""
    : (process.env.FASTAPI_BASE_URL || "http://127.0.0.1:1981");
  const url = applyQueryParams(
    `${baseUrl}/api/v1${cleanEndpoint.startsWith('/') ? cleanEndpoint : '/' + cleanEndpoint}`,
    options.params
  );

  let response: Response;
  try {
    response = await fetch(url, {
      ...requestInit,
      credentials: "same-origin",
      headers: _buildHeaders(companyCode, companyId, requestInit)
    });
  } catch (networkError: any) {
    console.error(`[apiFetchV1 Network Error] Target URL "${url}" unreachable:`, networkError);
    // HREP-compliant user-facing message — no internal hostnames or stack details exposed
    throw new Error(
      "Connection lost — the SMRITI service is currently unreachable. " +
      "Check your internet or server connection and try again."
    );
  }

  // ── Silent Token Refresh on 401 ──────────────────────────────────────────────
  // One-shot: attempt to silently refresh the access token, then retry the request.
  // If refresh fails too, clear auth storage so the app cleanly routes to login.
  const shouldSkipAuthRefresh =
    Boolean(options.skipAuthRefresh) ||
    cleanEndpoint.startsWith("/auth/login") ||
    cleanEndpoint.startsWith("/auth/refresh");

  if (response.status === 401 && hasAuthSession() && !shouldSkipAuthRefresh) {
    const refreshed = await _attemptSilentRefresh();
    if (refreshed) {
      // The refreshed HttpOnly cookie is sent automatically on retry.
      try {
        const retryResponse = await fetch(url, {
          ...requestInit,
          credentials: "same-origin",
          headers: _buildHeaders(companyCode, companyId, requestInit)
        });
        if (retryResponse.ok) {
          if (retryResponse.status === 204 || retryResponse.headers.get("content-length") === "0") return null as unknown as T;
          const ct = retryResponse.headers.get("content-type") || "";
          if (ct.includes("text/plain") || ct.includes("text/html")) return (await retryResponse.text()) as unknown as T;
          if (ct.includes("application/pdf") || ct.includes("application/octet-stream")) return (await retryResponse.blob()) as unknown as T;
          return (await retryResponse.json()) as unknown as T;
        }
        // Retry failed after refresh — fall through to throw
      } catch { /* fall through */ }
    }
    // Refresh unavailable or retry failed
    clearAuthSession("token_expired");
    throw new Error("Token is invalid or has expired. Please log in again.");
  }
  // ────────────────────────────────────────────────────────────────────────────

    if (!response.ok) {
    let errorBody: unknown = null;
    let errorDetail: string =
      response.status === 403
        ? MSG.PERMISSION_DENIED
        : response.status === 404
        ? MSG.NOT_FOUND
        : response.status === 409
        ? MSG.CONFLICT
        : response.status >= 500
        ? MSG.SERVER_ERROR
        : MSG.VALIDATION_ERROR;
    try {
      errorBody = await response.json();
    } catch {
      try {
        const text = await response.text();
        if (text && !/<!doctype|<html|<body|\{|\}|traceback/i.test(text)) {
          errorDetail = text;
        }
      } catch {
        // noop
      }
    }

    // ── Structured Item Master 422 handling ───────────────────────────────────
    // Import lazily to avoid circular deps — module is self-contained.
    if (response.status === 422 && errorBody) {
      const bodyObj = errorBody as Record<string, unknown>;
      if (
        bodyObj.error &&
        typeof bodyObj.error === "object" &&
        (bodyObj.error as Record<string, unknown>).code === "ITEM_MASTER_VALIDATION_ERROR"
      ) {
        const { parseItemMaster422Response, ItemMasterValidationError } =
          await import("../services/itemMasterValidationMapper");
        const normalized = parseItemMaster422Response(errorBody);
        throw new ItemMasterValidationError(normalized);
      }

      // ── FastAPI standard 422: detail is a list of Pydantic validation errors ──
      // Shape: { detail: [ { loc: ["body","field"] | ["body","rows",N,"field"], msg, type } ] }
      // Convert to clean store-friendly field labels without raw snake_case keys.
      const detail = (bodyObj as any).detail;
      if (Array.isArray(detail) && detail.length > 0) {
        const lines: string[] = detail.map((err: any) => {
          const loc: (string | number)[] = Array.isArray(err.loc) ? err.loc : [];
          const msg: string = err.msg ?? "Please check this value";
          const rowIdx = loc.findIndex((s) => s === "rows" || s === "items");
          let prefix = "";
          if (rowIdx !== -1 && typeof loc[rowIdx + 1] === "number") {
            const rowNum = (loc[rowIdx + 1] as number) + 1;
            const field = loc.slice(rowIdx + 2).map((s) => humanizeFieldName(String(s))).join(" ") || "value";
            prefix = `Row ${rowNum} (${field}): `;
          } else {
            const fieldParts = loc
              .filter((s) => s !== "body" && s !== "response")
              .map((s) => humanizeFieldName(String(s)));
            prefix = fieldParts.length ? `${fieldParts.join(" ")}: ` : "";
          }
          const cleanMsg = msg
            .replace(/^Value error,\s*/i, "")
            .replace(/^Field required$/i, "This field is required.");
          return `${prefix}${cleanMsg}`;
        });
        const summary = lines.length === 1
          ? lines[0]
          : `Please fix ${lines.length} issues:\n${lines.map((l, i) => `${i + 1}. ${l}`).join("\n")}`;
        const validationErr: any = new Error(summary);
        validationErr.status = 422;
        validationErr.body = errorBody;
        console.error(`[apiFetchV1 422] ${cleanEndpoint}:`, errorBody);
        throw validationErr;
      }
    }

    // ── Fallback: plain Error for all other non-ok responses ──────────────────
    if (errorBody) {
      const b = errorBody as Record<string, unknown>;
      const detailObj = typeof b.detail === "object" && b.detail !== null ? (b.detail as Record<string, unknown>) : null;
      const candidateDetail =
        (detailObj
          ? ((detailObj.explanation as string) || (detailObj.message as string) || (detailObj.title as string))
          : (typeof b.detail === "string" ? b.detail : undefined)) ||
        ((b.error as Record<string, unknown> | undefined)?.explanation as string | undefined) ||
        (typeof b.message === "string" ? b.message : undefined);
      if (candidateDetail && candidateDetail.trim()) {
        errorDetail = candidateDetail.trim();
      }
    }
    console.error(`[apiFetchV1 ${response.status}] ${cleanEndpoint}:`, errorBody || errorDetail);
    const apiErr: any = new Error(errorDetail);
    apiErr.status = response.status;
    apiErr.body = errorBody;
    apiErr.detail = typeof (errorBody as any)?.detail === "object" ? (errorBody as any)?.detail : null;
    throw apiErr;
  }

  if (response.status === 204 || response.headers?.get?.("content-length") === "0") {
    return null as unknown as T;
  }

  const contentType = response.headers?.get?.("content-type") || "";
  if (contentType.includes("text/plain")) {
    return (await response.text()) as unknown as T;
  }
  if (contentType.includes("text/html")) {
    return (await response.text()) as unknown as T;
  }
  if (contentType.includes("application/pdf") || contentType.includes("application/octet-stream")) {
    return (await response.blob()) as unknown as T;
  }

  return (await response.json()) as unknown as T;
}

export function isLocalMockToken(): boolean {
  return !hasAuthSession();
}

export function getAuthenticatedDocumentUrl(endpoint: string): string {
  let cleanEndpoint = endpoint
    .replace(/https?:\/\/python-core(:[0-9]+)?/gi, "")
    .replace(/https?:\/\/smriti-api(:[0-9]+)?/gi, "")
    .replace(/https?:\/\/localhost(:[0-9]+)?/gi, "")
    .replace(/https?:\/\/127\.0\.0\.1(:[0-9]+)?/gi, "")
    .replace(/^python-core(:[0-9]+)?\//gi, "/")
    .replace(/^smriti-api(:[0-9]+)?\//gi, "/");

  if (!cleanEndpoint.startsWith("/api/v1") && !cleanEndpoint.startsWith("http")) {
    cleanEndpoint = `/api/v1${cleanEndpoint.startsWith('/') ? cleanEndpoint : '/' + cleanEndpoint}`;
  }

  const origin = typeof window !== "undefined" && window.location?.origin
    ? window.location.origin
    : (process.env.WEB_BASE_URL || "http://localhost:8101");

  return new URL(cleanEndpoint, origin).toString();
}

export function openAuthenticatedDocument(endpoint: string, target = "_blank", features?: string): Window | null {
  if (typeof window === "undefined") return null;
  const authUrl = getAuthenticatedDocumentUrl(endpoint);
  return window.open(authUrl, target, features);
}

clearLegacyAuthTokens();

/**
 * Record UI-driven audit actions (views, prints, exports) to system compliance logs via FastAPI
 */
export async function recordAuditAction(
  actionType: string,
  tableName: string,
  recordId: string,
  reason: string
): Promise<void> {
  try {
    await apiFetchV1("/audit-logs", {
      method: "POST",
      body: JSON.stringify({ actionType, tableName, recordId, reason }),
    });
  } catch (err) {
    console.error("[Audit Logger] Failed to record audit action:", err);
  }
}

