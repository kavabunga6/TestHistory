import type { UploadSession } from "./store.js";

export function isAllureCtlSession(session: UploadSession): boolean {
  // The marker is also a legal filename. A native upload starts with at
  // least one declared chunk and must retain its payload until import.
  return (
    session.path === "__allurectl__" &&
    !session.completedJobId &&
    // A native upload named like the marker can also have no chunks after
    // cleanup. Do not expose that ambiguous terminal record via /api/rs.
    !(session.cleanup && session.files.size === 1 && session.files.has(session.path)) &&
    Array.from(session.files.values()).every(
      (file) => !file.chunks.size && file.receivedChunks === file.totalChunks
    )
  );
}
