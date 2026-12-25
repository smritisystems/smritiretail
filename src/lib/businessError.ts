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

import { toFriendlyError } from "../utils/userMessages";

/**
 * Converts a caught client/API error into a plain business-language string
 * per SMRITI HREP (no raw JSON, exception types, SQL, or file paths).
 */
export function toBusinessErrorMessage(
  err: unknown,
  fallback = "We could not complete your request right now. Please try again."
): string {
  return toFriendlyError(err, fallback);
}
