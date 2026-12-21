import { setTimeout as delay } from "node:timers/promises";
import { createHash } from "node:crypto";
import type { TestRailConnection } from "@testhistory/contracts";
import { parseSafeOutboundUrl, outboundHostAllowlist } from "../outboundHttpSecurity.js";

export type Row = Record<string, unknown>;

// Keep case, plan, run and result IDs in one installation/project namespace.
export function railSourceId(projectId: string, base: string, sourceProjectId: number) {
  return (
    "tr-" +
    createHash("sha256")
      .update(JSON.stringify([projectId, base, sourceProjectId]))
      .digest("hex")
      .slice(0, 32)
  );
}
export class RailError extends Error {
  constructor(public reason: string) {
    super(reason);
  }
}
export function object(value: unknown): Row {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new RailError("invalid-response");
  return value as Row;
}
export function numeric(value: unknown) {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1)
    throw new RailError("invalid-response");
  return value;
}
export function railBase(input: TestRailConnection) {
  let url: URL;
  try {
    url = parseSafeOutboundUrl(input.baseUrl.trim());
  } catch {
    throw new RailError("invalid-url");
  }
  if (
    url.search ||
    url.hash ||
    /[?#\\]/.test(input.baseUrl) ||
    /%2f|%5c/i.test(url.pathname) ||
    process.env.NODE_TLS_REJECT_UNAUTHORIZED === "0"
  )
    throw new RailError("invalid-url");
  if (input.deployment === "cloud") {
    if (!/^[a-z0-9-]+\.testrail\.(io|net|com)$/.test(url.hostname) || url.port)
      throw new RailError("cloud-host");
  } else if (!outboundHostAllowlist().has(url.hostname.toLowerCase())) {
    throw new RailError("server-host");
  }
  url.pathname = url.pathname.replace(/(?:\/index\.php)?\/*$/i, "") + "/index.php";
  return url.href + "?/api/v2/";
}

async function readBody(response: Response, file?: Buffer) {
  const reader = response.body?.getReader();
  if (!reader) throw new RailError("invalid-response");
  const chunks: Buffer[] = [];
  let bytes = 0;
  try {
    // Binary downloads have a validated exact length. Copy into one allocation
    // so even one-byte chunks cannot make the buffer list grow unboundedly.
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (file) {
        if (bytes + value.length > file.length) throw new RailError("attachment-size");
        file.set(value, bytes);
      } else {
        if (bytes + value.length > 16 * 1024 * 1024) throw new RailError("oversized-page");
        chunks.push(Buffer.from(value));
      }
      bytes += value.length;
    }
    if (file && bytes !== file.length) throw new RailError("attachment-size");
    return file ?? Buffer.concat(chunks, bytes);
  } finally {
    void reader.cancel().catch(() => {});
  }
}

async function parseResponse(response: Response): Promise<unknown> {
  const body = await readBody(response);
  try {
    return JSON.parse(body.toString("utf8"));
  } catch {
    throw new RailError("invalid-response");
  }
}

export function attachmentId(value: unknown): string {
  if (typeof value === "number" && Number.isSafeInteger(value) && value > 0) return String(value);
  if (
    typeof value !== "string" ||
    !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/.test(value) ||
    /^0+$/.test(value)
  )
    throw new RailError("invalid-attachment");
  return value;
}

// Rebuild requests from the original endpoint and filters. Never follow URLs supplied by a page.
function nextPage(page: Row, length: number, previous: number): number | undefined {
  const links = page._links ?? page._link;
  if (links === undefined && page.limit === undefined && page.offset === undefined)
    return undefined;
  if (page.size !== undefined && page.size !== length) throw new RailError("pagination");
  if (page.offset !== undefined && page.offset !== previous) throw new RailError("pagination");
  if (links !== undefined) {
    const next = object(links).next;
    if (next === null) return undefined;
    if (typeof next !== "string") throw new RailError("pagination");
    const offset = next.match(/[?&]offset=(\d+)(?:&|$)/)?.[1];
    if (!length || Number(offset) !== previous + length) throw new RailError("pagination");
    return previous + length;
  }
  if (length < numeric(page.limit)) return undefined;
  return previous + length;
}

export class TestRailReader {
  requests = 0;
  private rows = 0;
  private readonly base: string;
  private readonly authorization: string;
  constructor(
    readonly connection: TestRailConnection,
    readonly signal: AbortSignal,
    readonly maxRequests = 2000
  ) {
    this.base = railBase(connection);
    if (
      !connection.email.trim() ||
      !connection.apiKey.trim() ||
      /[:\r\n]/.test(connection.email) ||
      /[\r\n]/.test(connection.apiKey)
    )
      throw new RailError("invalid-credentials");
    this.authorization =
      "Basic " + Buffer.from(connection.email.trim() + ":" + connection.apiKey).toString("base64");
  }

  containsSecret(value: string | Buffer) {
    return value.includes(this.connection.apiKey) || value.includes(this.authorization.slice(6));
  }

  containsCredentials(value: string) {
    return this.containsSecret(value) || value.includes(this.connection.email);
  }

  label(value: unknown): string {
    if (typeof value !== "string" || !value.trim()) throw new RailError("invalid-response");
    if (this.containsCredentials(value)) return "[redacted]";
    return value.slice(0, 200);
  }

  private async request<T>(
    path: string,
    accept: string,
    parse: (response: Response) => Promise<T>
  ) {
    if (
      !/^get_[a-z_]+(?:\/[a-zA-Z0-9_-]+){0,2}(?:&(?:suite_id|offset|is_completed)=\d+)*$/.test(path)
    )
      throw new RailError("invalid-response");
    for (let retry = 0; ; retry++) {
      if (this.signal.aborted) throw new RailError("deadline");
      if (this.requests >= this.maxRequests) throw new RailError("request-limit");
      this.requests++;
      const signal = AbortSignal.any([this.signal, AbortSignal.timeout(15000)]);
      try {
        const res = await fetch(this.base + path, {
          method: "GET",
          redirect: "manual",
          signal,
          headers: { accept, "content-type": "application/json", authorization: this.authorization }
        });
        if (res.status === 200) return await parse(res);
        // A cloned response may keep the other stream open. Reject the status
        // without waiting for consumers of the other branch to finish.
        void res.body?.cancel().catch(() => {});
        if (res.status === 429 && retry < 2) {
          const seconds = Number(res.headers.get("retry-after") ?? "1");
          if (Number.isFinite(seconds) && seconds >= 0 && seconds <= 30) {
            await delay(Math.max(100, seconds * 1000), undefined, { signal: this.signal });
            continue;
          }
        }
        throw new RailError("http-" + res.status);
      } catch (error) {
        if (this.signal.aborted) throw new RailError("deadline");
        if (signal.aborted) throw new RailError("timeout");
        if (error instanceof RailError) throw error;
        throw new RailError("connection");
      }
    }
  }

  private get(path: string) {
    return this.request(path, "application/json", parseResponse);
  }

  async readAttachmentInto(id: string, file: Buffer) {
    const path = "get_attachment/" + attachmentId(id);
    return this.request(path, "*/*", async (response) => {
      await readBody(response, file);
      return response.headers.get("content-type");
    });
  }

  async single(path: string, id: number) {
    const row = object(await this.get(path + "/" + id));
    if (row.id !== id) throw new RailError("invalid-response");
    return row;
  }

  async *list(
    path: string,
    key: string,
    start = 0,
    onPage?: (offset: number) => void
  ): AsyncGenerator<Row> {
    let offset: number | undefined = start;
    do {
      const data = await this.get(path + (offset ? "&offset=" + offset : ""));
      const legacy = Array.isArray(data);
      if (legacy && offset !== 0) throw new RailError("pagination");
      const values = legacy
        ? data
        : (object(data)[key] ?? (key === "history" ? object(data).changes : undefined));
      if (!Array.isArray(values)) throw new RailError("invalid-response");
      onPage?.(offset);
      for (const row of values) {
        if (++this.rows > 1_000_000) throw new RailError("row-limit");
        yield object(row);
      }
      if (legacy) return;
      const page = object(data);
      // Older TestRail Server attachment pages can report size=0 even with rows.
      if (key === "attachments" && page._link && !page._links && page.size === 0)
        page.size = values.length;
      offset = nextPage(page, values.length, offset);
    } while (offset !== undefined);
  }
}
