/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 6.99.34
 * Created      : 2026-12-09
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Internal
 */

const TECHNICAL_PATTERN =
  /(\{|\}|Traceback|SyntaxError|TypeError|ReferenceError|SQL|postgres|SELECT\s|INSERT\s|Exception|stack|<anonymous>|\/[a-z0-9._-]+\/[a-z0-9._-]+)/i;

/**
 * Converts a caught client/API error into a plain business-language string
 * per SMRITI HREP (no raw JSON, exception types, SQL, or file paths).
 */
export function toBusinessErrorMessage(
  err: unknown,
  fallback = "We could not complete your request right now. Please try again."
): string {
  const anyErr = err as any;
  const hrepExplanation =
    typeof anyErr?.body?.error?.explanation === "string"
      ? anyErr.body.error.explanation.trim()
      : typeof anyErr?.body?.explanation === "string"
      ? anyErr.body.explanation.trim()
      : "";
  if (hrepExplanation && !TECHNICAL_PATTERN.test(hrepExplanation)) {
    return hrepExplanation;
  }

  const raw =
    typeof err === "string"
      ? err
      : typeof anyErr?.message === "string"
      ? anyErr.message
      : "";
  const cleaned = raw.trim();
  if (!cleaned || cleaned.length > 220 || TECHNICAL_PATTERN.test(cleaned)) {
    return fallback;
  }
  return cleaned;
}
