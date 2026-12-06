import React from "react";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { LoginScreen } from "../components/LoginScreen";
import {
  clearRememberedOperatorAtExpiry,
  REMEMBERED_OPERATOR_EXPIRY,
  REMEMBERED_OPERATOR_KEY,
} from "../lib/loginRememberedOperator";

describe("LoginScreen", () => {
  it("does not mark a demo persona selected before its credentials are chosen", () => {
    const markup = renderToStaticMarkup(
      <LoginScreen onLoginSuccess={() => undefined} />,
    );

    expect(markup).toMatch(/aria-pressed="false" aria-label="Login as Manager"/);
    expect(markup).not.toContain('aria-pressed="true"');
  });

  it("clears the previously remembered operator once the expiry is reached", () => {
    const values = new Map<string, string>([[REMEMBERED_OPERATOR_KEY, "old-operator"]]);
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      removeItem: (key: string) => values.delete(key),
      setItem: (key: string, value: string) => values.set(key, value),
    };

    expect(clearRememberedOperatorAtExpiry(storage, REMEMBERED_OPERATOR_EXPIRY - 1)).toBe(false);
    expect(values.get(REMEMBERED_OPERATOR_KEY)).toBe("old-operator");
    expect(clearRememberedOperatorAtExpiry(storage, REMEMBERED_OPERATOR_EXPIRY)).toBe(true);
    expect(values.has(REMEMBERED_OPERATOR_KEY)).toBe(false);

    values.set(REMEMBERED_OPERATOR_KEY, "new-operator");
    expect(clearRememberedOperatorAtExpiry(storage, REMEMBERED_OPERATOR_EXPIRY + 1)).toBe(false);
    expect(values.get(REMEMBERED_OPERATOR_KEY)).toBe("new-operator");
  });
});
