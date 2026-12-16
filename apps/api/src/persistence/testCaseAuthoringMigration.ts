import { caseWorkspaceMigration } from "./postgresCaseAuthoring.js";
import { testRunMigration, runAutomationLinksMigration } from "./testRunMigration.js";

export const caseAuthoringMigration = {
  id: "202612160001_test_case_authoring",
  phase: "schema",
  description: "Persist manual cases, links to automation and explicit field overrides.",
  sql: `
ALTER TABLE test_cases
  ADD COLUMN IF NOT EXISTS manual boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS automation_id text,
  ADD COLUMN IF NOT EXISTS edited_fields text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS previous_workflow_status text CHECK (previous_workflow_status IN ('draft', 'active')),
  ADD COLUMN IF NOT EXISTS precondition text,
  ADD COLUMN IF NOT EXISTS manual_steps jsonb;
`
} as const;

export const caseFilesMigration = {
  id: "202612160002_test_case_files",
  phase: "schema",
  description: "Keep authored files independent of launch retention.",
  sql: `
CREATE TABLE IF NOT EXISTS test_case_files (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  test_case_id text NOT NULL REFERENCES test_cases(id) ON DELETE CASCADE,
  position integer NOT NULL CHECK (position BETWEEN 0 AND 9),
  name text NOT NULL,
  media_type text NOT NULL,
  content bytea NOT NULL CHECK (octet_length(content) BETWEEN 1 AND 5242880)
);
CREATE INDEX IF NOT EXISTS test_case_files_case_idx
  ON test_case_files(project_id, test_case_id, position);
`
} as const;

export const casePropertiesMigration = {
  id: "202612160003_test_case_properties",
  phase: "schema",
  description: "Store optional case properties independently of automation results.",
  sql: `
ALTER TABLE test_cases
  ADD COLUMN IF NOT EXISTS case_properties jsonb CHECK (jsonb_typeof(case_properties) = 'object');
`
} as const;

export const linksMigration = {
  id: "202612160005_test_case_automation_links",
  phase: "schema",
  description: "Preserve ordered automation links and the primary link of existing manual cases.",
  sql: `
ALTER TABLE test_cases
  ADD COLUMN IF NOT EXISTS automation_ids text[] NOT NULL DEFAULT '{}';
UPDATE test_cases SET automation_ids = ARRAY[automation_id]
  WHERE manual AND automation_id IS NOT NULL AND cardinality(automation_ids) = 0;
`
} as const;

export const caseStepFilesMigration = {
  id: "202612160006_test_case_step_files",
  phase: "schema",
  description: "Associate authored files with an optional zero-based manual step.",
  sql: `
ALTER TABLE test_case_files
  ADD COLUMN IF NOT EXISTS step_index integer CHECK (step_index BETWEEN 0 AND 499);
`
} as const;

export const caseMigrations = [
  caseAuthoringMigration,
  caseFilesMigration,
  casePropertiesMigration,
  testRunMigration,
  linksMigration,
  caseStepFilesMigration,
  caseWorkspaceMigration,
  runAutomationLinksMigration
];
