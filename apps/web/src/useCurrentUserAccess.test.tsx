// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { getStoredSessionToken, storeSessionToken, type CurrentUser } from "./auth.js";
import { useCurrentUserAccess } from "./useCurrentUserAccess.js";

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

it("keeps a saved profile when older revalidations finish in either order", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  storeSessionToken("current");
  const user: CurrentUser = {
    name: "Initial",
    email: "local@example.test",
    id: "local",
    role: "user",
    status: "active"
  };
  const pending: Array<(response: Response) => void> = [];
  vi.stubGlobal("fetch", () => new Promise<Response>((resolve) => pending.push(resolve)));
  const host = document.createElement("div");
  const root = createRoot(host);
  function Profile() {
    const { currentUser, applyProfileUpdate } = useCurrentUserAccess();
    return (
      <button onClick={() => applyProfileUpdate({ ...user, name: "Saved" })}>
        {currentUser?.name}
      </button>
    );
  }
  const refresh = () => document.dispatchEvent(new Event("visibilitychange"));
  try {
    await act(async () => {
      root.render(<Profile />);
    });
    await act(async () => pending.shift()!(Response.json({ user })));
    expect(host.textContent).toBe("Initial");
    for (const order of [
      [0, 1],
      [1, 0]
    ]) {
      for (const status of [200, 401]) {
        refresh();
        refresh();
        expect(pending).toHaveLength(2);
        act(() => host.querySelector("button")!.click());
        for (const index of order) {
          await act(async () => pending[index]!(Response.json({ user }, { status })));
          expect(host.textContent).toBe("Saved");
          expect(getStoredSessionToken()).toBe("current");
        }
        pending.length = 0;
        refresh();
        await act(async () => pending.shift()!(Response.json({ user })));
        expect(host.textContent).toBe("Initial");
      }
    }
  } finally {
    act(() => root.unmount());
  }
});
