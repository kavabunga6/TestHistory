// @vitest-environment jsdom
import { webcrypto } from "node:crypto";
import { TextEncoder } from "node:util";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { TestRailImportStage as Stage } from "@testhistory/contracts";
import {
  readLegacyAttempts,
  legacyStages,
  exportAttempt,
  retryStages,
  issueLimit,
  fingerprint
} from "./TestRailMigrationHistory.js";
import { useTestRailMigrationLog } from "./TestRailMigrationLog.js";

const actor = "operator@example.test";
const secret = "do-not-store";
const project = "project-sensitive-string";
const host = document.createElement("div");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
beforeEach(() => {
  vi.stubGlobal("crypto", webcrypto);
  vi.stubGlobal("TextEncoder", TextEncoder);
  localStorage.clear();
  localStorage.setItem("testhistory.actorId", actor);
});
afterEach(() => {
  host.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
});

// Snapshots were written by older browser versions. Do not rely on a live
// import to manufacture them or let the current client modify them.
const read = () => readLegacyAttempts(actor, project);
async function seed(attempts: unknown[]) {
  const key =
    "testhistory:testrail-log:v1:" + (await fingerprint(JSON.stringify([actor, project])));
  localStorage.setItem(key, JSON.stringify(attempts));
  return key;
}

function saved(stage: Stage, count = 0, complete = true) {
  return {
    stage,
    complete,
    processed: 5,
    batches: 1,
    failed: count,
    partial: !!count,
    issues: Array.from({ length: count }, (_, i) => ({
      caseId: i + 1,
      batch: 1,
      reason: "missing_case"
    }))
  };
}

it("reads generated v1 histories without writes and retries only selected stages and their dependents", async () => {
  let state = 1879;
  const next = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) >>> 16;
  const seen = new Set<string>();
  const entries = [];
  for (let n = 0; n < 75; n++) {
    const choice = 1 + (n % 15);
    const chosen = legacyStages.filter((_, i) => choice & (1 << i));
    const retry = new Set<Stage>();
    const stop = next() % (chosen.length + 1);
    const stages = chosen.map((stage, index) => {
      seen.add(stage);
      const complete = index < stop;
      const count = complete && next() % 4 === 0 ? 1 : 0;
      if (!complete || count) {
        retry.add(stage);
        if (stage === "cases") chosen.forEach((s) => retry.add(s));
        if (stage === "runs") retry.add("details");
      }
      return saved(stage, count, complete);
    });
    const status = stop === chosen.length ? "completed" : n % 2 ? "interrupted" : "stopped";
    seen.add(status);
    entries.unshift({
      sourceProjectId: n + 1,
      startedAt: n + 1,
      status,
      stages,
      failedAt: chosen[stop]
    });
    const key = await seed(entries);
    const attempts = await read();
    expect(attempts.map((t) => t.sourceProjectId)).toEqual(
      [n + 1, n, n - 1].filter((id) => id > 0)
    );
    const latest = attempts[0]!;
    expect(latest).toMatchObject({ status, stages });
    expect(retryStages(latest)).toEqual(chosen.filter((stage) => retry.has(stage)));
    expect(localStorage.getItem(key)).toBe(JSON.stringify(entries));
  }
  expect(seen).toEqual(new Set([...legacyStages, "completed", "interrupted", "stopped"]));
});

it("exports only allowed source IDs, reason codes and counts from a modified snapshot", async () => {
  const key = await seed([
    {
      sourceProjectId: 71,
      startedAt: 1,
      status: "completed",
      apiKey: secret,
      email: actor,
      continuation: secret,
      stages: [
        {
          ...saved("runs"),
          message: secret,
          issues: [
            { reason: actor, caseId: Number.MAX_SAFE_INTEGER + 1 },
            { reason: "__proto__", caseId: -5 },
            { reason: "missing_case", caseId: 11, runId: 4, planId: 7 }
          ]
        },
        {
          ...saved("details"),
          issues: [
            {
              reason: "missing_result",
              testId: 11,
              resultId: 15,
              userId: 2,
              milestoneId: 5,
              runId: 4,
              email: secret
            }
          ]
        },
        { stage: actor, issues: [] }
      ]
    }
  ]);
  const exported = exportAttempt((await read())[0]!);
  for (const candidate of [key, JSON.stringify(exported)]) {
    for (const value of [actor, project, secret, "apiKey", "continuation", "__proto__"])
      expect(candidate).not.toContain(value);
  }
  expect(exported.stages[0]!.issues).toMatchObject([
    { reason: "unknown_issue" },
    { reason: "unknown_issue" },
    {
      reason: "missing_case",
      caseId: 11,
      runId: 4,
      planId: 7,
      message: expect.stringContaining("Кейс")
    }
  ]);
  expect(exported.stages[1]!.issues).toMatchObject([
    { testId: 11, resultId: 15, userId: 2, milestoneId: 5, runId: 4, reason: "missing_result" }
  ]);
  expect(exported.stages[0]!.issues[0]).not.toHaveProperty("caseId");
  expect(exported.stages[0]!.issues[1]).not.toHaveProperty("caseId");
  expect(await readLegacyAttempts(actor, "other")).toEqual([]);
  expect(await readLegacyAttempts("different@example.test", project)).toEqual([]);
  for (const bad of ["bad json", "[]", "{}", "[null]", " ".repeat(3_000_001)]) {
    localStorage.setItem(key, bad);
    expect(await read()).toEqual([]);
  }
});

it("identifies a pending stage and preserves past errors without treating old jobs as running", async () => {
  await seed([
    {
      sourceProjectId: 7,
      startedAt: 3,
      status: "running",
      stages: [saved("cases"), saved("authoring", 3, false), saved("details", 0, false)]
    },
    ...[422, 500].map((httpStatus) => ({
      sourceProjectId: 8,
      startedAt: 1,
      status: "interrupted",
      httpStatus,
      stages: [saved("details", 0, false)]
    }))
  ]);
  const [current, auth, server] = await read();
  expect(current).toMatchObject({
    sourceProjectId: 7,
    status: "unfinished",
    failedAt: "authoring"
  });
  expect(current!.stages[1]).toMatchObject({
    complete: false,
    batches: 1,
    processed: 5,
    failed: 3
  });
  expect(retryStages(current!)).toEqual(["authoring", "details"]);
  expect(exportAttempt(auth!)).toMatchObject({
    httpStatus: 422,
    message: expect.stringContaining("ключ API")
  });
  expect(exportAttempt(server!).message).toContain("TestHistory");
});

it("shares the issue budget across stages and keeps omission markers and batch numbers", async () => {
  for (const limit of [0, 99, 100, issueLimit - 1, issueLimit, issueLimit + 1]) {
    const cases = saved("cases", limit);
    cases.issues.forEach((issue, i) => {
      issue.batch = 1 + Math.floor(i / 100);
    });
    await seed([
      {
        sourceProjectId: 9,
        startedAt: 1,
        status: "completed",
        stages: [
          { ...cases, possiblyTruncated: limit >= 100 },
          { ...saved("runs", 101), omitted: 101, possiblyTruncated: true }
        ]
      }
    ]);
    const current = (await read())[0]!;
    const [first, second] = current.stages;
    expect(first!.issues).toEqual(cases.issues.slice(0, issueLimit));
    expect(first!.possiblyTruncated).toBe(limit >= 100);
    expect(second!.issues).toHaveLength(Math.max(0, Math.min(101, issueLimit - limit)));
    expect(second).toMatchObject({ omitted: 101, possiblyTruncated: true, failed: 101 });
    expect(retryStages(current)).toEqual(limit ? ["cases", "runs"] : ["runs"]);
  }
});

it("does not block server jobs when storage or Web Crypto is unavailable", async () => {
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
    throw new Error(secret);
  });
  expect(await read()).toEqual([]);
  vi.stubGlobal("crypto", undefined);
  expect(await read()).toEqual([]);
});

it("offers the retry selection only for the matching connected project, and switches actor without revealing previous data", async () => {
  const root = createRoot(host);
  document.body.appendChild(host);
  const retry = vi.fn();
  await seed([
    {
      sourceProjectId: 12,
      startedAt: 1,
      status: "interrupted",
      failedAt: "runs",
      httpStatus: 429,
      sourceHash: await fingerprint(
        JSON.stringify(["server", "https://source.example.test/tr/index.php"])
      ),
      stages: [saved("cases"), saved("runs", 60, false), saved("details", 0, false)]
    }
  ]);
  function View({
    id,
    busy = false,
    baseUrl = "https://source.example.test/tr/"
  }: {
    id: number;
    busy?: boolean;
    baseUrl?: string;
  }) {
    return useTestRailMigrationLog(project, {
      busy,
      sourceProjectId: id,
      onRetry: retry,
      deployment: "server",
      baseUrl
    });
  }
  try {
    await act(async () => root.render(<View id={45} />));
    await vi.waitFor(async () => {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 1));
      });
      expect(host.querySelector(".rail-migration-log")).toBeTruthy();
    });
    const details = host.querySelector<HTMLDetailsElement>(".rail-migration-log")!;
    await act(async () => {
      details.open = true;
      details.dispatchEvent(new Event("toggle"));
    });
    const button = () => host.querySelectorAll<HTMLButtonElement>(".rail-log-actions button")[1]!;
    expect(host.textContent).toContain("HTTP 429");
    expect(host.textContent).toContain("missing_case");
    expect(host.textContent).toContain("C25");
    expect(host.textContent).not.toContain("C26");
    expect(button().disabled).toBe(true);
    await act(async () => root.render(<View id={12} baseUrl="https://other.example.test" />));
    expect(button().disabled).toBe(true);
    await act(async () => root.render(<View id={12} busy />));
    expect(button().disabled).toBe(true);
    await act(async () => root.render(<View id={12} />));
    await vi.waitFor(async () => {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 1));
      });
      expect(button().disabled).toBe(false);
    });
    await act(async () => button().click());
    expect(retry).toHaveBeenCalledWith(["runs", "details"]);
    await act(async () =>
      host.querySelector<HTMLButtonElement>(".rail-log-issues button")!.click()
    );
    expect(host.textContent).toContain("C50");
    await act(async () => {
      localStorage.setItem("testhistory.actorId", "another");
      window.dispatchEvent(new Event("testhistory-auth-changed"));
    });
    expect(host.textContent).not.toContain("missing_case");
  } finally {
    await act(async () => root.unmount());
  }
});
