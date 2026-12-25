// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import {
  getStoredSessionToken,
  personalTokenStatus,
  storeSessionToken,
  updateProfileName
} from "./auth.js";

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

it("marks personal tokens expired at the exact boundary, preserving revocations", () => {
  const now = Date.parse("2026-03-08T11:00:00Z");
  for (const delta of [-86_400_000, -1, 0, 1, 86_400_000]) {
    const expiresAt = new Date(now + delta).toISOString();
    expect(personalTokenStatus({ status: "active", expiresAt }, now)).toBe(
      delta > 0 ? "active" : "expired"
    );
    expect(personalTokenStatus({ status: "revoked", expiresAt }, now)).toBe("revoked");
  }
  expect(personalTokenStatus({ status: "active" }, now)).toBe("active");
});

it("discards a profile response when another tab switches sessions during JSON parsing", async () => {
  storeSessionToken("first");
  const fetchMock = vi.fn().mockResolvedValue({
    ok: true,
    json: async () => {
      storeSessionToken("second");
      return { user: { id: "first" } };
    }
  });
  vi.stubGlobal("fetch", fetchMock);
  await expect(updateProfileName("Renamed")).rejects.toMatchObject({ status: 401 });
  expect(getStoredSessionToken()).toBe("second");
});
