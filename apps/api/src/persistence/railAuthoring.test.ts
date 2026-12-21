import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import type { CaseLibraryItem, TestRailField } from "@testhistory/contracts";
import { hydratePostgresAppStore } from "../postgresAppStore.js";
import { createAppStore } from "../store.js";
import { createFileBackedAppStore } from "../storeFilePersistence.js";
import { railSourceId } from "../testrail/client.js";
import { createPostgresRepositories, schemaMigrations, type PostgresQueryable } from "./index.js";
import { normalizeSql, testCaseFixture, testConfig } from "./postgresTestUtils.js";

const { projectId, updatedAt } = testCaseFixture();
const source = railSourceId(projectId, "https://team.testrail.io/", 3);
const otherSource = railSourceId(projectId, "https://rail.example.test/", 3);
function field(fieldId: number, prefix = source): TestRailField {
  return {
    id: prefix + "-F" + fieldId,
    projectId,
    sourceProjectId: 3,
    fieldId,
    typeId: 6,
    required: true,
    label: "Team's platform",
    systemName: "custom_case_platform_" + fieldId,
    templateIds: [1, 3],
    options: [
      { id: 2, label: "iOS" },
      { id: 5, label: "Android" }
    ],
    defaultValue: "Android"
  };
}
const template: CaseLibraryItem = {
  id: source + "-T3",
  projectId,
  actorId: "qa",
  name: "Platform",
  kind: "template",
  updatedAt,
  archived: false,
  content: { manualSteps: [], customFields: { "Team's platform": "Android" } },
  testRail: { sourceProjectId: 3, sourceId: 3, digest: "source", fieldIds: [1], isDefault: true }
};
const step: CaseLibraryItem = {
  ...template,
  id: source + "-S6",
  kind: "step",
  name: "Sign in",
  content: {
    manualSteps: [
      { action: "Sign in", expected: "Dashboard" },
      { action: "Sign out", expected: "Login" }
    ]
  },
  testRail: { sourceProjectId: 3, sourceId: 6, digest: "steps" }
};
const record = {
  ...testCaseFixture(),
  id: source + "-C7",
  manual: true,
  manualSteps: step.content.manualSteps,
  customFields: { "Team's platform": "iOS", "TestRail ID": "C7" },
  testRailImport: {
    sourceProjectId: 3,
    caseId: 7,
    sectionId: 1,
    updatedAt,
    digest: "case",
    fileDigests: ["file"],
    authoring: {
      template: { id: template.id, templateId: 3, name: template.name },
      sharedSteps: [{ id: step.id, sharedStepId: 6, name: step.name, stepIndex: 0, count: 2 }],
      fields: [{ id: field(1).id, fieldId: 1, key: field(1).label }]
    }
  }
};

it("checks batch identity and scope before modifying a single field", async () => {
  const { caseAuthoring: repo } = createAppStore().repositories;
  const values = [field(1), field(Number.MAX_SAFE_INTEGER)];
  await repo.saveRailFields([]);
  await repo.saveRailFields(values);
  const external = field(1, otherSource);
  await repo.saveRailFields([external]);
  const expected = await repo.listRailFields(projectId);
  expect(expected).toHaveLength(3);
  for (const item of [...values, external]) expect(expected).toContainEqual(item);
  const changed = { ...field(1), label: "new" };
  for (const invalid of [
    field(0),
    field(-1),
    field(3.1),
    field(Number.MAX_SAFE_INTEGER + 1),
    field(1),
    external,
    { ...field(2), fieldId: 9 },
    { ...field(2), sourceProjectId: 4 },
    { ...field(3), projectId: "unrelated" }
  ]) {
    await expect(repo.saveRailFields([changed, invalid])).rejects.toThrow("batch");
    expect(await repo.listRailFields(projectId)).toEqual(expected);
  }
  for (const scope of [{ projectId: "other" }, { sourceProjectId: 5 }]) {
    await expect(
      repo.saveRailFields([
        { ...field(10), ...scope },
        { ...field(1), ...scope }
      ])
    ).rejects.toThrow("identity");
    expect(await repo.listRailFields(projectId)).toEqual(expected);
    expect(await repo.listRailFields("other")).toEqual([]);
  }
});

it("retains one definition for every external ID through generated replays and reorders", async () => {
  const { caseAuthoring: repo } = createAppStore().repositories;
  const model = new Map<string, TestRailField>();
  let seed = 21783;
  for (let i = 0; i < 60; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const prefix = seed % 2 === 0 ? source : otherSource;
    const batch = Array.from({ length: 1 + (seed % 5) }, (_, k) => {
      const next = field(1 + (((seed >>> 8) + k) % 7), prefix);
      next.label = i % 3 ? "Same label" : "Changed " + i;
      next.required = Boolean(seed & 16);
      if (i % 5 === 0) delete next.options;
      model.set(next.id, structuredClone(next));
      return next;
    });
    await repo.saveRailFields(batch);
    await repo.saveRailFields(batch.reverse());
    batch[0]!.templateIds!.push(11);
    const result = await repo.listRailFields(projectId);
    expect(result).toHaveLength(model.size);
    for (const entry of result) expect(entry).toEqual(model.get(entry.id));
    result[0]!.templateIds!.push(15);
  }
});

it.each([step, template])(
  "guards $kind inserts and updates against concurrent edits",
  async (item) => {
    const { caseAuthoring: repo } = createAppStore().repositories;
    await expect(repo.saveLibrary(item, item.updatedAt)).rejects.toThrow("version");
    await repo.saveLibrary(item, null);
    await expect(repo.saveLibrary(item, null)).rejects.toThrow("version");
    let current = item;
    for (let i = 1; i <= 16; i++) {
      const next = {
        ...current,
        name: "revision " + i,
        updatedAt: new Date(Date.parse(updatedAt) + i).toISOString()
      };
      const stale = { ...current, archived: true };
      const results = await Promise.allSettled([
        repo.saveLibrary(next, current.updatedAt),
        repo.saveLibrary(stale, current.updatedAt)
      ]);
      expect(results.map((r) => r.status)).toEqual(["fulfilled", "rejected"]);
      expect(await repo.listLibrary(projectId)).toEqual([next]);
      expect(await repo.listLibrary("other")).toEqual([]);
      current = next;
    }
    await repo.saveLibrary(item);
    expect(await repo.listLibrary(projectId)).toEqual([item]);
  }
);

it("restores field options, library provenance and case links from a file and the PostgreSQL runtime projection", async () => {
  const temp = mkdtempSync(join(tmpdir(), "rail-authoring-"));
  const path = join(temp, "catalog.json");
  try {
    const first = createFileBackedAppStore(path);
    try {
      const { projects, caseAuthoring, testCases } = first.repositories;
      await projects.save({
        id: projectId,
        key: "QA",
        name: "QA",
        version: 1,
        createdAt: updatedAt,
        updatedAt
      });
      await caseAuthoring.saveRailFields([field(1)]);
      await caseAuthoring.saveLibrary(step, null);
      await caseAuthoring.saveLibrary(template, null);
      await testCases.save(record);
    } finally {
      first.closePersistence?.();
    }
    const second = createFileBackedAppStore(path);
    try {
      const hydrated = await hydratePostgresAppStore(second);
      for (const store of [second, hydrated]) {
        const { caseAuthoring, testCases } = store.repositories;
        expect(await caseAuthoring.listRailFields(projectId)).toEqual([field(1)]);
        expect(await caseAuthoring.listLibrary(projectId)).toEqual(
          expect.arrayContaining([step, template])
        );
        expect(store.testCases.get(record.id)?.testRailImport).toEqual(record.testRailImport);
        expect((await testCases.findById(projectId, record.id))?.testRailImport).toEqual(
          record.testRailImport
        );
      }
    } finally {
      second.closePersistence?.();
    }
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

function postgres(rowCount = 1, rows: object[] = []) {
  const query = vi.fn(async (_sql: string, _params: unknown[] = []) => ({ rows, rowCount }));
  return {
    ...createPostgresRepositories({ query } as unknown as PostgresQueryable, testConfig()),
    log: () => query.mock.calls.map(([sql, params = []]) => ({ sql: normalizeSql(sql), params }))
  };
}

it("adds the field table without altering existing cases or library rows", () => {
  const migration = schemaMigrations.find((m) => m.id === "202612200005_testrail_fields");
  const sql = normalizeSql(migration?.sql ?? "");
  expect(sql).toContain("CREATE TABLE testrail_fields");
  expect(sql).toContain("REFERENCES projects(id) ON DELETE CASCADE");
  expect(sql).toContain("item @> jsonb_build_object(");
  expect(sql).toContain("'sourceProjectId', source_project_id");
  expect(sql).toContain("ON testrail_fields(project_id, id)");
  expect(sql).not.toContain("ALTER TABLE");
});

it("uses one parameterized upsert per non-empty batch and checks library versions in PostgreSQL", async () => {
  const values = [field(7), field(10)];
  const { caseAuthoring: repo, log } = postgres(
    2,
    values.map((item) => ({ item }))
  );
  await repo.saveRailFields([]);
  expect(log()).toHaveLength(0);
  await repo.saveRailFields(values);
  expect(await repo.listRailFields(projectId)).toEqual(values);
  expect(log()).toHaveLength(2);
  expect(log()[0]!.sql).toContain("ON CONFLICT (id) DO UPDATE SET item=EXCLUDED.item");
  expect(log()[0]!.sql).not.toContain(values[0]!.label);
  expect(log()[0]!.params).toEqual([projectId, 3, JSON.stringify(values)]);
  expect(log()[1]!.params).toEqual([projectId]);
  await expect(postgres(1).caseAuthoring.saveRailFields(values)).rejects.toThrow("identity");
  const db = postgres(1, [{ item: step }]);
  await db.caseAuthoring.saveLibrary(step, null);
  await db.caseAuthoring.saveLibrary(step, updatedAt);
  await db.caseAuthoring.saveLibrary(step);
  expect(await db.caseAuthoring.listLibrary(projectId)).toEqual([step]);
  expect(db.log()[0]!.sql).toContain("ON CONFLICT (project_id,id) DO NOTHING");
  expect(db.log()[1]!.sql).toContain("WHERE project_id=$1 AND id=$2 AND item->>'updatedAt'=$4");
  expect(db.log()[1]!.params).toEqual([projectId, step.id, JSON.stringify(step), updatedAt]);
  expect(db.log()[2]!.sql).toContain(
    "ON CONFLICT (project_id,id) DO UPDATE SET item=EXCLUDED.item"
  );
  for (const stamp of [null, updatedAt])
    await expect(postgres(0).caseAuthoring.saveLibrary(step, stamp)).rejects.toThrow("version");
  await db.testCases.save(record);
  expect(db.log().at(-1)?.params).toContain(JSON.stringify(record.testRailImport));
});
