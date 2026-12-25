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

import { describe, it, expect, vi, afterEach } from "vitest";
import { MSG, toFriendlyError, humanizeFieldName } from "../utils/userMessages";

describe("userMessages & toFriendlyError", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("maps network and timeout failures to clean store-friendly messages", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});

    expect(toFriendlyError(new TypeError("Failed to fetch"))).toBe(MSG.NETWORK_ERROR);
    expect(toFriendlyError(new Error("NetworkError when attempting to fetch resource"))).toBe(MSG.NETWORK_ERROR);
    expect(toFriendlyError(new Error("connect ECONNREFUSED 127.0.0.1:8000"))).toBe(MSG.NETWORK_ERROR);

    const abortErr = new Error("Aborted");
    abortErr.name = "AbortError";
    expect(toFriendlyError(abortErr)).toBe(MSG.TIMEOUT_ERROR);
  });

  it("maps HTTP 401, 403, 404, 409, 422, 500, and 503 responses cleanly", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});

    expect(toFriendlyError({ status: 401, message: "JWT expired" })).toBe(MSG.SESSION_EXPIRED);
    expect(toFriendlyError("401 Unauthorized")).toBe(MSG.SESSION_EXPIRED);
    expect(toFriendlyError({ status: 403, message: "Forbidden" })).toBe(MSG.PERMISSION_DENIED);
    expect(toFriendlyError({ status: 404, message: "Not Found" })).toBe(MSG.NOT_FOUND);
    expect(toFriendlyError({ status: 409 })).toBe(MSG.CONFLICT);
    expect(toFriendlyError({ status: 422 })).toBe(MSG.VALIDATION_ERROR);
    expect(toFriendlyError({ status: 500, message: "HTTP 500 Internal Server Error" })).toBe(MSG.SERVER_ERROR);
    expect(toFriendlyError({ status: 503 })).toBe(MSG.SERVICE_UNAVAILABLE);
  });

  it("humanizes backend validation patterns and strips snake_case / exception names", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});

    const valMsg = toFriendlyError(new Error("ValidationException: field 'discount_value' must be > 0"));
    expect(valMsg).toBe("Please enter a discount value greater than 0.");
    expect(valMsg).not.toContain("ValidationException");
    expect(valMsg).not.toContain("discount_value");

    const pydanticMsg = toFriendlyError({
      status: 422,
      detail: [{ loc: ["body", "sku_code"], msg: "is required" }],
    });
    expect(pydanticMsg).toBe("Please enter a valid SKU code.");
    expect(pydanticMsg).not.toContain("sku_code");
    expect(pydanticMsg).not.toContain("422");
  });

  it("blocks PostgreSQL, SQL, JSON, file paths, and tracebacks while logging raw details to console.error", () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const dbErr = new Error('psycopg2.errors.UniqueViolation: duplicate key value violates unique constraint "uq_promo"');
    expect(toFriendlyError(dbErr)).toBe(MSG.SERVER_ERROR);
    expect(errSpy).toHaveBeenCalledWith("[SMRITI Error]", dbErr);

    const sqlErr = new Error("SELECT * FROM item_master WHERE hsn_id = 123 failed");
    expect(toFriendlyError(sqlErr, "Could not load items.")).toBe("Could not load items.");

    expect(toFriendlyError({ raw: true })).toBe(MSG.SERVER_ERROR);
  });

  it("preserves clean structured HREP business explanations without exposing jargon", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});

    const msg = toFriendlyError({
      status: 409,
      body: {
        error: {
          explanation: "This customer invoice number is already recorded.",
        },
      },
    });
    expect(msg).toBe("This customer invoice number is already recorded.");
  });

  it("humanizes snake_case and known retail field names", () => {
    expect(humanizeFieldName("sku_code")).toBe("SKU code");
    expect(humanizeFieldName("hsn_id")).toBe("HSN code");
    expect(humanizeFieldName("min_bill_value")).toBe("minimum bill amount");
    expect(humanizeFieldName("customFieldName")).toBe("custom field name");
  });
});
