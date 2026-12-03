import React from "react";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { LoginScreen } from "../components/LoginScreen";

describe("LoginScreen", () => {
  it("does not mark a demo persona selected before its credentials are chosen", () => {
    const markup = renderToStaticMarkup(
      <LoginScreen onLoginSuccess={() => undefined} />,
    );

    expect(markup).toMatch(/aria-pressed="false" aria-label="Login as Manager"/);
    expect(markup).not.toContain('aria-pressed="true"');
  });
});
