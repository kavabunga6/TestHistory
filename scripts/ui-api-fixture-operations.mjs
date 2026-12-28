import assert from "node:assert/strict";
import { createUiFixtureSession } from "./ui-api-fixtures.mjs";

const updatedAt = "2026-06-05T12:06:30Z",
  createdAt = "2026-06-05T11:55:02Z";
const railId = "febd885f-33b9-4e31-b19a-3bd3bfe521ac";
const MiB = 1024 ** 2;
const common = { createdAt, updatedAt, log: [], omitted: 0 };
const jobList = [
  {
    ...common,
    id: "ingest-25",
    kind: "upload",
    state: "running",
    stage: "receive",
    processed: 17,
    total: 32,
    progressUnit: "chunks",
    launchId: "L-1289"
  },
  {
    ...common,
    id: railId,
    kind: "testrail",
    mode: "apply",
    state: "paused",
    stage: "details",
    processed: 3,
    total: 5,
    progressUnit: "stages",
    action: "resume",
    reason: "connection",
    log: [
      { stage: "details", reason: "connection", batch: 4, count: 1 },
      { stage: "cases", reason: "notice", batch: 2, count: 7 }
    ]
  },
  {
    ...common,
    id: "ci-25",
    kind: "ci",
    state: "completed",
    stage: "automation",
    pipelineUrl: "https://ci.example.test/projects/25",
    launchId: "L-1289"
  },
  {
    ...common,
    id: "delivery-3",
    kind: "delivery",
    stage: "notification",
    state: "failed",
    action: "retry",
    attempts: 4,
    revision: 4,
    reason: "delivery",
    responseStatus: 503
  },
  {
    ...common,
    id: "ingest-24",
    kind: "upload",
    state: "partial",
    stage: "parse",
    processed: 15,
    total: 16,
    progressUnit: "files",
    reason: "checksum",
    launchId: "L-1289",
    log: [{ stage: "parse", reason: "checksum", count: 1 }]
  }
];
const timing = { count: 482, errors: 3, sampleSize: 256, p95Ms: 138 };
const storage = { totalBytes: 256000 * MiB, availableBytes: 149000 * MiB };
const metrics = {
  sampledAt: updatedAt,
  backupStorage: storage,
  persistence: {
    driver: "file",
    storage,
    spool: storage,
    writable: true,
    migrated: true,
    lastWriteFailureAt: null,
    multipartCleanup: { retried: 2, unconfirmed: 1 },
    snapshotBytes: 86 * MiB
  },
  runtime: {
    uptimeSeconds: 42001,
    cpuPercent: 12.5,
    rssBytes: 390 * MiB,
    heapBytes: 212 * MiB,
    externalBytes: 84 * MiB,
    arrayBuffersBytes: 72 * MiB,
    lagP95Ms: 20.9
  },
  uploads: {
    bytes: 16 * MiB,
    jobs: 2,
    peakBytes: 24 * MiB,
    peakJobs: 3,
    open: 2,
    receivedBytes: 128 * MiB,
    refused: 0,
    queued: 2,
    processing: 2,
    failed: 1,
    partial: 1,
    oldestSeconds: 13,
    inboundBytes: 8 * MiB,
    inboundLimit: 128 * MiB,
    inboundPeak: 56 * MiB,
    inboundRefused: 0
  },
  timings: { receive: timing, commit: timing, process: timing, download: timing },
  backup: {
    status: "idle",
    configured: true,
    intervalMinutes: 10080,
    schedule: {
      revision: "08a274ad-402a-45ea-a1e0-b0b26c9fe4ba",
      timing: { kind: "weekly", weekday: 6, time: "03:00", timeZone: "Europe/Moscow" },
      retentionDays: 30
    },
    drill: { status: "passed", checkedAt: updatedAt, durationMs: 42000 },
    nextAt: "2026-06-06T00:00:00Z",
    last: {
      format: "testhistory-encrypted-v1",
      driver: "file",
      createdAt,
      verifiedAt: updatedAt,
      snapshotBytes: 86 * MiB,
      objects: 3041,
      storedBytes: 4278 * MiB,
      originalBytes: 5431 * MiB,
      durationMs: 61000
    }
  }
};
const backups = Array.from({ length: 7 }, (_, i) => {
  const started = Date.parse(createdAt) - i * 86400000;
  return {
    id: started + "-" + railId + "." + String(i + 1).padStart(32, "0"),
    kind: i % 3 === 0 ? "manual" : "scheduled",
    summary: {
      ...metrics.backup.last,
      createdAt: new Date(started).toISOString(),
      verifiedAt: new Date(started + 61000).toISOString(),
      storedBytes: (4278 - i * 47) * MiB,
      objects: 3041 - i * 21
    },
    drill: i < 2 ? { ...metrics.backup.drill, status: i === 0 ? "passed" : "failed" } : undefined
  };
});
metrics.backup.historyRevision = 1;
metrics.backup.lastId = backups[0].id;
const plan = {
  asOf: updatedAt,
  confirmation: "a".repeat(64),
  limit: 500,
  items: ["image", "text", "video"].map((kind) => ({
    projectId: "project-1",
    kind,
    files: 48,
    storedBytes: 210 * MiB,
    eligible: 25,
    selected: 25,
    selectedBytes: 128 * MiB,
    reclaimableBytes: 128 * MiB,
    excluded: { active: 1, unlinked: 1, shared: 4, diagnostic: 8, retained: 9 }
  })),
  eligible: 75,
  selected: 75,
  reclaimableBytes: 384 * MiB,
  selectedBytes: 384 * MiB
};
const signals = [
  {
    caseId: "PAY-1042",
    name: "Checkout · card authorization",
    branch: "release/2.1",
    owners: ["Payments QA"],
    launchId: "L-1289",
    resultId: "PAY-1042",
    observations: 14,
    failures: 2,
    transitions: 4,
    retries: 3,
    recoveries: 2,
    flaky: true,
    slow: true,
    latestMs: 3700,
    medianMs: 1400,
    samples: 11
  },
  {
    caseId: "PAY-1051",
    name: "RecalculateOrderAfterResumingThePaymentProcess".repeat(4),
    branch: "release/" + "a".repeat(90),
    owners: ["Payments QA"],
    launchId: "L-1289",
    resultId: "PAY-1051",
    observations: 9,
    failures: 0,
    transitions: 0,
    retries: 0,
    recoveries: 0,
    flaky: false,
    slow: true,
    latestMs: 2440,
    medianMs: 1210,
    samples: 8
  }
];
const issue = { stage: "cases", reason: "http-429", batch: 1, kind: "error", caseId: 94 };
const migration = {
  ...common,
  id: railId,
  projectId: "project-1",
  sourceProjectId: 4,
  deployment: "cloud",
  mode: "apply",
  stages: ["cases"],
  stage: "cases",
  status: "partial",
  batches: 2,
  reports: {
    cases: {
      mode: "apply",
      status: "complete",
      processed: 21,
      skipped: 0,
      failed: 1,
      conflicts: 0,
      issues: [issue],
      created: 20,
      updated: 0,
      unchanged: 0,
      folders: 3,
      files: 5
    }
  },
  log: [issue]
};

function caseResponse(api, url) {
  const item = structuredClone(
    api(url.pathname, "GET", null, url.search, "selected-test-case-history")
  );
  if (url.pathname.includes("/results/")) {
    item.quarantine = {
      id: "Q-108",
      status: "active",
      reason: "Issue PAY-337. Reproduced on repeated authentication.",
      mutedAt: updatedAt,
      origin: { type: "actor", actorId: "admin" }
    };
  } else {
    const index = item.history.findIndex((x) => x.resultUuid === "PAY-1042");
    const previous = item.history[index];
    assert.ok(previous);
    item.history.splice(
      index,
      1,
      { ...previous, resultUuid: "PAY-1042-previous", durationMs: 430, retry: true },
      { ...previous, attemptNumber: 2 }
    );
    item.totalResults++;
  }
  return item;
}

export async function mockOperations(page) {
  const api = createUiFixtureSession();
  const state = { scenario: "", adminReads: 0, retries: [], applied: [], backups: 0, resumes: 0 };
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    const { scenario } = state;
    const deliver = (json, status = 200) => route.fulfill({ json, status });
    const fail = () => deliver({ error: "unavailable" }, 503);
    if (path.endsWith("/auth/me")) {
      if (scenario === "expired") return deliver({ error: "expired" }, 401);
      if (scenario.startsWith("viewer")) {
        return deliver({
          auth: { method: "session" },
          user: {
            email: "reader@example.test",
            id: "reader",
            name: "Reader",
            role: "user",
            status: "active"
          }
        });
      }
    }
    if (path.endsWith("/auth/login")) return deliver({ error: "credentials" }, 401);
    if (path.endsWith("/projects")) {
      if (scenario === "projects-empty") return deliver([]);
      if (scenario === "projects-error") return fail();
      if (scenario === "projects-long")
        return deliver([
          { id: "project-1", name: "Web Platform " + "Automation".repeat(28), key: "QA".repeat(40) }
        ]);
    }
    if (scenario === "analytics-error" && path.endsWith("/analytics/results")) return fail();
    if (scenario === "analytics-empty" && path.endsWith("/analytics/results")) {
      const value = api(
        path,
        request.method(),
        request.postData(),
        "?q=empty-synthetic-project",
        "analytics"
      );
      return deliver({ ...value, metrics: { ...value.metrics, total: 0 } });
    }
    if (scenario.startsWith("case-") && /\/(?:test-cases|results)\/PAY-1042$/.test(path))
      return deliver(caseResponse(api, url));
    if (path.endsWith("/integrations/testrail/jobs")) return deliver({ items: [migration] });
    if (path.endsWith("/jobs/" + railId)) return deliver({ job: migration });
    if (path.endsWith("/jobs/" + railId + "/resume")) {
      state.resumes++;
      return deliver({ reason: "connection_required" }, 409);
    }
    if (path.endsWith("/operations/jobs")) {
      if (scenario === "jobs-error") return fail();
      if (scenario === "jobs-loading") await state.hold;
      const items =
        scenario === "jobs-empty"
          ? []
          : jobList.filter((item) =>
              ["kind", "state"].every(
                (k) => !url.searchParams.has(k) || url.searchParams.get(k) === item[k]
              )
            );
      return deliver({
        items,
        total: items.length,
        offset: 0,
        limit: 25,
        historyLimit: 250,
        limited: false
      });
    }
    if (path.endsWith("/operations/deliveries/delivery-3/retry")) {
      state.retries.push(request.postDataJSON());
      return deliver({ status: "queued" }, 202);
    }
    if (path.endsWith("/operations/metrics")) {
      state.adminReads++;
      if (scenario === "server-cron") {
        const timing = {
          kind: "cron",
          expression: "0,5,10,15,20,25,30,35,40,45,50,55 6-22 * JAN-DEC MON-FRI",
          timeZone: "Europe/Moscow"
        };
        return deliver({
          ...metrics,
          backup: {
            ...metrics.backup,
            intervalMinutes: 0,
            schedule: { ...metrics.backup.schedule, timing },
            nextAt: "2026-06-08T03:00:00Z"
          }
        });
      }
      return deliver(
        scenario === "server-disabled"
          ? { ...metrics, backup: { status: "disabled", configured: false, intervalMinutes: 0 } }
          : metrics
      );
    }
    if (path.endsWith("/operations/backups/cron/preview")) {
      if (state.cronUnavailable) return fail();
      if (request.postDataJSON().expression.startsWith("*/0 ")) return deliver({ issue: "minute" });
      return deliver({
        calculatedAt: "2026-06-07T10:00:00.000Z",
        runs: ["2026-06-08T00:00:00.000Z", "2026-06-09T00:00:00.000Z", "2026-06-10T00:00:00.000Z"]
      });
    }
    if (path.endsWith("/operations/backups")) {
      if (request.method() === "GET") {
        const offset = Number(url.searchParams.get("offset"));
        const limit = Number(url.searchParams.get("limit"));
        const page = backups.slice(offset, offset + limit);
        const items = state.incompleteBackups ? page.slice(0, 1) : page;
        return deliver({
          items,
          limit,
          offset,
          total: backups.length,
          unavailable: page.length - items.length
        });
      }
      state.backups++;
      return deliver({ status: "capture" }, 202);
    }
    if (path.endsWith("/operations/retention/status") && scenario === "storage-status-error")
      return fail();
    if (path.endsWith("/operations/retention/status"))
      return deliver(
        scenario === "storage-running"
          ? {
              id: "synthetic",
              status: "running",
              startedAt: createdAt,
              selected: 75,
              selectedBytes: 384 * MiB,
              progress: { processed: 10, total: 50 }
            }
          : { status: "idle" }
      );
    if (path.endsWith("/operations/retention/preview")) return deliver(plan);
    if (path.endsWith("/operations/retention/apply")) {
      state.applied.push(request.postDataJSON());
      return deliver({ error: "backup_required" }, 409);
    }
    if (path.endsWith("/analytics/stability")) {
      const kind = url.searchParams.get("kind");
      const query = url.searchParams.get("query")?.toLowerCase();
      const items = signals.filter((item) => {
        if (kind && !(kind === "recovered" ? item.recoveries : item[kind])) return false;
        return (
          !query ||
          [item.name, item.caseId, item.branch, ...item.owners].some((value) =>
            value.toLowerCase().includes(query)
          )
        );
      });
      return deliver({
        items,
        total: items.length,
        offset: 0,
        limit: 25,
        launches: 18,
        variants: 280,
        flaky: 1,
        slow: 2,
        recovered: 1
      });
    }
    return route.fallback();
  });
  return state;
}
