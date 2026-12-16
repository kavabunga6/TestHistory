import type { DashboardPreferences } from "@testhistory/contracts";
import type { DashboardPreferencesRepository } from "@testhistory/domain";
import type { PostgresPersistenceConfig, PostgresQueryable } from "./postgres.js";
import { table } from "./postgresRepositoryHelpers.js";

export const dashboardPreferencesMigration = {
  id: "202612160009_dashboard_preferences",
  phase: "schema",
  description: "Store personal dashboard settings and ordered widgets per project and user.",
  sql: `
CREATE TABLE IF NOT EXISTS dashboard_preferences (
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  user_id text NOT NULL,
  revision integer NOT NULL CHECK (revision > 0),
  settings jsonb NOT NULL CHECK (jsonb_typeof(settings) = 'object'),
  widgets jsonb NOT NULL CHECK (jsonb_typeof(widgets) IN ('array', 'null')),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, user_id)
);
`
} as const;

export function createPostgresDashboardPreferences(
  db: PostgresQueryable,
  config: PostgresPersistenceConfig
): DashboardPreferencesRepository {
  const preferences = table(config, "dashboard_preferences");
  const columns = 'project_id AS "projectId", user_id AS "userId", revision, settings, widgets';
  return {
    async find(projectId, userId) {
      const { rows } = await db.query<DashboardPreferences>(
        `SELECT ${columns} FROM ${preferences} WHERE project_id = $1 AND user_id = $2`,
        [projectId, userId]
      );
      return rows[0];
    },
    async compareAndSet(projectId, userId, { revision, settings, widgets }) {
      // Creation and replacement both use a single atomic statement. Stale
      // positive revisions must never create a row for a different account.
      const values = [projectId, userId, JSON.stringify(settings), JSON.stringify(widgets)];
      const { rows } =
        revision === 0
          ? await db.query<DashboardPreferences>(
              `INSERT INTO ${preferences} (project_id, user_id, revision, settings, widgets)
             VALUES ($1, $2, 1, $3::jsonb, $4::jsonb)
             ON CONFLICT (project_id, user_id) DO NOTHING RETURNING ${columns}`,
              values
            )
          : await db.query<DashboardPreferences>(
              `UPDATE ${preferences}
             SET settings = $3::jsonb, widgets = $4::jsonb, revision = revision + 1, updated_at = now()
             WHERE project_id = $1 AND user_id = $2 AND revision = $5 RETURNING ${columns}`,
              [...values, revision]
            );
      return rows[0];
    }
  };
}
