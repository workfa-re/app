import { describe, expect, it } from "vitest";
import { appDestinationAfterLogin, getSafeInternalRedirect, safeInternalRedirectOr } from "@/lib/safe-redirect";

describe("safe internal redirects", () => {
  it("preserves normal same-origin app destinations", () => {
    expect(getSafeInternalRedirect("/app-home/activities?conversation=123#chat"))
      .toBe("/app-home/activities?conversation=123#chat");
    expect(getSafeInternalRedirect("/guardian/access?token=abc"))
      .toBe("/guardian/access?token=abc");
  });

  it("rejects absolute, protocol-relative and malformed destinations", () => {
    for (const destination of [
      "https://evil.example/phish",
      "//evil.example/phish",
      "\\\\evil.example\\phish",
      "javascript:alert(1)",
      "/app-home\\@evil.example",
      "\u0000/app-home",
    ]) {
      expect(getSafeInternalRedirect(destination)).toBeNull();
    }
  });

  it("uses a fixed internal fallback for rejected input", () => {
    expect(safeInternalRedirectOr("https://evil.example", "/app-home"))
      .toBe("/app-home");
  });

  it("restores the iPhone section link only on its own page after login", () => {
    const payment = "/app-home/settings/payments?returnTo=%2Fapp-home%2Fjobs";
    expect(appDestinationAfterLogin(payment, "#payment-method-title")).toBe(payment + "#payment-method-title");
    expect(appDestinationAfterLogin("/app-home/profile", "#linked-accounts-heading"))
      .toBe("/app-home/profile#linked-accounts-heading");
    expect(appDestinationAfterLogin(payment, "#linked-accounts-heading")).toBe(payment);
    expect(appDestinationAfterLogin(payment + "#other", "#payment-method-title")).toBe(payment + "#other");
  });

  it("does not copy arbitrary browser fragments into the app", () => {
    for (const fragment of ["#receipt=private", "#access_token=private", "#linked-accounts-heading?private"]) {
      expect(appDestinationAfterLogin("/app-home/profile", fragment)).toBe("/app-home/profile");
    }
    expect(appDestinationAfterLogin("//example.org", "#linked-accounts-heading")).toBe("/app-home");
  });
});
