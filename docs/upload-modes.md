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

The web image streams requests to the API. Its Nginx request limit defaults to 16 MiB
(`TESTHISTORY_PROXY_BODY_LIMIT=16m`). When increasing `UPLOAD_CHUNK_BYTES`, allow twice
that many bytes at every proxy in the request path, including any custom Nginx template.
The limit applies to a single request. A larger file travels in multiple requests.
For a read-only web container, mount tmpfs at `/var/cache/nginx` and `/run`. To override
the default upstream or body limit at startup, also provide writable `/etc/nginx/conf.d`
for rendering the template. Otherwise the image uses its built-in default configuration.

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

### Check a resumable upload

The CLI requests `GET /api/v1/artifacts/upload-policy?resumableProjectId={projectId}`
before opening a launch. The project token needs `launches:read`, `launches:write`,
`uploads:read`, `uploads:write`, `results:read` and `artifacts:read`.
For reports without attachments the CLI adds `&verifyAttachments=false`, which omits
only the last check. This request does not reserve a launch or session. A denied check
returns HTTP 403. Each subsequent request checks its own authorization again.
Omitting both parameters returns the same general limits as before.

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

The default response has aggregate counters. Add `?includeParts=true` to get accepted
parts with relative paths, indexes, byte counts and SHA-256 digests. Check the launch and file
plan, then send only missing parts. A replay of identical bytes returns 200 with unchanged
counters. Changed bytes, or a corrupt or missing accepted chunk, return 409. Restore the original
object or abort and start a new session. Temporary storage check failures return 503.

When the upload policy advertises binary parts, send the original bytes with
`Content-Type: application/octet-stream`, `X-TestHistory-Path` (the result of
`encodeURIComponent(path)`) and `X-TestHistory-SHA256` over the decoded bytes. Add
`?compact=true` to receive a short acknowledgement. For servers advertising `gzipUploads`,
`Content-Encoding: gzip` is supported on binary parts and JSON upload batches. Compressed and
decoded bodies are bounded independently. A busy ingress can return 429. Use the same bytes and
index on retry. Do not retry a non-idempotent batch blindly.

The [CLI](cli.md#recovery-and-read-checks) sends a persistent `Idempotency-Key` on launch
and session creation. Reusing the key with a different request is rejected. Persist the key
before creating a launch. Retain the checkpoint until the launch and attachment verification finish.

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

### Worker capacity and configuration changes

The API validates chunk indexes, byte counts and checksums before committing results.
The default worker processes at most eight chunked jobs per API store and reads at most eight
chunks concurrently per job (`UPLOAD_MAX_CONCURRENCY`). It reserves decoded file sizes through
commit. The sum of those reservations is capped at the configured session limit
(`UPLOAD_SESSION_MAX_BYTES`, 1 GiB by default, at least the maximum file size).
On file and S3 stores, attachments of at least 1 MiB or exceeding the combined 16 MiB
inline budget are staged in order from verified chunks on disk. The API streams the selected
representation to the final store. The parser needs memory for result and container JSON,
environment, executor, categories and history files. These inputs are limited to 8 MiB per
file and 64 MiB in total for one session and across concurrently running chunked imports.
The limits apply to input bytes. Parsed JavaScript objects can use more memory.
Independent API replicas each own their own budget.

The process endpoint can return HTTP 409 with these codes.

- `upload.backpressure.processing_capacity` leaves the job queued. The owner releases its claim
  for the next poll before any file is read. If persistence fails, the existing expiry remains
  the fallback. Back off and claim the same job again.
- `upload.policy.changed` means the saved session exceeds the current chunk, part count, file or
  session limits. Check `UPLOAD_CHUNK_BYTES`, `UPLOAD_MAX_CHUNKS`, `ARTIFACT_MAX_BYTES` and
  `UPLOAD_SESSION_MAX_BYTES`. Restore compatible limits and retry the job before lowering them.
  The API keeps the parts in both cases. Avoid repeated automated retries on a policy error.
- `upload.metadata.limit` reports a session accepted before the parser limits were introduced.
  Split oversized metadata into valid smaller reports. New uploads enforce the limits at
  declaration or while accepting parts whose total size was omitted.

The bundled worker reserves one job at a time, up to its configured limit per poll.
The API renews a live claim while processing and rechecks the owner when committing results.
A job left by a stopped process can be claimed again after the last stored expiry.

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
PostgreSQL restores launches and uploads at startup. Job polling and the project jobs feed
read the saved state. Another API instance can process a claim even if it started before the
launch was created. Other views, metrics and in-process limits can still differ by instance.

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
