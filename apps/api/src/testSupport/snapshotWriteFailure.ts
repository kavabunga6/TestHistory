import { mkdirSync, renameSync, rmdirSync } from "node:fs";

// Fail the final rename on both POSIX and Windows. This exercises a real disk
// error without assuming a particular naming convention for temporary files.
export async function withBlockedSnapshot<T>(file: string, work: () => Promise<T>): Promise<T> {
  const saved = file + ".original";
  renameSync(file, saved);
  try {
    mkdirSync(file);
    try {
      return await work();
    } finally {
      rmdirSync(file);
    }
  } finally {
    renameSync(saved, file);
  }
}
