import assert from "node:assert/strict";
import pg from "pg";
import { createApiApp } from "../apps/api/dist/app.js";
import { createPostgresAppStore } from "../apps/api/dist/postgresAppStore.js";

// Only used in the dedicated PostgreSQL drill process. Include driver
// round trips for transactions without collecting any SQL text or input.
export async function profilePostgresUploads(config, objectRoot, project) {
  const store = await createPostgresAppStore(config, { TESTHISTORY_ARTIFACT_DIR: objectRoot });
  const app = await createApiApp(store);
  app.log.level = "silent";
  const send = async (method, path, payload) => {
    const response = await app.inject({ method, url: "/api/v1/" + path, payload });
    assert.ok(
      response.statusCode >= 200 && response.statusCode < 300,
      path + " returned " + response.statusCode
    );
    return response.json();
  };
  let queries = 0;
  const query = pg.Client.prototype.query;
  pg.Client.prototype.query = function (...args) {
    queries++;
    return query.apply(this, args);
  };
  try {
    for (const [index, n] of [4, 24, 96, 512].entries()) {
      const report = { files: n };
      const phase = async (name, fn) => {
        const start = performance.now();
        queries = 0;
        const result = await fn();
        report[name] = { ms: Number((performance.now() - start).toFixed(2)), queries };
        return result;
      };
      const { id } = await send("POST", "projects/" + project + "/launches", {
        name: "upload " + n
      });
      const files = Array.from({ length: n }, (_, i) => ({
        path: "case-" + i + "-result.json",
        content: JSON.stringify({
          name: "case " + i,
          status: "passed",
          uuid: "pg-" + i,
          historyId: "case-" + i,
          testCaseId: "tc-" + i,
          start: 100,
          stop: 200
        })
      }));
      const session = await phase("create", () =>
        send("POST", "launches/" + id + "/uploads/chunked", {
          files: files.map((f) => ({
            path: f.path,
            totalChunks: 1,
            totalBytes: Buffer.byteLength(f.content)
          }))
        })
      );
      const uploads = "uploads/" + session.id;
      await phase("put", async () => {
        for (const [i, file] of files.entries()) {
          const ack = await send("PUT", uploads + "/chunks/0?compact=true", file);
          assert.equal(ack.receivedChunks, i + 1);
        }
      });
      const { job } = await phase("complete", () => send("POST", uploads + "/complete"));
      const processed = await phase("process", () =>
        send("POST", "uploads/" + job.id + "/process")
      );
      assert.equal(processed.job.importedResults, n);
      const closed = await phase("close", () => send("POST", "launches/" + id + "/close", {}));
      assert.equal(closed.status, "closed");
      assert.equal((await store.repositories.launchResults.listByLaunch(id)).items.length, n);
      const cases = (await store.repositories.testCases.listByProject(project)).items;
      assert.equal(cases.length, n);
      assert.equal(store.testCases.get("tc-0").historyVersions.length, index + 1);
      console.log(JSON.stringify(report));
      // Require bounded per-part work and batched writes. Avoid host-specific timings.
      assert.ok(report.put.queries <= 12 * n, "Too many queries per part");
      const batches = Math.ceil(n / 250);
      assert.ok(report.create.queries <= 12 + batches);
      assert.ok(report.complete.queries <= 20 + 2 * batches);
      assert.ok(report.process.queries <= 50 + 8 * batches);
      assert.ok(report.close.queries <= 18 + 3 * batches);
    }
  } finally {
    pg.Client.prototype.query = query;
    await app.close();
  }
}
