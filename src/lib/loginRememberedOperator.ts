export const REMEMBERED_OPERATOR_EXPIRY = Date.parse("2026-12-06T12:30:00Z");
export const REMEMBERED_OPERATOR_KEY = "smriti_saved_operator";

const EXPIRY_APPLIED_KEY = "smriti_saved_operator_expiry_applied";

export function clearRememberedOperatorAtExpiry(
  storage: Pick<Storage, "getItem" | "removeItem" | "setItem">,
  now: number = Date.now(),
): boolean {
  if (now < REMEMBERED_OPERATOR_EXPIRY || storage.getItem(EXPIRY_APPLIED_KEY) === "true") {
    return false;
  }

  storage.removeItem(REMEMBERED_OPERATOR_KEY);
  storage.setItem(EXPIRY_APPLIED_KEY, "true");
  return true;
}
