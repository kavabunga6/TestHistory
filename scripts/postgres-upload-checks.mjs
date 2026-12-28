import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";

// The publishing client and the administrator may hit different API replicas.
// Both issuance and revocation must be visible to the next preflight.
async function checkPublishingAccess({ app, worker, project, call }) {
  // Use the administrator seeded in the isolated test-mode store.
  const { session } = await call(app, "auth/login", "POST", { email: "admin", password: "admin" });
  const tokens = "projects/" + project + "/settings/access/tokens";
  const url = "/api/v1/artifacts/upload-policy?resumableProjectId=" + encodeURIComponent(project);
  const created = await call(
    app,
    tokens,
    "POST",
    {
      name: "Upload check",
      ownerSubject: "ci-fixture",
      scopes: [
        "launches:write",
        "uploads:write",
        "launches:read",
        "uploads:read",
        "results:read",
        "artifacts:read"
      ]
    },
    session.token
  );
  const check = () =>
    worker.inject({
      method: "GET",
      url,
      headers: { authorization: "Bearer " + created.secret }
    });
  assert.equal((await check()).statusCode, 200);
  await call(app, tokens + "/" + created.token.id, "DELETE", undefined, session.token);
  assert.equal((await check()).statusCode, 403);
}

// Invoked only inside the recovery drill's disposable schema.
export async function verifyPostgresUploads({ client, app, worker, project, call, first, second }) {
  await checkPublishingAccess({ app, worker, project, call });
  const count = 257;
  const launch = await call(app, "projects/" + project + "/launches", "POST", {
    name: "Batch writes"
  });
  const files = Array.from({ length: count }, (_, i) => {
    const path = "folder/" + ("000" + i).slice(-3) + "-result.json";
    const text = JSON.stringify({
      uuid: "batch-" + i,
      testCaseId: "pg-case-" + String(i).padStart(3, "0"),
      name: "Проверка ' " + i,
      status: "passed",
      parameters: [{ name: "position", value: String(i) }]
    });
    const chunks = i === 0 ? ["", text.slice(0, 8), text.slice(8)] : [text];
    return { path, text, chunks };
  });
  const session = await call(app, "launches/" + launch.id + "/uploads/chunked", "POST", {
    files: files.map(({ path, text, chunks }) => ({
      path,
      totalBytes: Buffer.byteLength(text),
      totalChunks: chunks.length
    }))
  });
  const url = "uploads/" + session.id;
  const sent = new Map();
  const expected = () => ({
    id: session.id,
    receivedChunks: sent.size,
    receivedBytes: [...sent.values()].reduce((sum, item) => sum + item.bytes, 0)
  });
  const put = (api, file, index, content = file.chunks[index]) =>
    api.inject({
      method: "PUT",
      url: "/api/v1/" + url + "/chunks/" + index + "?compact=true",
      payload: { path: file.path, content }
    });
  async function send(api, file, index = 0) {
    const response = await put(api, file, index);
    assert.equal(response.statusCode, 200);
    const content = file.chunks[index];
    sent.set(file.path + "/" + index, {
      path: file.path,
      index,
      bytes: Buffer.byteLength(content),
      sha256: createHash("sha256").update(content).digest("hex")
    });
    assert.deepEqual(response.json(), expected());
  }
  async function check() {
    const stats = await client.query(
      `SELECT s.received_chunks, s.received_bytes, n.chunks, n.bytes, n.file_chunks, n.file_bytes
       FROM upload_sessions s JOIN (
         SELECT f.upload_session_id, sum(f.received_chunks) file_chunks, sum(f.received_bytes) file_bytes,
                sum(c.n) chunks, sum(c.bytes) bytes
         FROM upload_session_files f CROSS JOIN LATERAL (
           SELECT count(*) n, coalesce(sum(bytes),0) bytes
           FROM upload_session_chunks WHERE upload_session_file_id = f.id
         ) c
         WHERE f.upload_session_id = $1 GROUP BY f.upload_session_id
       ) n ON s.id=n.upload_session_id WHERE s.id=$1`,
      [session.id]
    );
    const row = stats.rows[0];
    for (const key of ["received_chunks", "chunks", "file_chunks"])
      assert.equal(Number(row[key]), sent.size);
    for (const key of ["received_bytes", "bytes", "file_bytes"])
      assert.equal(Number(row[key]), expected().receivedBytes);
  }
  // The object is written but SQL rejects its descriptor. An independent API
  // must be able to adopt the pending key, including a zero-length part.
  await client.query(
    "ALTER TABLE upload_session_chunks ADD CONSTRAINT block_empty_part CHECK (bytes > 0) NOT VALID"
  );
  assert.ok((await put(app, files[0], 0)).statusCode >= 500);
  await check();
  assert.equal(
    (await first.repositories.uploadSessions.findById(session.id)).cleanup.pendingChunkKeys.length,
    1
  );
  await client.query("ALTER TABLE upload_session_chunks DROP CONSTRAINT block_empty_part");
  await send(worker, files[0], 0);
  await check();
  assert.ok(
    !(await second.repositories.uploadSessions.findById(session.id)).cleanup,
    "Recovered part is still marked as pending"
  );
  const simultaneous = await Promise.all([put(app, files[0], 2), put(worker, files[0], 2)]);
  for (const receipt of simultaneous) {
    assert.equal(receipt.statusCode, 200);
    assert.equal(receipt.json().receivedChunks, 2);
  }
  await send(app, files[0], 2);
  await check();
  assert.ok(
    !(await second.repositories.uploadSessions.findById(session.id)).cleanup,
    "Redundant part reservation left behind"
  );
  assert.equal((await put(worker, files[0], 2, "changed")).statusCode, 409);
  await check();
  await send(worker, files[0], 1);
  await check();
  // Deterministic permutation. Cross both sides of the 250-row batch boundary.
  for (let i = 0; i < count - 1; i++) {
    const file = files[1 + ((i * 37) % 256)];
    const api = i % 37 === 0 ? worker : app;
    await send(api, file);
    if (i % 43 === 0) {
      await send(api, file);
      assert.equal((await put(api, file, 0, "conflict")).statusCode, 409);
    }
    await check();
  }
  const status = await call(worker, url + "/session?includeParts=true");
  assert.equal(status.parts.length, sent.size);
  for (const part of status.parts) assert.deepEqual(part, sent.get(part.path + "/" + part.index));
  const read = () => second.repositories.uploadSessions.findById(session.id);
  const ready = await read();
  assert.ok(!ready.cleanup, "Completed manifest still has pending writes");
  const { job } = await call(app, url + "/complete", "POST");
  const saved = await read();
  assert.deepEqual(saved.files, ready.files);
  assert.equal(saved.completedJobId, job.id);

  // The last record of a later batch fails. Nothing from the first batch
  // may survive a failed transaction, including metadata or job completion.
  await client.query(
    "ALTER TABLE launch_results ADD CONSTRAINT block_late_result CHECK (result_uuid <> 'batch-256')"
  );
  const path = "uploads/" + job.id + "/process";
  const interrupted = await worker.inject({ method: "POST", url: "/api/v1/" + path });
  assert.equal(interrupted.statusCode, 409);
  assert.equal(interrupted.json().retryable, true);
  const loadResults = () => first.repositories.launchResults.listByLaunch(launch.id);
  const loadObjects = () => first.repositories.artifacts.list({ launchId: launch.id });
  assert.equal((await loadResults()).items.length, 0);
  assert.equal((await loadObjects()).items.length, 0);
  assert.deepEqual((await read()).files, saved.files);
  await client.query("ALTER TABLE launch_results DROP CONSTRAINT block_late_result");
  assert.equal((await call(app, path, "POST")).job.importedResults, count);
  assert.equal((await call(worker, path, "POST")).idempotent, true);
  const results = (await loadResults()).items;
  assert.equal(results.length, count);
  assert.equal(new Set(results.map((result) => result.resultUuid)).size, count);
  assert.equal((await loadObjects()).items.length, count);
  const cleared = await read();
  assert.ok(cleared.cleanup.chunksClearedAt);
  assert.ok(cleared.files.every((file) => !file.chunks.length));
  await verifyBatchClose({ client, app, worker, project, call, first, second, launch, count });
  console.log(
    "Verified 257 PostgreSQL results, part counters, replay, independent clients, concurrent edits and batch rollback"
  );
}

async function verifyBatchClose({
  client,
  app,
  worker,
  project,
  call,
  first,
  second,
  launch,
  count
}) {
  const cases = second.repositories.testCases;
  const now = new Date().toISOString();
  const edited = {
    id: "pg-case-000",
    projectId: project,
    name: "Сохранить 'имя'",
    workflowStatus: "active",
    tags: ["encoded, value", 'a"b', "NULL"],
    customFields: {},
    members: [],
    links: [],
    issues: [],
    testKeys: [],
    relations: [],
    createdAt: now,
    updatedAt: now,
    version: 1,
    editedFields: ["name", "tags"]
  };
  await cases.save(edited);
  const manual = { ...edited, id: "pg-case-001", manual: true };
  await cases.save(manual);
  const foreign = {
    ...edited,
    id: "pg-case-002",
    projectId: randomUUID(),
    name: "Separate project"
  };
  await client.query(
    "INSERT INTO projects(id,key,name,created_at,updated_at) VALUES($1,'OTHER','Other project',now(),now())",
    [foreign.projectId]
  );
  await cases.save(foreign);
  const close = "launches/" + launch.id + "/close";
  const sizes = async () => {
    const {
      rows: [row]
    } = await client.query(
      `SELECT (SELECT count(*)::int FROM test_cases WHERE project_id=$1 AND id LIKE 'pg-case-%') AS cases,
       count(*)::int AS history, count(DISTINCT result_uuid)::int AS unique_results
       FROM test_case_history_versions WHERE project_id=$1 AND launch_id=$2`,
      [project, launch.id]
    );
    return row;
  };
  await client.query(
    "ALTER TABLE test_case_history_versions ADD CONSTRAINT block_late_history CHECK (result_uuid <> 'batch-256')"
  );
  const failed = await app.inject({ method: "POST", url: "/api/v1/" + close, payload: {} });
  assert.ok(failed.statusCode >= 500);
  assert.equal((await cases.findById(project, edited.id)).updatedAt, now);
  assert.equal((await first.repositories.launches.findById(launch.id)).status, "open");
  assert.deepEqual(await sizes(), { cases: 2, history: 0, unique_results: 0 });
  await client.query("ALTER TABLE test_case_history_versions DROP CONSTRAINT block_late_history");
  const edit = {
    ...edited,
    name: "Правка перед повтором",
    updatedAt: new Date(Date.parse(now) + 10).toISOString()
  };
  await cases.save(edit, now);
  // Force a separate writer to insert a previously absent ID between the
  // first reader's lock and its second batch. The real transaction must
  // roll back and retry, even after the database adapter redacts the error.
  const winner = { ...edited, id: "pg-case-253", name: "Concurrent insertion" };
  const transactions = new Map([first, second].map((s) => [s, s.transaction]));
  let inserted = false;
  for (const [store, transaction] of transactions) {
    store.transaction = (work) =>
      transaction(async (repos) => {
        const read = repos.testCases.listForLaunch;
        repos.testCases.listForLaunch = async (...args) => {
          const view = await read(...args);
          if (!inserted && args[2] && args[1].includes(winner.id)) {
            inserted = true;
            await cases.save(winner, null);
          }
          return view;
        };
        return work(repos);
      });
  }
  try {
    await Promise.all(
      [app, worker].map(async (api) => {
        assert.equal((await call(api, close, "POST", {})).status, "closed");
      })
    );
    assert.ok(inserted);
  } finally {
    for (const [store, transaction] of transactions) store.transaction = transaction;
  }
  for (const store of [first, second]) {
    assert.equal(store.testCases.get(edit.id)?.name, edit.name);
    assert.equal(store.testCases.get(edit.id)?.historyVersions.length, 1);
    assert.equal(store.testCases.get(winner.id)?.name, winner.name);
    assert.equal(store.testCases.get(winner.id)?.historyVersions.length, 1);
    assert.equal(store.testCases.has(foreign.id), false);
  }
  assert.deepEqual((await cases.findById(project, edited.id)).tags, edited.tags);
  assert.equal((await cases.findById(project, manual.id)).updatedAt, now);
  assert.equal((await cases.findById(foreign.projectId, foreign.id)).name, foreign.name);
  assert.equal(
    (await first.repositories.testCaseHistory.listByTestCase(foreign.id)).items.length,
    0
  );
  assert.equal(
    (await first.repositories.launchResults.listByLaunch(launch.id)).items.length,
    count
  );
  assert.deepEqual(await sizes(), {
    cases: count - 1,
    history: count - 2,
    unique_results: count - 2
  });
  const saved = await cases.findById(project, edit.id);
  assert.equal(saved.name, edit.name);
  // An insert-only proposal that lost the race cannot replace an existing ID.
  assert.equal(await cases.saveForLaunch([{ ...saved, name: "Wrong name" }], new Set()), false);
  assert.equal((await cases.findById(project, edit.id)).name, edit.name);
}
