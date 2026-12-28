import type { Readable } from "node:stream";
import { inspectArchive } from "./backupCatalog.js";
import { findBackup } from "./backupHistory.js";
import type { BackupLocation } from "./backupSettings.js";
import { backupTar } from "./backupTar.js";

export type BackupDownload = {
  release: () => void;
  open: (
    authorized: () => boolean,
    disconnected: AbortSignal
  ) =>
    | { stream: Readable; filename: string; size: number }
    | "permission_denied"
    | "backup_unavailable";
};

// A browser uses two requests. Keep the same reservation, including its validated
// file identities, from the first request until the download ends or the grant expires.
export function backupDownloads(shutdown: AbortSignal) {
  const reading = new Set<string>();
  const pinned = (id: string) => reading.has(id);

  async function prepare(
    location: BackupLocation,
    id: string,
    authorized: () => boolean,
    disconnected: AbortSignal
  ) {
    if (pinned(id) || reading.size >= 2) return "operation_busy" as const;
    reading.add(id);
    const signal = AbortSignal.any([shutdown, disconnected, AbortSignal.timeout(300000)]);
    let reserved = false;
    try {
      const record = await findBackup(location, id, signal);
      if (!record) return "backup_missing" as const;
      const inventory = await inspectArchive(record, signal);
      if (!(await findBackup(location, id, signal))) return "backup_missing" as const;
      signal.throwIfAborted();
      if (!authorized()) return "permission_denied" as const;
      const tar = backupTar(record, inventory);
      reserved = true;
      const reservation: BackupDownload = {
        release() {
          if (reserved) reading.delete(id);
          reserved = false;
        },
        open(allowed, closed) {
          if (!reserved || shutdown.aborted || closed.aborted) {
            reservation.release();
            return "backup_unavailable";
          }
          if (!allowed()) {
            reservation.release();
            return "permission_denied";
          }
          const transfer = AbortSignal.any([shutdown, closed, AbortSignal.timeout(6 * 3600000)]);
          const stream = tar.stream(allowed, transfer);
          reserved = false;
          stream.once("close", () => reading.delete(id));
          return { stream, filename: tar.filename, size: tar.size };
        }
      };
      return reservation;
    } catch {
      return "backup_unavailable" as const;
    } finally {
      if (!reserved) reading.delete(id);
    }
  }
  return { pinned, prepare };
}
