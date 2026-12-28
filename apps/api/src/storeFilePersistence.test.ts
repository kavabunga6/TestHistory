import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createFileBackedAppStore } from "./storeFilePersistence.js";
import { createApiApp } from "./app.js";
import { withBlockedSnapshot } from "./testSupport/snapshotWriteFailure.js";
import { newTestCaseRecord } from "./storeTestCaseSync.js";

const temporaryDirectories: string[] = [];

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { force: true, recursive: true });
  }
});

describe("file-backed store safety", () => {
  it("round-trips arbitrary nested JSON using storage marker names across restarts", () => {
    const file = createTemporaryStorePath();
    const values = [];
    for (const marker of [true, false, "literal", null, 1]) {
      for (const entries of [
        [],
        [1],
        null,
        [["k", "v"]],
        [["__proto__", "value"]],
        [[1], ["x", "y"]]
      ]) {
        const inner = { __testhistoryMap: marker, entries };
        values.push(inner, { __testhistoryMap: true, entries: [["data", inner]] });
      }
    }
    const store = createFileBackedAppStore(file);
    try {
      store.testCases.set(
        "custom",
        Object.assign(newTestCaseRecord("shop", "custom", { name: "Data" }), { values })
      );
    } finally {
      store.closePersistence?.();
    }
    for (let n = 0; n < 3; n++) {
      const reopened = createFileBackedAppStore(file);
      try {
        expect(reopened.testCases.get("custom")).toMatchObject({ values });
      } finally {
        reopened.closePersistence?.();
      }
    }
  });

  it("rolls back failed project creation and rejects mutations until the disk is writable again", async () => {
    const file = createTemporaryStorePath();
    const store = createFileBackedAppStore(file, { autosaveMs: 60_000 });
    const app = await createApiApp(store);
    const create = () =>
      app.inject({
        method: "POST",
        url: "/api/v1/projects",
        payload: { key: "SAFE", name: "Durable project" }
      });
    try {
      await withBlockedSnapshot(file, async () => {
        const failed = await create();
        expect(failed.statusCode).toBe(503);
        expect(failed.body).not.toContain(file);
        expect(store.projects.size).toBe(0);
        expect((await app.inject({ method: "GET", url: "/health" })).statusCode).toBe(503);
        expect((await app.inject({ method: "GET", url: "/api/v1/projects" })).statusCode).toBe(200);
        for (const method of ["POST", "PUT", "PATCH", "DELETE"] as const) {
          const denied = await app.inject({ method, url: "/api/v1/projects" });
          expect(denied.statusCode).toBe(503);
          expect(denied.json().error).toBe("PersistenceUnavailable");
        }
      });
      store.flushPersistence?.();
      expect((await app.inject({ method: "GET", url: "/health" })).statusCode).toBe(200);
      const saved = await create();
      expect(saved.statusCode).toBe(201);
      expect(readFileSync(file, "utf8")).toContain(saved.json().id);
      expect((await create()).statusCode).toBe(409);
    } finally {
      await app.close();
    }
  });

  it("keeps v1 snapshots readable through generated save, delete and restart sequences", () => {
    const file = createTemporaryStorePath();
    let store = createFileBackedAppStore(file);
    const expected = new Map<string, string>();
    let seed = 164;
    try {
      for (let n = 0; n < 60; n++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        const key = "case-" + (seed % 9);
        const action = seed >>> 29;
        if (action < 2) {
          expected.delete(key);
          store.testCases.delete(key);
        } else if (action === 2) {
          store.closePersistence?.();
          // A prior release writes pretty-printed JSON with the same v1 fields.
          writeFileSync(file, JSON.stringify(JSON.parse(readFileSync(file, "utf8")), null, 2));
          store = createFileBackedAppStore(file);
        } else {
          const value = "Проверка " + n + ' "\\ \n ◀';
          expected.set(key, value);
          store.testCases.set(key, newTestCaseRecord("shop", key, { name: value }));
        }
        store.flushPersistence?.();
        const saved = readFileSync(file, "utf8");
        const snapshot = JSON.parse(saved);
        expect(snapshot.version).toBe(1);
        expect(
          snapshot.maps.testCases.entries.map(([id, item]: [string, { name: string }]) => [
            id,
            item.name
          ])
        ).toEqual([...expected]);
        store.flushPersistence?.();
        expect(readFileSync(file, "utf8")).toEqual(saved);
      }
    } finally {
      store.closePersistence?.();
    }
  });

  it("reports failed autosaves, recovers on retry and releases timers and listeners on a failed close", async () => {
    const file = createTemporaryStorePath();
    const events = ["beforeExit", "SIGINT", "SIGTERM"] as const;
    const listeners = () => events.map((event) => process.listenerCount(event));
    const before = listeners();
    vi.useFakeTimers();
    const warning = vi.spyOn(console, "error").mockImplementation(() => {});
    const store = createFileBackedAppStore(file, { autosaveMs: 1000 });
    const payload = readFileSync(file, "utf8");
    const size = vi.spyOn(Buffer, "byteLength");
    try {
      store.testCases.set("large", newTestCaseRecord("shop", "large", { name: "First" }));
      size.mockReturnValue(256 * 1024 * 1024 + 1);
      vi.advanceTimersByTime(2000);
      expect((await store.health()).writable).toBe(false);
      expect(warning).toHaveBeenCalledTimes(1);
      expect(readFileSync(file, "utf8")).toBe(payload);
      size.mockRestore();
      vi.advanceTimersByTime(1000);
      expect((await store.health()).writable).toBe(true);
      expect(readFileSync(file, "utf8")).toContain("First");
      store.testCases.delete("large");
      const failedSize = vi.spyOn(Buffer, "byteLength").mockReturnValue(256 * 1024 * 1024 + 1);
      try {
        expect(() => store.closePersistence?.()).toThrow("byte safety limit");
        expect(vi.getTimerCount()).toBe(0);
        expect(listeners()).toEqual(before);
        expect(readFileSync(file, "utf8")).toContain("First");
      } finally {
        failedSize.mockRestore();
      }
    } finally {
      size.mockRestore();
      warning.mockRestore();
      vi.useRealTimers();
      store.closePersistence?.();
    }
    expect(listeners()).toEqual(before);
  });
  it("keeps the previous snapshot when the new payload exceeds the restart limit", () => {
    const file = createTemporaryStorePath();
    const store = createFileBackedAppStore(file);
    const before = readFileSync(file, "utf8");
    store.testCases.set("large", newTestCaseRecord("p", "large", { name: "Big case" }));
    const size = vi.spyOn(Buffer, "byteLength").mockReturnValue(256 * 1024 * 1024 + 1);
    try {
      expect(() => store.flushPersistence?.()).toThrow("byte safety limit");
      expect(readFileSync(file, "utf8")).toEqual(before);
    } finally {
      size.mockRestore();
      store.closePersistence?.();
    }
  });
  it("replays only the last manual automation state per day after a restart", async () => {
    const file = createTemporaryStorePath();
    const first = createFileBackedAppStore(file);
    const projectId = "shop";
    const testCaseId = "login";
    const record = newTestCaseRecord(projectId, testCaseId, { name: "Login" });
    first.testCases.set(testCaseId, { ...record, manual: true });
    const common = { projectId, testCaseId, actorId: "qa", fields: ["automationId"] };
    await first.repositories.caseAuthoring.appendRevisions([
      {
        ...common,
        id: "initial",
        createdAt: "2026-10-01T10:00:00Z",
        action: "created",
        snapshot: { workflowStatus: "draft", automationId: "old-link" }
      },
      {
        ...common,
        id: "archive",
        createdAt: "2026-11-07T10:00:00Z",
        action: "archived",
        snapshot: { workflowStatus: "archived" }
      },
      {
        ...common,
        id: "restore",
        createdAt: "2026-11-07T12:00:00Z",
        action: "restored",
        snapshot: { workflowStatus: "active", automationIds: [] }
      }
    ]);
    first.closePersistence?.();

    const restored = createFileBackedAppStore(file);
    try {
      expect(
        await restored.repositories.caseAuthoring.listCoverageChanges(projectId, "2026-11-01")
      ).toEqual([
        { testCaseId, date: "2026-11-01", current: true, linked: true },
        { testCaseId, date: "2026-11-07", current: true, linked: false }
      ]);
    } finally {
      restored.closePersistence?.();
    }
  });

  it("creates a versioned snapshot without serializing executable store helpers", () => {
    const filePath = createTemporaryStorePath();

    const store = createFileBackedAppStore(filePath, { autosaveMs: 60_000 });
    const snapshot = JSON.parse(readFileSync(filePath, "utf8"));

    expect(snapshot.version).toBe(1);
    expect(snapshot.maps.users.__testhistoryMap).toBe(true);
    expect(snapshot.maps.repositories).toBeUndefined();
    expect(snapshot.arrays.securityAuditEvents).toEqual([]);
    expect(snapshot.arrays.defectMuteAuditEvents).toEqual([]);
    expect(snapshot.arrays.defectDispositionEvents).toEqual([]);
    if (process.platform !== "win32") {
      expect(statSync(filePath).mode & 0o777).toBe(0o600);
    }
    store.closePersistence?.();
  });

  it("survives restart with append-only defect quarantine audit events", async () => {
    const filePath = createTemporaryStorePath();
    const first = createFileBackedAppStore(filePath, { autosaveMs: 60_000 });
    await first.repositories.defectMuteAudit.append({
      id: "mute-event-1",
      type: "defect.muted",
      muteId: "mute-1",
      projectId: "00000000-0000-4000-8000-000000000001",
      occurredAt: "2026-08-09T10:00:00.000Z",
      origin: { type: "actor", actorId: "qa-owner" },
      scope: { testCaseIds: ["case-1"] },
      reason: "Known issue",
      affectedSignatureHashes: ["signature-1"],
      affectedTestIds: ["case-1"],
      rawFailureHistory: [],
      createdAt: "2026-08-09T10:00:00.000Z",
      updatedAt: "2026-08-09T10:00:00.000Z",
      version: 1
    });
    first.closePersistence?.();

    const second = createFileBackedAppStore(filePath, { autosaveMs: 60_000 });
    await expect(
      second.repositories.defectMuteAudit.listByProject("00000000-0000-4000-8000-000000000001")
    ).resolves.toEqual({
      items: [expect.objectContaining({ id: "mute-event-1", muteId: "mute-1" })]
    });
    second.closePersistence?.();
  });

  it("survives restart with append-only defect disposition events", async () => {
    const filePath = createTemporaryStorePath();
    const first = createFileBackedAppStore(filePath, { autosaveMs: 60_000 });
    await first.repositories.defectDispositions.append({
      id: "disposition-event-1",
      projectId: "00000000-0000-4000-8000-000000000001",
      defectId: "defect:signature-1",
      action: "result_unlinked",
      occurrences: [{ launchId: "launch-1", resultUuid: "result-1" }],
      actorId: "qa-owner",
      reason: "Incorrect grouping",
      occurredAt: "2026-08-09T11:00:00.000Z",
      createdAt: "2026-08-09T11:00:00.000Z",
      updatedAt: "2026-08-09T11:00:00.000Z",
      version: 1
    });
    first.closePersistence?.();

    const second = createFileBackedAppStore(filePath, { autosaveMs: 60_000 });
    await expect(
      second.repositories.defectDispositions.listByProject("00000000-0000-4000-8000-000000000001")
    ).resolves.toEqual({
      items: [
        expect.objectContaining({ id: "disposition-event-1", defectId: "defect:signature-1" })
      ]
    });
    second.closePersistence?.();
  });

  it("survives restart with append-only security audit events", async () => {
    const filePath = createTemporaryStorePath();
    const first = createFileBackedAppStore(filePath, { autosaveMs: 60_000 });
    await first.repositories.securityAudit.append({
      schemaVersion: 1,
      id: "security-audit-1",
      fingerprint: "fingerprint-1",
      projectId: "00000000-0000-4000-8000-000000000001",
      type: "defect.deleted",
      outcome: "allowed",
      severity: "info",
      occurredAt: "2026-08-09T12:00:00.000Z",
      actor: { type: "actor", actorId: "qa-owner" },
      createdAt: "2026-08-09T12:00:00.000Z",
      updatedAt: "2026-08-09T12:00:00.000Z",
      version: 1
    });
    first.closePersistence?.();

    const second = createFileBackedAppStore(filePath, { autosaveMs: 60_000 });
    await expect(
      second.repositories.securityAudit.listByProject("00000000-0000-4000-8000-000000000001")
    ).resolves.toEqual({ items: [expect.objectContaining({ id: "security-audit-1" })] });
    second.closePersistence?.();
  });

  it("keeps a graded run and its milestone after a local store restart", async () => {
    const filePath = createTemporaryStorePath();
    const projectId = "00000000-0000-4000-8000-000000000001";
    const createdAt = "2026-12-16T00:00:00.000Z";
    const milestone = { id: "m", projectId, name: "Release", status: "open" as const, createdAt };
    const run = {
      id: "r",
      projectId,
      milestoneId: milestone.id,
      name: "Smoke",
      status: "closed" as const,
      createdAt,
      cases: [{ id: "c", name: "Login", result: "failed" as const, comment: "Retest" }]
    };
    const first = createFileBackedAppStore(filePath);
    try {
      await first.repositories.milestones.save(milestone);
      await first.repositories.testRuns.create(run);
      const repo = first.repositories.testInventory;
      await repo.addSuite({ id: "suite", projectId, name: "App", caseIds: ["c"], createdAt });
      await repo.addBaseline({
        id: "base",
        suiteId: "suite",
        projectId,
        name: "Release",
        createdAt,
        cases: [{ id: "c", name: "Login", precondition: "Ready" }]
      });
      await repo.addGroup({
        id: "os",
        projectId,
        name: "OS",
        createdAt,
        values: [{ id: "ios", name: "iOS" }]
      });
      await repo.appendResults(
        projectId,
        run.id,
        [
          {
            id: "grade",
            kind: "result",
            caseId: "c",
            result: "failed",
            files: [{ id: "a", name: "a", size: 1 }]
          }
        ],
        new Map([["a", "AQ=="]])
      );
    } finally {
      first.closePersistence?.();
    }

    const second = createFileBackedAppStore(filePath);
    try {
      expect(await second.repositories.milestones.listByProject(projectId)).toEqual([milestone]);
      expect(await second.repositories.testRuns.listByProject(projectId, milestone.id)).toEqual([
        run
      ]);
      const repo = second.repositories.testInventory;
      expect(readFileSync(filePath, "utf8")).not.toContain("AQ==");
      expect((await repo.findBaseline(projectId, "base"))?.cases[0]?.precondition).toBe("Ready");
      expect((await repo.listGroups(projectId))[0]?.values[0]?.id).toBe("ios");
      expect((await repo.listResults(projectId, run.id, "c", 1, 0))[0]?.files?.[0]?.id).toBe("a");
      expect(await repo.readFile(projectId, run.id, "a")).toBe("AQ==");
    } finally {
      second.closePersistence?.();
    }
  });

  it("rejects unsupported or corrupt snapshots with a path-only diagnostic", () => {
    const versionedPath = createTemporaryStorePath();
    writeFileSync(
      versionedPath,
      JSON.stringify({ arrays: {}, maps: {}, savedAt: new Date().toISOString(), version: 99 })
    );
    expect(() => createFileBackedAppStore(versionedPath)).toThrow(
      `Unsupported TestHistory store snapshot version 99: ${versionedPath}`
    );

    const corruptPath = path.join(path.dirname(versionedPath), "corrupt.json");
    writeFileSync(corruptPath, '{"secret":"must-not-appear"');
    expect(() => createFileBackedAppStore(corruptPath)).toThrow(
      `TestHistory store snapshot is not valid JSON: ${corruptPath}`
    );
  });
});

function createTemporaryStorePath() {
  const directory = mkdtempSync(path.join(tmpdir(), "testhistory-store-"));
  temporaryDirectories.push(directory);
  const nestedDirectory = path.join(directory, "state");
  mkdirSync(nestedDirectory);
  return path.join(nestedDirectory, "store.json");
}
