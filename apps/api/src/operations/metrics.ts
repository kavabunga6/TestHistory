import type { FastifyInstance } from "fastify";
import { stat, statfs } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname } from "node:path";
import { monitorEventLoopDelay, performance } from "node:perf_hooks";
import type { AppStore } from "../store.js";
import { readUploadCapacity } from "../uploadCapacity.js";
import { multipartCleanupStats } from "../s3Multipart.js";
import { incomingStats, chunkRoute, jsonRoute } from "../uploadIngress.js";

export function requestTimings() {
  const ring = new Float64Array(256);
  let count = 0,
    errors = 0;
  return {
    add(elapsed: number, status: number) {
      if (!Number.isFinite(elapsed) || elapsed < 0) return;
      if (status >= 400) errors++;
      ring[count++ % ring.length] = elapsed;
    },
    read() {
      const sorted = ring.slice(0, Math.min(count, ring.length)).sort();
      const p95 = sorted[Math.ceil(sorted.length * 0.95) - 1] ?? 0;
      return { count, errors, sampleSize: sorted.length, p95Ms: Math.round(p95 * 100) / 100 };
    }
  };
}

function queueSummary(store: AppStore) {
  let queued = 0,
    processing = 0,
    failed = 0,
    partial = 0,
    oldest = Infinity,
    open = 0,
    receivedBytes = 0;
  for (const item of store.uploadJobs.values()) {
    switch (item.status) {
      case "queued": {
        queued++;
        const at = Date.parse(item.createdAt);
        if (Number.isFinite(at)) oldest = Math.min(oldest, at);
        break;
      }
      case "processing":
        processing++;
        break;
      case "failed":
        failed++;
        break;
      case "completed_with_errors":
        partial++;
        break;
    }
  }
  for (const session of store.uploadSessions.values()) {
    if (session.status === "open" || session.status === "completing") {
      open++;
      receivedBytes += session.receivedBytes;
    }
  }
  return {
    open,
    receivedBytes,
    queued,
    processing,
    failed,
    partial,
    oldestSeconds: Math.max(0, Math.floor((Date.now() - oldest) / 1000))
  };
}

async function volume(path: string | undefined) {
  if (!path) return null;
  try {
    const space = await statfs(path);
    return { availableBytes: space.bavail * space.bsize, totalBytes: space.blocks * space.bsize };
  } catch {
    return null;
  }
}

export function registerServerMetrics(app: FastifyInstance, store: AppStore) {
  const timings = {
    receive: requestTimings(),
    commit: requestTimings(),
    process: requestTimings(),
    download: requestTimings()
  };
  const lag = monitorEventLoopDelay({ resolution: 20 });
  let previous = process.cpuUsage();
  let time = performance.now();
  let cpuPercent = 0,
    lagP95Ms = 0;
  function sample() {
    const now = performance.now();
    const used = process.cpuUsage();
    const elapsed = now - time;
    if (elapsed < 1) return;
    const micros = used.user + used.system - previous.user - previous.system;
    cpuPercent = Math.max(0, Math.round(micros / elapsed) / 10);
    time = now;
    previous = used;
    lagP95Ms = lag.count > 0 ? Math.round(lag.percentile(95) / 10000) / 100 : 0;
    lag.reset();
  }
  let timer: NodeJS.Timeout | undefined;
  app.addHook("onReady", async () => {
    lag.enable();
    timer = setInterval(sample, 5000);
    timer.unref();
  });
  app.addHook("onClose", async () => {
    clearInterval(timer);
    lag.disable();
  });
  app.addHook("onResponse", (request, reply, done) => {
    const route = request.routeOptions.url;
    const stage =
      route === chunkRoute || route === jsonRoute
        ? "receive"
        : route === "/api/v1/uploads/:uploadId/complete"
          ? "commit"
          : route === "/api/v1/uploads/:uploadId/process"
            ? "process"
            : (route === "/api/v1/artifacts/:artifactId/content" ||
                  route === "/api/v1/artifacts/:artifactId/playback") &&
                request.method === "GET"
              ? "download"
              : undefined;
    if (stage) timings[stage].add(reply.elapsedTime, reply.statusCode);
    done();
  });

  return async () => {
    const file = store.persistenceFile;
    const [health, snapshotBytes, storage, spool, backups] = await Promise.all([
      store.health().catch(() => ({ writable: false, migrated: false })),
      file
        ? stat(file)
            .then((info) => info.size)
            .catch(() => null)
        : null,
      volume(
        file
          ? dirname(file)
          : store.driver === "postgres" && !process.env.S3_BUCKET
            ? process.env.TESTHISTORY_ARTIFACT_DIR || ".testhistory/postgres.objects"
            : undefined
      ),
      volume(process.env.TESTHISTORY_UPLOAD_SPOOL_DIR?.trim() || tmpdir()),
      volume(process.env.TESTHISTORY_BACKUP_DIR?.trim())
    ]);
    const memory = process.memoryUsage();
    return {
      sampledAt: new Date().toISOString(),
      persistence: {
        driver: store.driver,
        writable: health.writable,
        migrated: health.migrated,
        lastWriteFailureAt: store.lastWriteFailureAt?.() ?? null,
        snapshotBytes,
        multipartCleanup: multipartCleanupStats(),
        storage,
        spool
      },
      runtime: {
        uptimeSeconds: Math.floor(process.uptime()),
        cpuPercent,
        lagP95Ms,
        rssBytes: memory.rss,
        heapBytes: memory.heapUsed,
        externalBytes: memory.external,
        arrayBuffersBytes: memory.arrayBuffers
      },
      backupStorage: backups,
      uploads: { ...readUploadCapacity(store), ...incomingStats(store), ...queueSummary(store) },
      timings: {
        receive: timings.receive.read(),
        commit: timings.commit.read(),
        process: timings.process.read(),
        download: timings.download.read()
      }
    };
  };
}
