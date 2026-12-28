# Encrypted backup and recovery

TestHistory can capture a file store or PostgreSQL together with the local or S3 objects needed
by the snapshot, including accepted upload parts. Each backup is a directory. Copy the entire
directory as one unit. Use an independently managed destination outside the application host
and keep the key and its recovery copy separate. The application does not rotate or delete old
backups. Set an appropriate retention policy on the destination and monitor free space.

## Configure the API

1. Build the checkout with `npm run build` or use the matching API image. Create private
   directories for the key and backups. Grant the API read access to the key and write access
   to the backup and temporary directories.
2. Run `npm run backup:key -- <new-key-file>` once in a trusted environment. The command creates
   a new key file without printing its contents. Keep the existing
   `TESTHISTORY_INTEGRATION_MASTER_KEY` and other deployment secrets separately. The backup
   does not export environment variables. Without the integration key, existing encrypted
   credentials cannot be reused.
3. Set `TESTHISTORY_BACKUP_KEY_FILE` and `TESTHISTORY_BACKUP_DIR` on **one** API instance.
   The directory must exist. Keep it separate from the live store and its object folder.
   The [Compose override](../docker-compose.backup.example.yml) expects host paths for both.
   Set `TESTHISTORY_BACKUP_INTERVAL_MINUTES` to an integer from 1 to 44640 for scheduled
   copies, for example 1440 for a daily copy. Zero enables manual creation only.
   Omit all three variables to disable the service.
4. Sign in as an administrator and open **Operations → Server & backups** (`#operations/server`).
   Create a copy and wait for its verification timestamp. Processing continues on the API
   after the tab closes. Check the duration, object counts, storage availability and age.
   A 202 response acknowledges the start of work. Only a verified copy is ready for use.

A file store is flushed before capture. PostgreSQL uses a consistent read transaction and
checks the migration versions. Verification restores into a private temporary directory and,
for PostgreSQL, a new temporary schema inside a transaction that rolls back. The database role
needs schema creation privileges. Provision scratch space for all restored objects and database
space for a second copy, including indexes and write-ahead logs. Temporary files include
plaintext during recovery. Use a protected volume for the operating system temporary directory.

The archive uses authenticated encryption for individual entries. TestHistory writes the
completion marker only after recovery succeeds. Missing objects, invalid content, insufficient
space, incompatible migrations and unavailable keys fail verification. Incomplete copies after
an abrupt shutdown are ignored. The API checks the last completed copy at startup, schedules
overdue work and excludes overlapping operations within that process. An unsuccessful scheduled
attempt is retried after the shorter of the configured interval and 15 minutes. A scheduler
failure does not change application data.

## Rehearse a recovery

Use a separate location, the same TestHistory build and the original backup key. Run commands
from the repository root with the usual persistence environment. In the API image, use
`node scripts/encrypted-backup.mjs <command> ...` for the same operations. A manual CLI copy
has no scheduler entry. To capture a file store with the CLI, stop writers first so their
in-memory changes have been flushed.

```sh
npm run backup:create -- <new-archive-directory>
npm run backup:verify -- <archive-directory>
```

For file mode, run the following command and start an isolated API with
`TESTHISTORY_STORE_FILE` pointing to `<new-directory>/store.json`. Its sibling
`store.json.objects` contains restored bytes. Unset the database and S3 variables.

```sh
npm run backup:restore -- <archive-directory> <new-directory>
```

For PostgreSQL, set `TESTHISTORY_DATABASE_URL` to an isolated target before verifying or
restoring the archive. Use a fresh schema name distinct from `TESTHISTORY_DATABASE_SCHEMA`.
The target directory and schema must be absent. Existing schemas are never replaced.

```sh
npm run backup:restore -- <archive-directory> <new-directory> th_recovered
```

After success, set `TESTHISTORY_DATABASE_SCHEMA=th_recovered` and point
`TESTHISTORY_ARTIFACT_DIR` at `<new-directory>/objects`. Leave S3 unset to use local bytes.
The recovery includes TestHistory tables and their referenced objects. Manage database roles,
cluster configuration and point-in-time recovery separately.

If recovery reports `RECOVERY_OUTCOME_UNKNOWN`, keep the requested target directory intact.
A lost response to the final commit can leave a complete schema in the database. Verify the
new schema, the application and its object references in isolation before using the pair.
Choose fresh names for another attempt.

### Optional S3 destination

For either driver, the first restore materializes the object files locally. To stage a separate
S3 copy, set the target bucket, credentials and `S3_PREFIX` and run the following command.
The provider must support conditional writes and multipart completion.

```sh
npm run backup:objects-s3 -- <archive-directory>
```

The command verifies the archive, uploads into a newly generated `restore-<uuid>` namespace,
then reads each object back to compare the stored bytes and metadata. Append the returned
`namespace` to the configured prefix only after success, for example
`testhistory/restore-<uuid>`. A failed attempt can leave an incomplete, unused namespace.
Inspect it separately. The command never cleans up existing bucket contents. If a failed
command reports a nonzero `multipartCleanup.unconfirmed`, inspect incomplete multipart
uploads under that namespace and verify the [bucket lifecycle rule](operations.md).

### Before switching traffic

Keep outbound integrations, background workers and network access isolated during the drill.
Restored jobs can resume when the API starts. Check readiness, project counts, the latest closed
launch, a downloaded attachment digest and a pending upload using synthetic evidence. Record the
snapshot time and elapsed recovery time. For a real cutover, stop writers, preserve the old store,
then switch the entire database and object configuration together. Revert to the original pair
if verification fails before accepting writes. Reconcile any writes accepted after a cutover
before rolling back.

The [offline file-store utility](operations.md#offline-backup-of-a-single-file-store) is a
separate unencrypted format. Keep those copies on protected storage.
