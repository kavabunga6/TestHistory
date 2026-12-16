import { assert, expect, it, vi } from "vitest";
import { createPostgresRepositories, schemaMigrations } from "./index.js";
import { createRecordingClient, normalizeSql, testConfig } from "./postgresTestUtils.js";

it("keys the dashboard migration by project and user, preserving default and empty widgets", () => {
  const migration = schemaMigrations.find(
    (entry) => entry.id === "202612160009_dashboard_preferences"
  );
  const sql = normalizeSql(migration?.sql ?? "");
  expect(migration?.checksum).toMatch(/^[a-f0-9]{64}$/);
  expect(sql).toContain("REFERENCES projects(id) ON DELETE CASCADE");
  expect(sql).toContain("PRIMARY KEY (project_id, user_id)");
  expect(sql).toContain("CHECK (jsonb_typeof(widgets) IN ('array', 'null'))");
});

it("uses one PostgreSQL statement per revision and never inserts stale preferences", async () => {
  const db = createRecordingClient();
  const preferences = createPostgresRepositories(db, testConfig()).dashboardPreferences;
  const projectId = "10000000-0000-4000-8000-000000000001";
  const userId = "viewer";
  const scope = [projectId, userId] as const;
  const initial = { revision: 0, settings: {}, widgets: null };
  const next = { revision: 3, settings: {}, widgets: [] };
  await expect(preferences.find(...scope)).resolves.toBeUndefined();
  await expect(preferences.compareAndSet(...scope, initial)).resolves.toBeUndefined();
  await expect(preferences.compareAndSet(...scope, next)).resolves.toBeUndefined();
  expect(db.queries).toHaveLength(3);
  const [lookup, insert, replace] = db.queries;
  assert(lookup && insert && replace);
  expect(lookup.sql).toContain(
    'FROM "testhistory"."dashboard_preferences" WHERE project_id = $1 AND user_id = $2'
  );
  expect(lookup.params).toEqual(scope);
  expect(insert.sql).toContain(
    "VALUES ($1, $2, 1, $3::jsonb, $4::jsonb) ON CONFLICT (project_id, user_id) DO NOTHING RETURNING"
  );
  expect(insert.params).toEqual([...scope, "{}", "null"]);
  expect(replace.sql).toContain("revision = revision + 1");
  expect(replace.sql).toContain(
    "WHERE project_id = $1 AND user_id = $2 AND revision = $5 RETURNING"
  );
  expect(replace.params).toEqual([...scope, "{}", "[]", 3]);

  const saved = { projectId, userId, ...next, revision: 4 };
  const query = vi.fn().mockResolvedValue({ rows: [saved] });
  const success = createPostgresRepositories({ query }, testConfig()).dashboardPreferences;
  await expect(success.compareAndSet(...scope, next)).resolves.toEqual(saved);
  await expect(success.find(...scope)).resolves.toEqual(saved);
});
