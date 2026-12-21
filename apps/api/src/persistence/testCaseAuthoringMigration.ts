import { caseWorkspaceMigration } from "./postgresCaseAuthoring.js";
import { railJobsMigration } from "./postgresRailMigration.js";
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

export const railImportMigration = {
  id: "202612200002_testrail_cases",
  phase: "schema",
  description: "Track imported case versions and preserve empty case folders.",
  sql: `
ALTER TABLE test_cases
  ADD COLUMN IF NOT EXISTS testrail_import jsonb CHECK (jsonb_typeof(testrail_import) = 'object');
CREATE TABLE IF NOT EXISTS case_folder_sets (
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  source_id text NOT NULL,
  paths text[] NOT NULL,
  PRIMARY KEY (project_id, source_id)
);
`
} as const;

const railPlansMigration = {
  id: "202612200003_testrail_plans",
  phase: "schema",
  description: "Track imported TestRail plans and prevent replaying a result twice in a run.",
  sql: `
ALTER TABLE test_plans
  ADD COLUMN IF NOT EXISTS testrail_import jsonb CHECK (jsonb_typeof(testrail_import) = 'object');
CREATE UNIQUE INDEX IF NOT EXISTS test_run_results_testrail_id
  ON test_run_results (run_id, (item #>> '{testRail,resultId}'))
  WHERE item ? 'testRail';
`
} as const;

const railDetailsMigration = {
  id: "202612200004_testrail_details",
  phase: "schema",
  description:
    "Preserve TestRail milestone hierarchies, project identities and result attachments.",
  sql: `
ALTER TABLE milestones
  ADD COLUMN parent_id text CHECK (parent_id <> id),
  ADD COLUMN testrail_import jsonb CHECK (jsonb_typeof(testrail_import) = 'object'),
  ADD FOREIGN KEY (project_id, parent_id) REFERENCES milestones(project_id, id)
    DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX milestones_parent ON milestones(project_id, parent_id) WHERE parent_id IS NOT NULL;
CREATE TABLE testrail_users (
  id text PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  item jsonb NOT NULL
);
CREATE INDEX testrail_users_project ON testrail_users(project_id, id);
-- Rebuilding an imported run can change the internal sequence of all its results.
-- Keep files on the run, addressed by the immutable TestRail result and attachment IDs.
CREATE TABLE testrail_result_files (
  id text PRIMARY KEY,
  run_id text NOT NULL REFERENCES test_runs(id) ON DELETE CASCADE,
  item jsonb NOT NULL,
  content bytea NOT NULL
);
CREATE UNIQUE INDEX testrail_result_files_identity
  ON testrail_result_files(run_id, (item->>'attachmentId'));
CREATE INDEX testrail_result_files_result
  ON testrail_result_files(run_id, (item->>'resultId'));
`
} as const;

export const railFieldsMigration = {
  id: "202612200005_testrail_fields",
  phase: "schema",
  description: "Preserve project-specific TestRail case field definitions and options.",
  sql: `
CREATE TABLE testrail_fields (
  id text PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  source_project_id bigint NOT NULL,
  field_id bigint NOT NULL,
  item jsonb NOT NULL,
  -- Upserts replace the definition only. A scope mismatch must roll back
  -- the whole statement even outside a surrounding import transaction.
  CHECK (item @> jsonb_build_object(
    'id', id, 'projectId', project_id, 'sourceProjectId', source_project_id, 'fieldId', field_id
  ))
);
CREATE INDEX testrail_fields_project ON testrail_fields(project_id, id);
`
} as const;

export const railImportMigrations = [
  railImportMigration,
  railPlansMigration,
  railDetailsMigration,
  railFieldsMigration,
  railJobsMigration
];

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
