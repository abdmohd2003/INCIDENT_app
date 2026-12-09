import { describe, expect, test } from "bun:test";
import { safeRedirect } from "../src/lib/auth/session";

describe("login redirect boundary", () => {
  test("preserves internal destinations", () => {
    expect(safeRedirect("/incidents?status=OPEN")).toBe("/incidents?status=OPEN");
  });
  test("rejects external URLs, script URLs, backslashes and header characters", () => {
    for (const value of [null, "https://example.com", "//example.com", "javascript:alert(1)", "/\\\\example.com", "/incidents\n"]) {
      expect(safeRedirect(value)).toBe("/dashboard");
    }
  });
});
