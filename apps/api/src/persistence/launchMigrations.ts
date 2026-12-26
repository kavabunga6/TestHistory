export const uploadResultReferencesMigration = {
  id: "202609230001_upload_result_references",
  phase: "schema",
  description: "Persist result IDs and links returned by each upload job.",
  sql: `
ALTER TABLE upload_jobs
  ADD COLUMN IF NOT EXISTS results jsonb NOT NULL DEFAULT '[]'::jsonb;
`
} as const;

export const launchArtifactCleanupMigration = {
  id: "202612260001_launch_artifact_cleanup",
  phase: "schema",
  description: "Retain artifact storage keys until launch deletion cleanup is confirmed.",
  sql: `
CREATE TABLE IF NOT EXISTS launch_artifact_cleanup (
  launch_id uuid PRIMARY KEY,
  storage_keys text[] NOT NULL
);
`
} as const;
