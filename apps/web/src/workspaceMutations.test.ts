import { afterEach, describe, expect, it, vi } from "vitest";

import { writeCase } from "./workspaceMutations.js";

const originalFetch = globalThis.fetch;
const originalLocalStorage = globalThis.localStorage;

afterEach(() => {
  globalThis.fetch = originalFetch;
  if (originalLocalStorage === undefined) {
    Reflect.deleteProperty(globalThis, "localStorage");
  } else {
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: originalLocalStorage
    });
  }
  vi.restoreAllMocks();
});

describe("workspace mutations", () => {
  it("creates a named draft in the active project", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ id: "manual-1" }), {
        status: 201,
        headers: { "content-type": "application/json" }
      })
    );
    globalThis.fetch = fetchMock;
    const draft = { name: "Проверка", workflowStatus: "draft" };
    await expect(writeCase("project", draft)).resolves.toEqual({ id: "manual-1" });
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/test-cases",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ ...draft, projectId: "project" })
      })
    );
  });
  it("archives a test case within a project through the authenticated API", async () => {
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: {
        getItem: (key: string) => (key === "testhistory.sessionToken" ? "session-1" : null)
      }
    });
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          id: "case/one",
          updatedAt: "2026-08-08T10:00:00.000Z",
          workflowStatus: "archived"
        }),
        { headers: { "content-type": "application/json" }, status: 200 }
      )
    );
    globalThis.fetch = fetchMock;

    await writeCase("p & 1", { workflowStatus: "archived" }, "case/one");

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/test-cases/case%2Fone?projectId=p%20%26%201",
      expect.objectContaining({
        body: JSON.stringify({ workflowStatus: "archived" }),
        method: "PATCH"
      })
    );
    const headers = new Headers(fetchMock.mock.calls[0]?.[1]?.headers);
    expect(headers.get("authorization")).toBe("Bearer session-1");
    expect(headers.get("content-type")).toBe("application/json");
  });
});
