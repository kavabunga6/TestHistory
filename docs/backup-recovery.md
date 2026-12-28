# Encrypted backup and recovery

TestHistory can capture a file store or PostgreSQL together with the local or S3 objects needed
by the snapshot, including accepted upload parts. Each backup is a directory. Copy the entire
directory as one unit. Use an independently managed destination outside the application host
and keep the key and its recovery copy separate. Monitor free space and keep an independent
off-site copy. Automatic expiry is off by default.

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
   Until the first save in Operations, `TESTHISTORY_BACKUP_INTERVAL_MINUTES` supplies the
   default interval from 1 to 44640 minutes. Zero or an unset interval means manual only.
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
attempt is retried at the next scheduled time or after 15 minutes, whichever comes first. A scheduler
failure does not change application data.

## Schedule backups and expire old copies

In **Operations → Server & backups → Backups**, choose **Set schedule** or **Edit schedule**.
The settings apply to the entire server, including all projects. The API runs them without a
browser. Choose a frequency and save. Check the next run shown on the card.

- **At intervals** accepts whole minutes, hours or days from one minute through 31 days.
  The interval starts at save time and restarts when a scheduled copy finishes verification.
- **Daily** and **Weekly** use a local time and an explicit time zone. Weekly also needs a
  weekday. The server runs once at the earlier occurrence of a repeated hour. A skipped
  time moves forward by the clock change, for example from 02:30 to 03:30.
- **Cron** takes a [five-field expression](#cron-expressions) and a time zone. Before
  saving, check the next three runs in that zone. A preview never starts a backup.
- **Manual only** stops future automatic backups and expiry. Saving this choice overrides
  an interval in the environment. Creating a manual copy leaves a saved schedule unchanged.

After downtime, one overdue run covers all missed slots. The API then calculates the next
slot from the successful check. Creation, restore tests and schedule edits run one at a time.
If another administrator saved a change, reopen the editor and review it before saving again.

Leave retention blank for unlimited storage or enter 1 to 3650 days. Every successful scheduled
restore check permits removal of up to 32 expired scheduled archives in that run. Age is
measured in 24-hour days from the original verification. Changing the setting alone deletes
nothing. Before expiry the service checks the replacement archive's files and sizes. It
rechecks the saved policy, the new copy's directory and its authenticated completion record
before removing each old archive. A change to any of them stops expiry for this run.
A shorter period also applies to previously scheduled archives. Keep enough free space
for a new archive before any cleanup. The newest copy, manual and CLI copies, archives from
older versions without a scheduler marker, incomplete archives and other installations are
excluded. Inspect the directory if a removal fails. A crash during deletion may leave a
partial hidden `.th-…-prune-…` directory for manual review.

Keep the private `.th-<scope>-schedule.json` file on the persistent backup volume. It stores
the schedule, retention, revision and effective time. Its scope depends on the file store path
or PostgreSQL connection target and schema. A change to that identity requires reviewing the
schedule for the new source. If the file is damaged, the service stops backup work. Repair it
from a known good copy before restarting the API. Removing the file restores the environment
default on restart. The key stays separate. Never run two schedulers for the same store.

### Cron expressions

Select **Cron** and choose the time zone separately. Switching from Daily or Weekly fills
in the corresponding expression. The editor keeps a custom expression while you switch
between modes. The preview and scheduler use the same time zone and daylight saving rules.
If two local times resolve to the same instant, the server runs one backup.

| Expression              | Local run times                                       |
| ----------------------- | ----------------------------------------------------- |
| `0 3 * * 1-5`           | Every weekday at 03:00                                |
| `*/15 8-17 * * MON-FRI` | Every 15 minutes from 08:00 through 17:45 on weekdays |
| `30 2 1,15 * *`         | At 02:30 on the first and fifteenth of each month     |

Use five fields in order. Minutes range from 0 to 59, hours from 0 to 23, days of the month
from 1 to 31, months from 1 to 12 and weekdays from 0 to 7. Both 0 and 7 mean Sunday.
Months and weekdays also accept three-letter English names. Use `*` for all values, commas
for lists, ascending ranges such as `1-5` and positive steps such as `*/10` or `8-18/2`.
When both day fields are explicit, either may match. A wildcard in either day field
requires both fields to match. [Cronie field rules](https://github.com/cronie-crond/cronie/blob/master/man/crontab.5#L258-L266)

The expression is limited to 256 characters. Omit seconds, years, commands, inline time
zones and macros such as `@daily`. Invalid drafts leave the saved schedule in effect.

## Manage saved backups

As an administrator, open **Operations → Server & backups → Backups → Backup history**.
The history lists completed manual and scheduled copies for this store on the configured
backup volume, newest first. Expand a creation date to see the snapshot size, file counts,
duration, verification times and short identifier. Copies made independently with the CLI
or for another store stay outside this list. Check the directory and key if the page reports
unavailable entries. An interrupted capture may also leave an incomplete directory.

- **Test restore** reads the selected archive again, recovers its snapshot and objects in
  private temporary storage and checks the restored references and bytes. PostgreSQL rolls
  back the temporary schema. Production data and the original archive stay unchanged.
  You can close the tab and return for the result. Investigate any failed test before relying
  on the copy. The API keeps repeat results for up to 256 copies in memory. A restart reloads
  the original verification time from each archive and the schedule from disk.
- **Download** streams the selected encrypted files and salt as a TAR archive. Keep the
  original key separately. The displayed data size excludes archive headers, encryption
  overhead and metadata. Extract the download into a new private directory on a trusted
  host and verify it before a recovery. For example, with the original key configured, run
  the commands below.
- **Delete** permanently removes one server copy after you confirm the date and identifier.
  Check for a usable copy elsewhere before removing the last one. Deleting a backup leaves
  the store and schedule intact. An active download protects that copy from deletion and
  expiry. A new copy must be verified before attachment cleanup can proceed if none remain.

```sh
mkdir -m 700 recovered-archive
tar -xf testhistory-download.tar -C recovered-archive
npm run backup:verify -- recovered-archive
```

Replace `testhistory-download.tar` with the actual filename. Use the extracted directory
as the archive for the recovery rehearsal below.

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
