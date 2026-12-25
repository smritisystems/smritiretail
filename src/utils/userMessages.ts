/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 6.99.34
 * Created      : 2026-12-25
 * Modified     : 2026-12-25
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Internal
 */

/**
 * Standard, plain-language user messages for SMRITI Retail OS.
 * Keeps UI copy short, polite, and actionable with zero technical leaks.
 */
export const MSG = {
  SAVED: "Changes saved.",
  CREATED: "Record added.",
  UPDATED: "Changes saved.",
  DELETED: "Item removed.",
  NETWORK_ERROR: "Connection lost. Check your internet or server connection and try again.",
  TIMEOUT_ERROR: "This request took too long. Please try again in a moment.",
  VALIDATION_ERROR: "Some details need attention. Please check the highlighted fields and try again.",
  SESSION_EXPIRED: "Your session has timed out. Please sign in again to continue.",
  PERMISSION_DENIED: "You don't have permission for this action. Ask your store manager or admin.",
  NOT_FOUND: "We couldn't find that item or record. It may have been removed.",
  CONFLICT: "This conflicts with an existing record. Refresh and check your details before trying again.",
  SERVER_ERROR: "We couldn't save your changes right now. Please try again in a moment.",
  SERVICE_UNAVAILABLE: "The service is temporarily unavailable. Wait a moment and try again.",
  UNKNOWN_ERROR: "Something went wrong. Please try again in a moment.",
} as const;

const FIELD_LABEL_OVERRIDES: Record<string, string> = {
  sku: "SKU",
  sku_code: "SKU code",
  hsn: "HSN",
  hsn_id: "HSN code",
  hsn_code: "HSN code",
  sac_hsn_code: "SAC/HSN code",
  gst: "GST",
  gst_rate: "GST rate",
  gstin: "GSTIN",
  cgst: "CGST",
  sgst: "SGST",
  igst: "IGST",
  mrp: "MRP",
  sp: "selling price",
  cp: "cost price",
  po_no: "purchase order number",
  grn_no: "receipt number",
  invoice_no: "invoice number",
  vendor_invoice_no: "supplier invoice number",
  customer_id: "customer",
  vendor_id: "supplier",
  supplier_id: "supplier",
  warehouse_id: "warehouse",
  branch_id: "branch",
  company_id: "company",
  discount_value: "discount value",
  discount_pct: "discount percentage",
  discount_percent: "discount percentage",
  min_bill_value: "minimum bill amount",
  max_discount: "maximum discount",
  effective_from: "start date",
  effective_to: "end date",
  idempotency_key: "request reference",
};

/** Converts snake_case or camelCase backend field names into plain retail terms. */
export function humanizeFieldName(field: string): string {
  const cleaned = String(field || "").trim();
  if (!cleaned) return "value";
  const lower = cleaned.toLowerCase();
  if (FIELD_LABEL_OVERRIDES[lower]) {
    return FIELD_LABEL_OVERRIDES[lower];
  }
  return cleaned
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .replace(/\b(id|no)\b/gi, (m) => (m.toLowerCase() === "no" ? "number" : ""))
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase() || "value";
}

function capitalizeFirst(text: string): string {
  if (!text) return text;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const TECHNICAL_PATTERNS = [
  /\{|\}|traceback|syntaxerror|typeerror|referenceerror|nullpointer|undefined is not/i,
  /\b(psycopg2?|sqlalchemy|postgresql|postgres|sqlite|alembic|uvicorn|fastapi|pydantic)\b/i,
  /\b(SELECT\s+.+\s+FROM|INSERT\s+INTO|UPDATE\s+.+\s+SET|DELETE\s+FROM|JOIN\s+|WHERE\s+)\b/i,
  /\b(constraint\s+violation|foreign\s+key|unique\s+violation|null\s+value\s+in\s+column)\b/i,
  /(?:^|\s)(\/[a-z0-9._-]+\/[a-z0-9._/-]+|[a-z]:\\[a-z0-9._\\-]+)/i,
  /\.(py|ts|tsx|js|jsx|sql):\d+/i,
  /<anonymous>|at\s+[A-Za-z0-9_$.]+\s+\(/i,
  /\b(HTTP\s*\d{3}|status\s*(?:code)?\s*[:=]?\s*\d{3})\b/i,
  /\b[a-z][a-z0-9]*_[a-z0-9_]+\b/,
];

function isTechnicalText(text: string): boolean {
  return TECHNICAL_PATTERNS.some((re) => re.test(text));
}

function extractStatusCode(error: unknown, rawText: string): number | undefined {
  const errObj = error as Record<string, any> | null | undefined;
  const directStatus =
    typeof errObj?.status === "number"
      ? errObj.status
      : typeof errObj?.statusCode === "number"
      ? errObj.statusCode
      : typeof errObj?.response?.status === "number"
      ? errObj.response.status
      : undefined;
  if (directStatus) return directStatus;

  const statusMatch =
    rawText.match(/\b(?:HTTP|status(?:\s+code)?)\s*[:=]?\s*(4\d{2}|5\d{2})\b/i) ||
    rawText.match(/^\s*(400|401|403|404|409|422|429|500|502|503|504)\b/);
  if (statusMatch) {
    return Number(statusMatch[1]);
  }
  return undefined;
}

function extractRawText(error: unknown): string {
  if (typeof error === "string") return error.trim();
  if (!error || typeof error !== "object") return "";
  const errObj = error as Record<string, any>;

  const nestedCandidates = [
    errObj?.body?.error?.explanation,
    errObj?.body?.detail?.explanation,
    errObj?.detail?.explanation,
    errObj?.error?.explanation,
    typeof errObj?.body?.detail === "string" ? errObj.body.detail : undefined,
    typeof errObj?.detail === "string" ? errObj.detail : undefined,
    typeof errObj?.body?.message === "string" ? errObj.body.message : undefined,
    typeof errObj?.response?.data?.detail === "string" ? errObj.response.data.detail : undefined,
    typeof errObj?.response?.data?.message === "string" ? errObj.response.data.message : undefined,
    typeof errObj?.message === "string" ? errObj.message : undefined,
  ];

  for (const candidate of nestedCandidates) {
    if (typeof candidate === "string" && candidate.trim()) {
      return candidate.trim();
    }
  }

  const detailArray = Array.isArray(errObj?.detail)
    ? errObj.detail
    : Array.isArray(errObj?.body?.detail)
    ? errObj.body.detail
    : null;
  if (detailArray && detailArray.length > 0) {
    const first = detailArray[0];
    const loc = Array.isArray(first?.loc) ? first.loc : [];
    const lastField = loc.filter((s: unknown) => s !== "body" && s !== "response").pop();
    const msg = String(first?.msg || "").replace(/^Value error,\s*/i, "").trim();
    if (lastField && msg) {
      return `field '${String(lastField)}' ${msg}`;
    }
    if (msg) return msg;
  }

  return "";
}

function tryHumanizeValidationMessage(raw: string): string | null {
  const cleaned = raw
    .replace(/^(?:ValidationException|ValueError|PydanticCustomError|HTTPException|Error)\s*:\s*/i, "")
    .replace(/^Value error,\s*/i, "")
    .trim();

  // e.g. "field 'discount_value' must be > 0"
  const gtZero = cleaned.match(/^(?:field\s+)?['"`]?([a-zA-Z0-9_]+)['"`]?\s+must\s+be\s*(?:>|greater\s+than)\s*0\.?$/i);
  if (gtZero) {
    return `Please enter a ${humanizeFieldName(gtZero[1])} greater than 0.`;
  }

  // e.g. "field 'qty' must be >= 0"
  const gteZero = cleaned.match(/^(?:field\s+)?['"`]?([a-zA-Z0-9_]+)['"`]?\s+must\s+be\s*(?:>=|at\s+least)\s*0\.?$/i);
  if (gteZero) {
    return `${capitalizeFirst(humanizeFieldName(gteZero[1]))} cannot be negative.`;
  }

  // e.g. "field 'sku_code' is required" or "field 'name' cannot be empty"
  const requiredField = cleaned.match(/^(?:field\s+)?['"`]?([a-zA-Z0-9_]+)['"`]?\s+(?:is\s+required|cannot\s+be\s+(?:empty|blank)|missing)\.?$/i);
  if (requiredField) {
    return `Please enter a valid ${humanizeFieldName(requiredField[1])}.`;
  }

  // Generic "Row N -> field: message" or "field: message"
  const fieldColon = cleaned.match(/^(Row\s+\d+\s*(?:→|->)\s*)?([a-zA-Z0-9_]+)\s*:\s*(.+)$/);
  if (fieldColon) {
    const rowPrefix = fieldColon[1] ? `${fieldColon[1].trim()} ` : "";
    const fieldLabel = humanizeFieldName(fieldColon[2]);
    const rest = fieldColon[3].trim();
    if (!isTechnicalText(rest)) {
      return `${rowPrefix}${capitalizeFirst(fieldLabel)}: ${rest}`;
    }
  }

  return null;
}

function mapStatusToFriendly(status: number, fallback?: string): string {
  switch (status) {
    case 401:
      return MSG.SESSION_EXPIRED;
    case 403:
      return MSG.PERMISSION_DENIED;
    case 404:
      return MSG.NOT_FOUND;
    case 409:
      return MSG.CONFLICT;
    case 400:
    case 422:
      return MSG.VALIDATION_ERROR;
    case 429:
      return "Too many requests were sent too quickly. Wait a moment and try again.";
    case 502:
    case 503:
    case 504:
      return MSG.SERVICE_UNAVAILABLE;
    case 500:
    default:
      if (status >= 500) return MSG.SERVER_ERROR;
      return fallback || MSG.UNKNOWN_ERROR;
  }
}

/**
 * Converts any API error, HTTP status code, network exception, or unknown value
 * into a polite, plain-language message safe for store staff and managers.
 * Logs non-trivial technical errors to `console.error` for developers.
 */
export function toFriendlyError(error: unknown, fallback?: string): string {
  if (error != null && typeof error !== "string") {
    console.error("[SMRITI Error]", error);
  }

  const rawText = extractRawText(error);
  const status = extractStatusCode(error, rawText);

  // 1. Network / connection / timeout failures
  const isNetworkFailure =
    (error instanceof TypeError && /fetch|network|load/i.test(error.message)) ||
    /\b(Failed to fetch|NetworkError|Load failed|ERR_NETWORK|ERR_CONNECTION|ECONNREFUSED|ENOTFOUND|network request failed|currently unreachable)\b/i.test(
      rawText
    );
  if (isNetworkFailure) {
    return MSG.NETWORK_ERROR;
  }

  const isTimeout =
    (error instanceof Error && error.name === "AbortError") ||
    /\b(ETIMEDOUT|timeout|timed out)\b/i.test(rawText);
  if (isTimeout) {
    return MSG.TIMEOUT_ERROR;
  }

  // 2. Auth / JWT / session expiry
  if (
    status === 401 ||
    /\b(jwt\s*expired|token\s+is\s+invalid|token\s*expired|not\s+authenticated|unauthenticated)\b/i.test(
      rawText
    )
  ) {
    if (/incorrect\s+username|invalid\s+credentials|wrong\s+password/i.test(rawText)) {
      return "Incorrect username or password. Please check your details and try again.";
    }
    return MSG.SESSION_EXPIRED;
  }

  // 3. Permission denied (HTTP 403 or non-technical auth refusal — skip if OS file path/stack leak)
  if (
    status === 403 ||
    (!isTechnicalText(rawText) && /\b(forbidden|permission\s+denied|not\s+authorized)\b/i.test(rawText))
  ) {
    return MSG.PERMISSION_DENIED;
  }

  // 4. Not found
  if (status === 404 && (!rawText || /^(?:HTTP\s*)?404\b|not found/i.test(rawText))) {
    return MSG.NOT_FOUND;
  }

  // 5. Server errors / Database constraint errors
  if (
    (status !== undefined && status >= 500) ||
    /\b(internal\s+server\s+error|postgresql|postgres|psycopg|sqlalchemy|constraint\s+violation|syntax\s+error\s+at\s+or\s+near)\b/i.test(
      rawText
    )
  ) {
    return status && [502, 503, 504].includes(status)
      ? MSG.SERVICE_UNAVAILABLE
      : MSG.SERVER_ERROR;
  }

  // 6. Common backend validation patterns (including ValidationException & snake_case fields)
  if (rawText) {
    const humanizedValidation = tryHumanizeValidationMessage(rawText);
    if (humanizedValidation && !isTechnicalText(humanizedValidation)) {
      return humanizedValidation;
    }
  }

  // 7. Structured HREP explanation or clean existing message
  const cleaned = rawText
    .replace(/^Request failed with status \d+\s*/i, "")
    .replace(/^(?:Error|Warning)\s*:\s*/i, "")
    .trim();

  if (
    cleaned &&
    cleaned.length <= 220 &&
    !isTechnicalText(cleaned) &&
    !/^\s*(?:bad request|unprocessable entity|conflict|not found)\s*$/i.test(cleaned)
  ) {
    return cleaned;
  }

  // 8. Fallback by HTTP status code or provided fallback
  if (status !== undefined) {
    return mapStatusToFriendly(status, fallback);
  }

  return fallback || MSG.SERVER_ERROR;
}
