// Run in the web container's isolated network namespace. The proxy uses its
// production template and forwards to this local receiver instead of a real API.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { createServer, request } from "node:http";
import { setTimeout as delay } from "node:timers/promises";

const base = "http://127.0.0.1";
const mib = 1024 * 1024;
const received = [];
const api = createServer(async (req, res) => {
  const hash = createHash("sha256");
  let size = 0;
  for await (const chunk of req) {
    hash.update(chunk);
    size += chunk.length;
  }
  received.push(req.url);
  res.end(JSON.stringify({ url: req.url, bytes: size, hash: hash.digest("hex") }));
});
api.listen(8080, "127.0.0.1");
await once(api, "listening");

try {
  for (let i = 0; ; i++) {
    try {
      const ready = await fetch(base, { signal: AbortSignal.timeout(1000) });
      assert.equal(ready.status, 200);
      assert.match(await ready.text(), /<html/i);
      break;
    } catch (error) {
      if (i >= 30) throw error;
      await delay(200);
    }
  }

  for (const path of ["/health", "/docs/json"]) {
    const response = await fetch(base + path, { signal: AbortSignal.timeout(3000) });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).url, path);
  }

  const path = "/api/v1/uploads/fixture/chunks?index=0";
  for (const size of [8 * mib, 16 * mib]) {
    const body = Buffer.alloc(size, 0x7b);
    const response = await fetch(base + path, {
      method: "POST",
      body,
      signal: AbortSignal.timeout(15000)
    });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      url: path,
      bytes: size,
      hash: createHash("sha256").update(body).digest("hex")
    });
  }

  // The proxy must reject the announced length before asking the client for bytes.
  const oversized = request(base + path, {
    method: "POST",
    headers: { "content-length": 16 * mib + 1, expect: "100-continue" },
    signal: AbortSignal.timeout(3000)
  });
  try {
    oversized.once("continue", () => oversized.destroy(new Error("Oversized upload accepted")));
    const [rejected] = await once(oversized, "response");
    rejected.resume();
    assert.equal(rejected.statusCode, 413);
  } finally {
    oversized.destroy();
  }
  assert.deepEqual(received, ["/health", "/docs/json", path, path]);
  console.log("Web proxy verified static content, routes, full-size chunks and request limit.");
} finally {
  api.closeAllConnections();
  await new Promise((resolve) => api.close(resolve));
}
