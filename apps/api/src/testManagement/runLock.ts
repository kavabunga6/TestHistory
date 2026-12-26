import type { AppStore } from "../store.js";
import { serializeWrites } from "../serializeWrites.js";

// Import and grading must take the same lock outside PostgreSQL.
export function withRunLock<T>(store: AppStore, work: () => Promise<T>) {
  return store.driver === "postgres" ? work() : serializeWrites(store.testRuns, ["planning"], work);
}
