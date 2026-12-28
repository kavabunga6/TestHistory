// An explicit test connection is required. Only operate on fresh, uniquely named schemas.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { setTimeout as delay } from "node:timers/promises";
import { join } from "node:path";
import pg from "pg";
import { verifyPostgresUploads } from "./postgres-upload-checks.mjs";
import { getProjectAccessSettings } from "../apps/api/dist/routes/projectSettings.js";
import { createApiApp } from "../apps/api/dist/app.js";
import { createPostgresAppStore } from "../apps/api/dist/postgresAppStore.js";
import { createFileArtifactObjectStore } from "../apps/api/dist/artifactObjectStore.js";
import { schemaMigrations } from "../apps/api/dist/persistence/migrations.js";
import { resolvePostgresPersistenceConfig } from "../apps/api/dist/persistence/postgres.js";
import { createBackupService } from "../apps/api/dist/operations/backupService.js";
import { createBackupKey } from "../apps/api/dist/operations/backupArchive.js";
import {
  createEncryptedBackup,
  restoreEncryptedBackup,
  verifyEncryptedBackup
} from "../apps/api/dist/operations/encryptedBackup.js";

const connectionString = process.env.TESTHISTORY_TEST_POSTGRES_URL;
assert.ok(connectionString, "An isolated TESTHISTORY_TEST_POSTGRES_URL is required");
const source = "th_ci_" + randomUUID().replaceAll("-", "");
const destination = source + "_restore";
const config = resolvePostgresPersistenceConfig({
  TESTHISTORY_DATABASE_URL: connectionString,
  TESTHISTORY_DATABASE_SCHEMA: source
});
const client = new pg.Client({
  connectionString,
  connectionTimeoutMillis: 10000,
  query_timeout: 60000
});
const scratch = await mkdtemp(join(tmpdir(), "th-pg-drill-"));
const databaseSchemas = [];
for (const key of Object.keys(process.env)) {
  if (/^(?:TESTHISTORY_|UPLOAD_|ARTIFACT_|DATABASE_URL$|S3_)/.test(key)) delete process.env[key];
}
process.env.NODE_ENV = "test";
const launchKey = randomUUID(),
  sessionKey = randomUUID();
const original = JSON.stringify({
  name: "Example",
  uuid: "pg-test",
  status: "passed",
  start: 100,
  stop: 200,
  attachments: [{ name: "log", type: "text/plain", source: "trace-attachment.log" }]
});
const log = "Sample line\n".repeat(9000);
const parts = [
  ["pg-result.json", original],
  ["trace-attachment.log", log]
];
async function verifyReplicas(schema, objectRoot, project) {
  const open = () =>
    createPostgresAppStore({ ...config, schema }, { TESTHISTORY_ARTIFACT_DIR: objectRoot });
  const first = await open();
  const app = await createApiApp(first);
  app.log.level = "silent";
  let worker;
  const call = async (api, path, method = "GET", payload, session) => {
    const response = await api.inject({
      method,
      url: "/api/v1/" + path,
      ...(session ? { headers: { authorization: "Bearer " + session } } : {}),
      ...(payload ? { payload } : {})
    });
    assert.ok(
      response.statusCode >= 200 && response.statusCode < 300,
      path + " returned " + response.statusCode
    );
    return response.json();
  };
  try {
    const second = await open();
    worker = await createApiApp(second);
    worker.log.level = "silent";
    const launch = await call(app, "projects/" + project + "/launches", "POST", {
      name: "Separate workers"
    });
    assert.equal(second.launches.has(launch.id), false);
    const file = "replica-result.json";
    const session = await call(app, "launches/" + launch.id + "/uploads/chunked", "POST", {
      path: file,
      totalChunks: 1
    });
    const url = "uploads/" + session.id;
    assert.equal(
      (await second.repositories.uploadJobs.recentByProject(project, 250)).sessions[0].id,
      session.id
    );
    // The second API was started before this launch, session and job existed.
    const status = await call(worker, url + "/status");
    assert.equal(status.status, "open");
    await call(app, url + "/chunks/0", "PUT", {
      path: file,
      content: JSON.stringify({ name: "replica", uuid: "pg-replica", status: "passed" })
    });
    const { job } = await call(app, url + "/complete", "POST");
    const resource = "uploads/" + job.id;
    const claim = await call(worker, "uploads/jobs/claim", "POST", {
      workerId: "pg-worker",
      limit: 1
    });
    assert.equal(claim.items[0].job.id, job.id);
    assert.equal((await call(app, resource + "/status")).status, "processing");
    assert.equal(
      (
        await call(worker, resource + "/process", "POST", {
          claimToken: claim.items[0].claim.token
        })
      ).job.importedResults,
      1
    );
    const view = await first.repositories.uploadJobs.recentByProject(project, 250);
    assert.equal(view.jobs.find((item) => item.id === job.id).status, "completed");
    assert.equal(
      view.sessions.some((item) => item.id === session.id),
      false
    );
    assert.deepEqual(await first.repositories.uploadJobs.recentByProject(randomUUID(), 1), {
      jobs: [],
      sessions: []
    });
    assert.equal((await call(app, resource + "/status")).status, "completed");
    assert.equal(first.launches.get(launch.id).results.length, 1);
    assert.equal((await call(app, url + "/status")).job.status, "completed");
    assert.equal((await call(app, resource + "/process", "POST")).idempotent, true);
    await verifyPostgresUploads({ client, app, worker, project, call, first, second });
    const saved = await first.repositories.projects.findById(project);
    const settings = getProjectAccessSettings(saved, saved.createdAt);
    settings.notificationIntegrations = [
      {
        id: "pg-subscription",
        name: "PG",
        provider: "generic",
        enabled: true,
        endpointUrl: "https://example.invalid",
        events: ["launch.closed"]
      }
    ];
    await first.repositories.projects.save({ ...saved, accessSettings: settings });
    // A close must roll back if its notification cannot be queued.
    const closePath = "launches/" + launch.id + "/close";
    await client.query(
      "ALTER TABLE integration_deliveries ADD CONSTRAINT block_notice CHECK (integration_id <> 'pg-subscription')"
    );
    const failed = await app.inject({ url: "/api/v1/" + closePath, method: "POST", payload: {} });
    assert.ok(failed.statusCode >= 500);
    assert.equal((await first.repositories.launches.findById(launch.id)).status, "open");
    assert.equal(
      (await first.repositories.integrationDeliveries.listByProject(project)).items.length,
      0
    );
    await client.query("ALTER TABLE integration_deliveries DROP CONSTRAINT block_notice");
    for (let i = 0; i < 2; i++)
      assert.equal((await call(app, closePath, "POST", {})).status, "closed");
    assert.equal(
      (await first.repositories.integrationDeliveries.listByProject(project)).items.length,
      1
    );
    assert.equal(first.launches.get(launch.id).results.length, 1);
  } finally {
    try {
      await worker?.close();
    } finally {
      await app.close();
    }
  }
}

async function sessionIn(schema, objectRoot, projectId, previous) {
  const store = await createPostgresAppStore(
    { ...config, schema },
    { TESTHISTORY_ARTIFACT_DIR: objectRoot }
  );
  const app = await createApiApp(store);
  app.log.level = "silent";
  async function request(url, payload, key, method = "POST") {
    const response = await app.inject({
      method,
      url: "/api/v1/" + url,
      ...(key ? { headers: { "idempotency-key": key } } : {}),
      ...(payload ? { payload } : {})
    });
    assert.ok(
      response.statusCode >= 200 && response.statusCode < 300,
      url + " HTTP " + response.statusCode
    );
    return response.json();
  }
  try {
    const open = () =>
      request(
        "projects/" + projectId + "/launches",
        { name: "Test backup", branch: "test", buildNumber: "1" },
        launchKey
      );
    const launch = await open();
    const start = () =>
      request(
        "launches/" + launch.id + "/uploads/chunked",
        {
          files: parts.map(([path, text]) => ({
            path,
            totalChunks: 1,
            totalBytes: Buffer.byteLength(text)
          }))
        },
        sessionKey
      );
    const session = await start();
    const base = "uploads/" + session.id;
    const upload = ([path, content]) => request(base + "/chunks/0", { path, content }, null, "PUT");
    if (!previous) {
      await upload(parts[1]);
      return { id: session.id, launchId: launch.id };
    }
    assert.equal(launch.id, previous.launchId);
    assert.equal(session.id, previous.id);
    assert.equal(store.uploadSessions.get(session.id).receivedChunks, 1);
    await upload(parts[1]);
    await upload(parts[0]);
    const accepted = await request(base + "/complete");
    const id = accepted.job.id;
    const replay = await app.inject({ method: "POST", url: "/api/v1/" + base + "/complete" });
    assert.equal(replay.statusCode, 409);
    assert.equal(replay.json().session.completedJobId, id);
    for (let i = 0; i < 2; i++)
      assert.equal((await request("uploads/" + id + "/process")).job.importedResults, 1);
    const stored = [...store.artifacts.values()].find((item) => item.path === parts[1][0]);
    assert.ok(stored);
    assert.equal(stored.originalBytes, log.length);
    assert.equal(stored.compression, "gzip");
    const policy = {
      method: "PATCH",
      url: "/api/v1/projects/" + projectId + "/settings/artifacts",
      payload: { expectedVersion: 0, cleanupGraceDays: 0, compressRetainedTextArtifacts: false }
    };
    assert.equal((await app.inject(policy)).statusCode, 403);
    const changed = await app.inject({
      ...policy,
      headers: {
        "x-testhistory-actor-id": "project-owner",
        "x-testhistory-project-scope": projectId,
        "x-testhistory-scopes": "settings:read settings:write"
      }
    });
    assert.equal(changed.statusCode, 200);
    assert.equal(changed.json().effectivePolicy.compressText, false);
    assert.equal(changed.json().effectivePolicy.cleanupGraceDays, 0);
    const again = await request("launches/" + launch.id + "/results/json", {
      files: [{ path: stored.path, content: log }]
    });
    assert.equal(again.artifacts[0].id, stored.id);
    assert.equal(again.artifacts[0].compressionMetadata.algorithm, "gzip");
    const matching = await store.repositories.artifacts.list({
      launchId: launch.id,
      ids: [stored.id]
    });
    assert.equal(matching.items.length, 1);
    assert.equal(matching.items[0].compression, "gzip");
    assert.equal(matching.items[0].expiresAt, stored.expiresAt);
    assert.equal((await store.repositories.artifacts.list({ ids: [] })).items.length, 0);
    assert.equal(store.launches.get(launch.id).results.length, 1);
    assert.equal((await request("launches/" + launch.id + "/close", {})).status, "closed");
    assert.equal((await open()).id, launch.id);
    return { artifactId: stored.id, key: stored.storageKey };
  } finally {
    await app.close();
  }
}
try {
  await client.connect();
  await client.query("CREATE SCHEMA " + source);
  databaseSchemas.push(source);
  await client.query("SET search_path TO " + source);
  for (const item of schemaMigrations) {
    await client.query(item.sql);
    await client.query(
      "INSERT INTO schema_migrations(id,phase,description,checksum) VALUES($1,$2,$3,$4)",
      [item.id, item.phase, item.description, item.checksum]
    );
  }
  const project = randomUUID();
  await client.query(
    "INSERT INTO projects(id,key,name,created_at,updated_at) VALUES($1,'FIXTURE','Мой проект',now(),now())",
    [project]
  );
  if (process.argv.includes("--measure-uploads")) {
    const { profilePostgresUploads } = await import("./profile-postgres-uploads.mjs");
    await profilePostgresUploads(config, join(scratch, "profile"), project);
  } else {
    await verifyRecovery(project);
  }
} finally {
  try {
    for (const name of databaseSchemas.reverse()) {
      assert.match(name, /^th_ci_[a-f0-9]{32}(_restore)?$/);
      await client.query("DROP SCHEMA " + name + " CASCADE");
    }
  } finally {
    await client.end();
    await rm(scratch, { recursive: true, force: true });
  }
}

async function verifyScheduler(objectRoot, keyFile) {
  const volume = join(scratch, "scheduler");
  await mkdir(volume);
  const env = {
    TESTHISTORY_DATABASE_URL: connectionString,
    TESTHISTORY_DATABASE_SCHEMA: source,
    TESTHISTORY_ARTIFACT_DIR: objectRoot,
    TESTHISTORY_BACKUP_DIR: volume,
    TESTHISTORY_BACKUP_KEY_FILE: keyFile,
    TESTHISTORY_BACKUP_INTERVAL_MINUTES: "60"
  };
  const schemas = async () =>
    (
      await client.query(
        "SELECT nspname FROM pg_namespace WHERE nspname ~ '^th_verify_' ORDER BY nspname"
      )
    ).rows;
  const before = await schemas();
  const store = await createPostgresAppStore(config, env);
  let service = createBackupService(store, env);
  try {
    await service.initialize();
    assert.equal(service.status().configured, true);
    // An empty volume with an environment interval is immediately due.
    await delay(1100);
    await service.settled();
    const { last, schedule } = service.status();
    assert.equal(last?.driver, "postgres");
    assert.equal(last.objects, 1);
    const timing = { kind: "daily", time: "03:00", timeZone: "UTC" };
    assert.equal(
      await service.updateSchedule({ ...schedule, timing, retentionDays: 14 }, () => true),
      "saved"
    );
    const saved = service.status().schedule;
    await service.close();
    service = createBackupService(store, env);
    await service.initialize();
    assert.deepEqual(service.status().schedule, saved);
    assert.deepEqual(service.status().last, last);
    assert.equal(service.startDrill(), true);
    await service.settled();
    assert.equal(service.status().drill?.status, "passed");
    const signal = AbortSignal.timeout(30000);
    const id = service.status().lastId;
    assert.equal(service.start(), true);
    await service.settled();
    const page = await service.list(0, 5, signal);
    assert.deepEqual(
      page.items.map((row) => row.kind),
      ["manual", "scheduled"]
    );
    assert.equal(page.items[1].id, id);
    assert.equal(await service.checkSelected(id, () => true), "started");
    await service.settled();
    assert.equal(service.status().drill, undefined);
    assert.equal((await service.list(0, 5, signal)).items[1].drill.status, "passed");
    const prepared = await service.download(id, () => true, signal);
    const download = prepared.open(() => true, signal);
    let bytes = 0;
    for await (const chunk of download.stream) bytes += chunk.length;
    assert.ok(bytes > last.snapshotBytes + last.storedBytes);
    assert.equal(bytes, download.size);
    assert.equal(await service.remove(id, () => true), "removed");
    assert.equal((await service.list(0, 5, signal)).total, 1);
    assert.equal(service.status().lastId, page.items[0].id);
    assert.deepEqual(await schemas(), before);
  } finally {
    await service.close();
    await store.closePersistence();
  }
}

async function verifyRecovery(project) {
  const binary = Buffer.from([0, 1, 7, 10, 13, 92, 127, 255]);
  await client.query(
    "INSERT INTO testrail_assets(project_id,id,source_id,kind,item,content) VALUES($1,'fake-file-7','fake','file',$2,$3)",
    [project, JSON.stringify({ sourceId: "fake", kind: "file", sourceKey: "7" }), binary]
  );
  const revision =
    "INSERT INTO case_revisions(id,project_id,case_id,info,snapshot) VALUES($1,$2,'test','{}','{\"large\":9876543210123456789}') RETURNING seq::text";
  await client.query(revision, ["one", project]);
  const keyFile = join(scratch, "key");
  await createBackupKey(keyFile);
  const objectRoot = join(scratch, "blobs");
  const options = {
    path: join(scratch, "archive"),
    keyFile,
    postgres: config,
    source: { driver: "postgres", config, objectRoot },
    objects: createFileArtifactObjectStore(objectRoot)
  };
  const before = await sessionIn(source, objectRoot, project);
  await verifyScheduler(objectRoot, keyFile);
  const summary = await createEncryptedBackup(options);
  assert.equal(summary.objects, 1);
  assert.equal(summary.driver, "postgres");
  assert.deepEqual((await verifyEncryptedBackup(options)).summary, summary);
  const dest = join(scratch, "check");
  await assert.rejects(restoreEncryptedBackup(options, dest, source));
  await restoreEncryptedBackup(options, dest, destination);
  databaseSchemas.push(destination);
  await client.query("SET search_path TO " + destination);
  assert.equal((await client.query("SELECT name FROM projects")).rows[0].name, "Мой проект");
  assert.deepEqual(
    Buffer.from((await client.query("SELECT content FROM testrail_assets")).rows[0].content),
    binary
  );
  assert.equal(
    (await client.query("SELECT snapshot->>'large' AS n FROM case_revisions")).rows[0].n,
    "9876543210123456789"
  );
  assert.equal((await client.query(revision, ["two", project])).rows[0].seq, "2");
  const restoredObjects = join(dest, "objects");
  const imported = await sessionIn(destination, restoredObjects, project, before);
  const after = {
    ...options,
    path: join(scratch, "post-import"),
    objects: createFileArtifactObjectStore(restoredObjects),
    source: {
      ...options.source,
      config: { ...config, schema: destination },
      objectRoot: restoredObjects
    }
  };
  const finished = await createEncryptedBackup(after);
  assert.ok(finished.objects >= 2);
  assert.ok((await verifyEncryptedBackup(after)).refs.has(imported.key));
  await assert.rejects(restoreEncryptedBackup(options, join(scratch, "other"), destination));
  await writeFile(join(options.path, "table-projects.thb"), "tampered");
  await assert.rejects(verifyEncryptedBackup(options));
  assert.equal(
    (await client.query("SELECT count(*)::text AS count FROM case_revisions")).rows[0].count,
    "2"
  );
  await verifyReplicas(destination, restoredObjects, project);
  assert.ok(!(await readdir(scratch)).includes("other"));
  console.log(
    "PostgreSQL recovery verified with " +
      schemaMigrations.length +
      " migrations, scheduled backups, restore tests, dual API claims, atomic notifications, resumed uploads, stored objects, binary data, bigint, constraints, sequences, rollback and tamper rejection"
  );
}
