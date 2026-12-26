import { afterEach, describe, expect, it, vi } from "vitest";
import { readResource } from "./mcpResourceReadHandler.js";
import { resources } from "./mcpResources.js";

describe("resource URI routing", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("rejects extra path segments and encoded separators in route names before fetching", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const unsupported = [
      ...resources.map(({ uri }) => uri.replace(/\{\w+\}/g, "id") + "/extra/extra/extra"),
      "testhistory://projects/p/defect-mutes%2Fprojection/replay",
      "testhistory://test-cases/t/history%2Fcompare/permission-audit",
      "testhistory://launches/l/quality-gate%2Fmute-effects",
      "testhistory://security/audit%2Fexport/evaluate",
      "testhistory://uploads/u/archive%2Fstatus"
    ];
    for (const uri of unsupported) {
      expect(await readResource("request", { uri }), uri).toEqual({
        jsonrpc: "2.0",
        id: "request",
        error: { code: -32602, message: `Unsupported TestHistory resource URI: ${uri}` }
      });
    }
    expect(fetch).not.toHaveBeenCalled();
  });

  it("keeps an encoded project id in one REST segment and returns string payloads as JSON", async () => {
    const fetch = vi.fn(async () => Response.json("ready"));
    vi.stubGlobal("fetch", fetch);

    for (const project of ["a/b", "a%2Fb", "a b", "a?b#c"]) {
      const encoded = encodeURIComponent(project);
      const uri = `testhistory://projects/${encoded}/launches?apiUrl=http%3A%2F%2Fapi.test&branch=release%2Fa`;
      expect(await readResource(0, { uri })).toEqual({
        jsonrpc: "2.0",
        id: 0,
        result: { contents: [{ uri, mimeType: "application/json", text: JSON.stringify("ready") }] }
      });
      expect(fetch).toHaveBeenLastCalledWith(
        new URL(`http://api.test/api/v1/projects/${encoded}/launches?branch=release%2Fa`),
        {}
      );
    }
    expect(fetch).toHaveBeenCalledTimes(4);
  });
});
