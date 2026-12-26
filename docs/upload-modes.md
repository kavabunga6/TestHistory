# Upload Modes

Use JSON batches for small Allure result sets and chunked sessions for resumable transfers.
Both native endpoints require an open launch. See [upload permissions](auth-access.md#upload-permissions)
for the project and worker credentials.

## Allurectl Compatibility

TestHistory exposes a compatibility adapter for `allurectl`-style CI producers. The adapter accepts
the usual Allure TestOps launch/session concepts while reusing the normal TestHistory ingestion
pipeline underneath.

For an authenticated producer, use an existing project and supply its API token through the
CI secret store.

```bash
export ALLURE_ENDPOINT=http://127.0.0.1:18080
export ALLURE_TOKEN="$TESTHISTORY_TOKEN"
export ALLURE_PROJECT_ID="$TESTHISTORY_PROJECT_ID"
export ALLURE_LAUNCH_NAME="Nightly"
```

Compatibility endpoints:

```text
POST /api/rs/launch
POST /api/rs/launch/{launchId}/close
POST /api/rs/session
GET  /api/rs/session/{sessionId}
POST /api/rs/session/{sessionId}/file
POST /api/rs/session/{sessionId}/close
POST /api/rs/import/{projectId}
POST /api/allurectl/upload
```

The adapter accepts JSON batches with `path` and `content`, stores artifacts and deduplicates
result UUIDs per launch. Local development with optional authentication supports anonymous
requests and automatic compatibility project creation. With mandatory authentication,
an unknown project returns 404. Pass consistent identifiers in the route, query and body.
The API checks access to the actual launch project before reporting conflicting IDs as 400.

The adapter imports each file batch synchronously. Closing a session also attempts to close
its launch. HTTP 409 can mean that the session closed but another upload still blocks the launch.
Check the session and `closePipeline.pendingUploads` before retrying close. A one-shot batch
with `closeLaunch: true` can also have committed before a close conflict. Retry just the close.
The `/api/rs/session` routes return 404 for native chunked session IDs.

The public Qameta docs describe `allurectl` configuration and lifecycle, but the exact proprietary
wire endpoints can change. Keep this adapter covered by compatibility smoke tests whenever upgrading
the external `allurectl` binary.

## JSON Batch Upload

Use JSON batch upload for small `allure-results` sets or simple CI integration.

Endpoint:

```text
POST /api/v1/launches/{launchId}/results/json
```

Request shape:

```json
{
  "files": [
    {
      "path": "sample-result.json",
      "content": "{\"uuid\":\"sample\",\"name\":\"Sample\",\"status\":\"passed\"}"
    }
  ]
}
```

Use `contentEncoding: "base64"` for binary files. The API accepts up to 5,000 files and 25 MiB
of UTF-8 `content` strings per batch, including base64 expansion. The HTTP body limit applies
first (16 MiB by default, including JSON overhead). On HTTP 413, split the batch or use chunks.

- Stores accepted files as artifacts and skips duplicate result files.
- Imports `*-result.json` files into launch results.
- Returns `200` when the batch completes cleanly.
- Returns `207` when the batch completes with per-file errors.
- Returns `results[]` with `resultId` and `resultUrl` for each imported result or idempotent
  duplicate. `resultId` is the result UUID used by
  `GET /api/v1/launches/{launchId}/results/{resultId}`; it is distinct from `job.id`.

If the response is lost, check the launch before retrying. Repeated result UUIDs are deduplicated
within a launch. A repeated request can still create another upload job.

## Chunked Upload Flow

### Create a session

```text
POST /api/v1/launches/{launchId}/uploads/chunked
```

```json
{
  "path": "attachments/log.txt",
  "totalChunks": 2,
  "totalBytes": 6
}
```

Save the `id` and `expiresAt` from the HTTP 201 response. For multiple files send a nonempty
`files` array of the same objects. Each normalized relative path must be unique. `totalChunks`
is a positive integer per file. Optional `totalBytes` is the exact number of decoded bytes.

Read `GET /api/v1/artifacts/upload-policy` for the configured limits. Defaults are 8 MiB per
chunk, 512 MiB per file, 1 GiB and 10,000 chunks per session. The default lifetime is 60 minutes
from creation. Sending a chunk does not extend it.

### Upload and resume

```text
PUT /api/v1/uploads/{uploadId}/chunks/{index}
```

```json
{
  "path": "attachments/log.txt",
  "contentEncoding": "base64",
  "content": "YWJj",
  "sha256": "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
}
```

The example sends `abc` at index 0. Send `{"content":"def"}` at index 1 to finish the six-byte
file. Indexes start at 0 for each file and can arrive in any order. Include `path` for multi-file
sessions. The default encoding is `utf8`. The optional `sha256` is lowercase hex over the decoded
chunk. Invalid paths, indexes and checksum mismatches return 400. Exceeding the declared byte
count or the configured byte limits returns 413.

```text
GET /api/v1/uploads/{uploadId}/session
```

Track each acknowledged `(path, index)` locally. The session returns per-file counts and bytes,
which cannot identify gaps after parallel writes. After a timeout or 5xx, check that the session
is still `open` and resend uncertain chunks with the original bytes. An identical PUT returns 200
without incrementing counters again. Different bytes at an accepted index return 409. A retry
also returns 409 if the accepted chunk is missing or corrupt. Restore the original object or
abort and start a new session. A temporary storage check failure returns 503.

### Complete and verify

```text
POST /api/v1/uploads/{uploadId}/complete
```

Completion checks every index, byte totals and stored chunk metadata. Incomplete uploads
return 409 and can include `missing` with per-file counts. A failed storage check can return 503.
Neither queues a job. HTTP 202 records `session.completedJobId` and queues that job for parsing.
If the reply is lost, read the session. A second completion returns 409 with the existing session.
Use its `completedJobId` or retry completion if the session is still open.

```text
GET /api/v1/uploads/{jobId}/status
```

Poll `links.status` using the job ID. A `completed` session can still have a `queued` or
`processing` job. The worker verifies the actual length and SHA-256 of each chunk before
import. Once the job finishes, inspect `job.status`, `results[]` and `job.errors`.
For `completed_with_errors`, reconcile successful imports before submitting corrected files.
See [worker processing and launch close](api.md#worker-processing-and-launch-close).

### Abort and cleanup

```text
POST /api/v1/uploads/{uploadId}/abort
```

Abort returns 200 for an open or already aborted session. It cannot cancel a queued job.
Start a new session after an abort or expiry. Queued and processing jobs retain their inputs
until the job reaches a terminal state.

`cleanup.reason` without `cleanup.chunksClearedAt` means cleanup is pending. The API retries
on startup and every minute. Interrupted storage writes can require a final check 15 minutes
after the session closes. Pending cleanup can block launch deletion with 409. It does not undo
a successful import.

File and PostgreSQL deployments need both the saved session metadata and the corresponding
chunk storage to resume after a restart. See [runtime persistence](operations.md#runtime-persistence-safety).
In-memory sessions are lost on restart. Run [one API replica](release-readiness.md#multi-replica-postgresql-coherence).
PostgreSQL restores the launch and upload state at startup, but separate API processes can
serve different cached job statuses.

## Production Evidence

Use these commands as review evidence for upload and close behavior:

```bash
npm run smoke:upload-close-ui
npm run load:soak -- --results=10000 --uploaders=10 --batch-size=250
```

`smoke:upload-close-ui` proves the JSON upload, close, history, analytics, and quality-gate path.
`load:soak` proves the high-volume chunked path: session creation, chunk upload, queue claim,
worker processing, launch close, readiness snapshots, and drain metrics. The load/soak command
writes `.tmp/performance/load-soak-evidence.json` and does not persist raw result payloads in the
evidence file.
