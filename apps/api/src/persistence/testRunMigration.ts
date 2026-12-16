export const testRunMigration = {
  id: "202612160004_test_runs_milestones",
  phase: "schema",
  description: "Track milestones and ordered case snapshots with independent manual results.",
  sql: `
CREATE TABLE IF NOT EXISTS milestones (
  id text PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name text NOT NULL,
  description text,
  due_date date,
  status text NOT NULL CHECK (status IN ('open', 'closed')),
  created_at timestamptz NOT NULL,
  UNIQUE (project_id, id)
);
CREATE INDEX IF NOT EXISTS milestones_project_time_idx
  ON milestones(project_id, created_at DESC, id);

CREATE TABLE IF NOT EXISTS test_runs (
  id text PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name text NOT NULL,
  test_plan_id text REFERENCES test_plans(id) ON DELETE SET NULL,
  milestone_id text,
  status text NOT NULL CHECK (status IN ('open', 'closed')),
  created_at timestamptz NOT NULL,
  FOREIGN KEY (project_id, milestone_id) REFERENCES milestones(project_id, id)
);
CREATE INDEX IF NOT EXISTS test_runs_project_time_idx
  ON test_runs(project_id, created_at DESC, id);
CREATE INDEX IF NOT EXISTS test_runs_milestone_time_idx
  ON test_runs(project_id, milestone_id, created_at DESC, id) WHERE milestone_id IS NOT NULL;

-- Case snapshots must outlive changes to the source catalog and automation links.
CREATE TABLE IF NOT EXISTS test_run_cases (
  run_id text NOT NULL REFERENCES test_runs(id) ON DELETE CASCADE,
  position integer NOT NULL CHECK (position BETWEEN 1 AND 10000),
  case_id text NOT NULL,
  name text NOT NULL,
  automation_id text,
  result text NOT NULL CHECK (result IN ('untested', 'passed', 'failed', 'blocked', 'skipped')),
  comment text,
  PRIMARY KEY (run_id, position)
);
`
} as const;

export const runAutomationLinksMigration = {
  id: "202612160008_test_run_automation_ids",
  phase: "schema",
  description: "Preserve ordered automation links when snapshotting multi-link cases.",
  sql: `
ALTER TABLE test_run_cases
  ADD COLUMN IF NOT EXISTS automation_ids text[];
`
} as const;
