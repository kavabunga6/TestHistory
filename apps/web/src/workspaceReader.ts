import { getJson } from "./apiHttp.js";

/** A single read chain shares its caller's lifetime, including best-effort requests. */
export class WorkspaceReader {
  constructor(readonly signal?: AbortSignal) {}

  async get<T>(url: string, init?: RequestInit): Promise<T> {
    this.signal?.throwIfAborted();
    const response = await getJson<T>(url, this.signal ? { ...init, signal: this.signal } : init);
    this.signal?.throwIfAborted();
    return response;
  }

  async optional<T>(request: Promise<T>): Promise<T | undefined> {
    try {
      return await request;
    } catch {
      // Never turn a cancelled route into missing evidence and continue its hydration.
      this.signal?.throwIfAborted();
      return undefined;
    }
  }
}
