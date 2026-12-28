// Production bundles can run the same operations using the compiled API modules.
import {
  createFileBackup,
  restoreFileBackup,
  verifyFileBackup
} from "../apps/api/dist/operations/fileBackup.js";

const [command, input, output, ...extra] = process.argv.slice(2);
const operations = {
  create: createFileBackup,
  verify: verifyFileBackup,
  restore: restoreFileBackup
};
if (
  !Object.hasOwn(operations, command) ||
  !input ||
  (command === "verify" ? output !== undefined : !output) ||
  extra.length
) {
  console.error(
    "Usage: file-store-backup.mjs create STORE_JSON NEW_BACKUP_DIR | verify BACKUP_DIR | restore BACKUP_DIR NEW_STORE_DIR"
  );
  process.exitCode = 2;
} else {
  try {
    const { objects, storedBytes, originalBytes, snapshotBytes } = await operations[command](
      input,
      output
    );
    console.log(
      JSON.stringify({
        operation: command,
        status: "ok",
        snapshotBytes,
        objects,
        storedBytes,
        originalBytes
      })
    );
  } catch (error) {
    // Don't forward errors from the OS, JSON parser or compression library verbatim.
    const reason = [error.code, error.message].find(
      (code) => typeof code === "string" && /^[A-Z_]{3,48}$/.test(code)
    );
    console.error(
      JSON.stringify({
        operation: command,
        status: "failed",
        reason: reason ?? "INVALID_OR_UNREADABLE_DATA"
      })
    );
    process.exitCode = 1;
  }
}
