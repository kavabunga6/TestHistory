// Run from a built checkout or the API image. Never put keys or connection strings on the command line.
import { S3Client } from "@aws-sdk/client-s3";
import { restoreS3Objects, restoreNamespace } from "../apps/api/dist/operations/backupS3.js";
import {
  createFileArtifactObjectStore,
  fileStoreObjects
} from "../apps/api/dist/artifactObjectStore.js";
import {
  createS3ArtifactObjectStoreFromEnv,
  resolveS3ArtifactObjectStorePlan
} from "../apps/api/dist/s3ArtifactObjectStore.js";
import { resolvePostgresPersistenceConfig } from "../apps/api/dist/persistence/postgres.js";
import { createBackupKey } from "../apps/api/dist/operations/backupArchive.js";
import { multipartCleanupStats } from "../apps/api/dist/s3Multipart.js";
import {
  createEncryptedBackup,
  restoreEncryptedBackup,
  verifyEncryptedBackup
} from "../apps/api/dist/operations/encryptedBackup.js";

const [command, path, output, schema, ...extra] = process.argv.slice(2);
const keyFile = process.env.TESTHISTORY_BACKUP_KEY_FILE;
const supported = ["key", "create", "verify", "restore", "objects-s3"];
let namespace;
async function main() {
  if (
    !supported.includes(command) ||
    !path ||
    extra.length ||
    (command === "restore" && !output) ||
    (command !== "restore" && output)
  ) {
    console.error(
      "Usage: encrypted-backup.mjs key NEW_KEY_FILE | create NEW_ARCHIVE | verify ARCHIVE | restore ARCHIVE NEW_DIR [NEW_PG_SCHEMA] | objects-s3 ARCHIVE"
    );
    process.exitCode = 2;
    return;
  }
  if (command === "key") {
    await createBackupKey(path);
    return { status: "ok" };
  }
  if (!keyFile) throw new Error("BACKUP_KEY_FILE_REQUIRED");
  const file = process.env.TESTHISTORY_STORE_FILE?.trim();
  const postgres = resolvePostgresPersistenceConfig();
  const options = { path, keyFile, postgres };
  if (command === "verify") return (await verifyEncryptedBackup(options)).summary;
  if (command === "restore") return restoreEncryptedBackup(options, output, schema);
  if (command === "objects-s3") {
    const plan = resolveS3ArtifactObjectStorePlan();
    if (!plan) throw new Error("S3_TARGET_REQUIRED");
    namespace = restoreNamespace();
    const client = new S3Client(plan.clientConfig);
    try {
      return await restoreS3Objects(
        options,
        { client, bucket: plan.bucket, prefix: plan.prefix },
        namespace
      );
    } finally {
      client.destroy();
    }
  }
  if (!file && !postgres) throw new Error("BACKUP_SOURCE_REQUIRED");
  const objectRoot = file
    ? file + ".objects"
    : process.env.TESTHISTORY_ARTIFACT_DIR?.trim() || ".testhistory/postgres.objects";
  const remote = createS3ArtifactObjectStoreFromEnv();
  const objects = file
    ? fileStoreObjects(objectRoot, remote)
    : (remote ?? createFileArtifactObjectStore(objectRoot));
  const source = file
    ? { driver: "file", path: file }
    : { driver: "postgres", config: postgres, objectRoot };
  return createEncryptedBackup({ path, keyFile, source, objects });
}

try {
  const result = await main();
  if (result) console.log(JSON.stringify({ operation: command, status: "ok", ...result }));
} catch (error) {
  const reason = [error.code, error.message].find(
    (code) => typeof code === "string" && /^[A-Z_]{3,48}$/.test(code)
  );
  console.error(
    JSON.stringify({
      operation: command,
      status: "failed",
      namespace,
      ...(command === "objects-s3" ? { multipartCleanup: multipartCleanupStats() } : {}),
      reason: reason ?? "INVALID_OR_UNREADABLE_DATA"
    })
  );
  process.exitCode = 1;
}
