# TestHistory CLI

The Node.js CLI uploads existing Allure JSON results to an existing project. It uses project-scoped
API tokens and the public launch, JSON import, result and artifact endpoints. It does not provision
users or projects, run workers, or provide compatibility with another vendor's upload executable.
Node.js 24 or later is required; the CLI has no runtime package dependencies.

## Configuration

Provide these environment variables through the CI credential mechanism:

| Variable                 | Purpose                                                              |
| ------------------------ | -------------------------------------------------------------------- |
| `TESTHISTORY_BASE_URL`   | API origin, for example `https://testhistory.example.com`            |
| `TESTHISTORY_PROJECT_ID` | Existing project identifier; required for upload                     |
| `TESTHISTORY_TOKEN`      | Project API token; never pass it as an argument                      |
| `TESTHISTORY_WEB_URL`    | Optional web origin for the receipt link; defaults to the API origin |

For uploads grant `launches:write`, `uploads:write`, `launches:read` and `results:read`.
Grant `artifacts:read` for verifying attachments and **`uploads:read` for resumable uploads**,
including the Jenkins step and automatic mode when it selects chunked transport.
The CLI checks these grants with the upload policy before opening a resumable launch.
An HTTP 403 at `preflight` means the project, token status and scopes should be checked.
`check` reads anonymous health metadata; `status` needs
`launches:read`. URLs must be origins without credentials, query strings or an API path.
Redirects are refused. HTTPS uses Node's certificate verification; disabling it is refused.
HTTP is supported for a separately protected private deployment and does not encrypt the token.

## Upload and verification

```sh
node scripts/testhistory-cli.mjs upload \
  --results-dir build/allure-results \
  --launch-name "Android UI" \
  --expected-results 50 \
  --planned-results 50 \
  --min-screenshots 1 \
  --branch main \
  --commit "$APP_COMMIT" \
  --build-number "$BUILD_NUMBER" \
  --output build/testhistory-receipt.json
```

The input must contain actual `*-result.json` files with unique `uuid`, `name`, `fullName`,
`historyId`, `testCaseId`, status and nonempty labels. The default mode requires real positive
timing. Completed results keep their original `start` and `stop`; an optional
`elapsedRealtimeNanos` parameter must agree with the millisecond interval. A real positive
submillisecond measurement can remain zero milliseconds with its exact nanosecond parameter.
No timestamps or duration are invented. Failed and broken statuses remain unchanged.

Every referenced top-level or nested-step attachment must exist beneath the results directory.
Absolute paths, traversal, encoded path aliases, symbolic links, empty attachments and oversized
files are rejected before creating a launch. PNGs must pass structural, CRC and decompression
checks. A result and all its referenced attachments stay in the same JSON batch; the same source
referenced by multiple steps is deduplicated within a batch. Recognized container and environment,
executor and category metadata files are also uploaded. Unreferenced attachments are not uploaded.

## Choosing a transport

The command defaults to `--transport auto`. A small report uses one synchronous JSON batch.
A report requiring more than one batch, a grouped result that cannot fit a batch, deferred
file reads or an explicit `--resume-file` selects the [chunked API](upload-modes.md#chunked-upload-flow).
This path requires an ingestion worker. Use `--transport json` to keep the older synchronous
multi-batch flow, or `--transport chunked` to make small reports resumable too.

- JSON batches contain at most 5,000 files and 8 MiB including base64 and JSON overhead.
  `--batch-bytes` lowers that ceiling to as little as 1024 bytes. Explicit JSON mode requires
  each result group to fit, with at most 8 MiB per file and 256 MiB in total.
- Auto and chunked modes accept up to 10,000 files, 512 MiB per file and 1 GiB in total.
  Allure metadata, including result JSON, is limited to 8 MiB per file and 64 MiB per
  chunked session. The catalog caps buffered input at 256 MiB. PNG verification accepts
  files up to 32 MiB and checks decoded image limits separately.
  The server can set lower limits. The client checks its upload policy before creating a launch.
- `--compression auto` uses gzip when advertised and useful. Binary chunks of common images,
  movies and archives skip automatic compression. `none` disables transport compression.
  `gzip` requires server support. An over-limit compressed chunk falls back to original bytes.
- The CLI accepts API JSON responses up to 8 MiB. It allows up to 32 MiB when opening,
  reading or completing a chunked session and when reading individual result details.
  A resumed session can list long paths both in the file list and in the accepted parts.
  Attachment verification streams the download and checks length and
  SHA-256. The request timeout defaults to 15 seconds (`--timeout-ms` accepts 1000–60000).
  During a download this is the idle timeout between blocks, with a one-hour total deadline.
  Worker polling defaults to five minutes (`--wait-ms` accepts
  1000–3600000). A polling timeout leaves the server job running.

After import, the CLI checks the exact result count, identities, statuses, raw timing, labels,
parameters, descriptions, links, steps and attachment descriptors. The CLI writes batches in order
and verifies up to four results concurrently. It checks each reference and downloads each distinct
artifact once to verify its byte length and SHA-256. A failure waits for outstanding checks and
prevents the CLI from closing the launch. After successful verification the CLI confirms
closure. The receipt includes `launchUrl`, result and evidence counts, timing completeness,
`testStatusCounts`, verification fields and `testRunPassed`. Upload verification can succeed for a
failed test run; `testRunPassed` remains false.

## Interrupted and ignored tests

For a failed or interrupted job, explicitly add `--allow-incomplete` and set `--expected-results`
to the number of actual native result files, including unfinished cases. Keep `--planned-results`
at the planned suite size. An unfinished `unknown` / `running` result must have its actual start
and no stop or elapsed duration. An ignored `skipped` / `finished` result can omit both times.
Measured zero duration is also retained only in this mode. The receipt reports incomplete,
unknown-time and nonpositive-time counts. It cannot claim a complete passing suite for these cases.
No file is silently skipped, and zero native results are rejected. Use `--min-screenshots 0` only
when the actual failed-run evidence has no screenshots.

## Recovery and read checks

For each build, keep the finalized results directory and a private, persistent checkpoint outside
it. Run the same command after an interruption with the same project, launch metadata and files.

```sh
node scripts/testhistory-cli.mjs upload --results-dir allure-results \
  --launch-name "UI #42" --build-number 42 --expected-results 27 \
  --transport chunked --compression auto --resume-file .testhistory-42.resume.json \
  --retries 2 --timeout-ms 60000 --wait-ms 600000 --output .testhistory-42.receipt.json
```

The checkpoint stores an idempotency key before the first write, then the part size and remote IDs.
A fingerprint binds it to the destination, launch options and input file hashes. It contains no token
or report bodies. Without an explicit path a chunked upload uses a hidden, scoped
`.testhistory-*.resume.json` beside the results directory. Use a distinct launch name or build
number and path for a new run. Keep one writer per checkpoint. Preserve state across agent restarts.

Replaying a lost acknowledgement reuses the launch, session or completed job. Accepted parts are
checked by path, index, length and SHA-256. An expired session, a changed source, a checksum
conflict or a rejected import stops the command. Inspect the launch before starting over.
`--retries` defaults to 0. With an explicit checkpoint it permits 1–5 additional attempts
after transport or read failures, HTTP 408/429/502/503/504 or a worker timeout. Delays start
at one second and double. JSON mode has no automatic retries.

`--output` creates a receipt in an existing directory. An existing receipt is protected unless
it is a failed or unfinished upload with the same checkpoint ID. Use a fresh receipt path if the
previous receipt is damaged. A failed operation exits nonzero and keeps the launch available for
inspection. `closed: false` means closure was not confirmed. Inspect a launch after an uncertain
JSON request or loss of the checkpoint before deciding to start another upload.

```sh
node scripts/testhistory-cli.mjs status --launch-id "$LAUNCH_ID"
node scripts/testhistory-cli.mjs check
```

`status` reports launch state and count, without re-verifying local input. `check` verifies reported
persistence health metadata; it is not an end-to-end ingestion or artifact-read check.

## Jenkins

The [pipeline step](../samples/jenkins-testhistory/Jenkinsfile.groovy) expects the standalone
CLI, a Jenkins Secret Text credential and job environment variables `TESTHISTORY_BASE_URL` and
`TESTHISTORY_PROJECT_ID`. Run it in the same persistent workspace when retrying a build.

```groovy
def publishReport = load 'samples/jenkins-testhistory/Jenkinsfile.groovy'
publishReport.call(credentialId: 'testhistory-project', cli: 'tools/testhistory-cli.mjs',
                   resultsDir: 'allure-results', expectedResults: 27, minScreenshots: 1)
```

The step archives the verified receipt. Keep the checkpoint private and retain the original
evidence until verification succeeds. Rerun the step in the same workspace and build after a
transient failure. If the last attempt could not reach the API, check the saved `launchId`
and `sessionId` in the failed receipt. A new Jenkins build number identifies a new launch.

## Standalone CI artifact and tests

```sh
npm run build:cli
node scripts/dist/testhistory-cli.mjs help
npm run test:cli
```

The deterministic, dependency-free builder combines the CLI source modules into one standalone
file in ignored `scripts/dist`. `testhistory-cli-build.json` records its SHA256 and source/builder
hashes. Copy and verify both files through the deployment's existing trusted path; run the copied
CLI by its verified immutable path. No build or download is required in the CI agent.

Offline tests use temporary synthetic fixtures and injected HTTP contracts. A repository build
also enables a production API test with a real scoped token, file-backed persistence, result
verification and attachment bytes, without opening a listening port. An isolated worktree can
point `TESTHISTORY_TEST_API_MODULE` at an existing compiled `apps/api/dist/app.js` for that test.
