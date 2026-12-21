# Product Architecture

This document describes the runtime architecture of TestHistory itself. It is
not a project-management plan and not a public API contract. Runtime topology is
implemented through infrastructure manifests, service configuration, worker
queues, storage boundaries, and internal modules.

## Runtime Shape

TestHistory starts as a modular monolith with separate processes:

- `testhistory-api`: REST API, Swagger, lifecycle commands, ingestion
  coordination.
- `testhistory-worker`: asynchronous ingestion, launch closing, analytics,
  test-case synchronization, artifact cleanup.
- `testhistory-web`: operational UI.
- `testhistory-mcp`: AI-agent facade over safe discovery and API-backed tools.

Stateful dependencies are not part of the public application surface:

- PostgreSQL: primary transactional store.
- RabbitMQ: durable job queue.
- S3-compatible object storage: raw Allure files, attachments, previews,
  archived uploads.
- Redis: sessions, locks, short-lived coordination state.
- ClickHouse: analytics path, optional for early MVP.
- OpenSearch: search path, optional for early MVP.

## Network Boundaries

Only the web/API/MCP surfaces are user or agent visible. PostgreSQL, RabbitMQ,
S3, Redis, ClickHouse, and OpenSearch must be reachable by application
processes, but not directly by end users.

## Processing Model

Uploads happen while a launch is open. The close-launch command is the product
boundary where TestHistory finalizes the run:

1. reconcile pending uploads;
2. normalize results, fixtures, steps, labels, links, parameters, and
   attachments;
3. create or update automated test cases;
4. materialize analytics facts;
5. index searchable documents;
6. schedule artifact retention and cleanup candidates.

Worker queues:

- `ingestion.parse`
- `launch.close`
- `testcase.sync`
- `analytics.materialize`
- `artifact.cleanup`

## Case authoring and manual execution

The [test management workspace](test-management.md) uses the same project and case identities
as launch processing. A manual case keeps its own metadata and references ordered automation IDs.
Case search and plan resolution share the project catalog and THQL evaluator. Starting a manual
run snapshots the selected IDs, titles and automation links. Its verdicts are independent of
CI results. The case page still opens the current scenario. Runs created from a suite baseline
also expose the frozen scenario inside the run. Configuration selections are stored with the run.
The [manual results API](testrail.md) reads individual verdicts and comment events on demand.
The TestRail analyzer reads external metadata without persisting credentials or creating runs.
The [project import](testrail.md#переезд-проекта) runs inside the API after the request returns.
The worker commits a versioned checkpoint and issue log after each batch. A lease protects the active
job across PostgreSQL replicas. Durable jobs store a source fingerprint and an encrypted TestRail
connection for automatic recovery. The integration master key is held separately from the job data.
The server archive preserves source metadata and change records alongside links to local objects.
See [recovery after interruption](operations.md#testrail-background-imports-and-recovery).
The [case importer](testrail.md) compares source content and file digests, preserves empty folders
and writes each case with its attachments and revision. Local edits block replacement.
The [execution importer](testrail.md#импорт-планов-прогонов-и-истории) resolves source test IDs against imported cases and saves each plan with its runs in one transaction. Standalone runs are independent. Imported history is stored in the manual results repository, separate from automation attempts and case revisions.

The browser stores unfinished drafts locally. The API persists saved steps, file content,
library entries, revision snapshots and manual runs. In PostgreSQL, authored files use
`test_case_files` and participate in the case transaction. Revision snapshots keep file metadata.
Include authored files and manual result files in database backups. File deployments keep both
sets of bytes in the accompanying object store. Launch retention applies to imported artifacts only.

## Artifact Plane

Imported launch artifacts must live on a separate disk from the primary database. Production
deployments should use S3-compatible storage with SSD or frequent-access storage
class. Kubernetes deployments should connect self-hosted artifact storage
through CSI-backed volumes or use a managed S3-compatible service.

Cleanup only targets closed launches. It is staged: first collect eligible
records, then delete in slow batches so storage deletion does not compete with
active ingestion.
