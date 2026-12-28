import type { ArtifactStorageKey } from "@testhistory/artifacts";
import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  GetObjectCommand,
  UploadPartCommand,
  type S3Client
} from "@aws-sdk/client-s3";
import { Readable } from "node:stream";
import { expect, it } from "vitest";
import { createS3ArtifactObjectStore } from "./s3ArtifactObjectStore.js";
import { multipartCleanupStats } from "./s3Multipart.js";

const key = "launch/video.mp4" as ArtifactStorageKey;
const part = 8 * 1024 ** 2;
const provider = (send: (command: object) => Promise<unknown>) =>
  createS3ArtifactObjectStore({
    bucket: "evidence",
    client: { send } as Pick<S3Client, "send">
  });

it("uploads consecutive multipart slices, aborting every created upload on error", async () => {
  for (const fault of ["none", "create", "short", "long", "send", "receipt", "complete"]) {
    const events: string[] = [];
    const data = Buffer.alloc(part + 11, 7);
    data[part] = 19;
    const store = provider(async (cmd) => {
      if (cmd instanceof CreateMultipartUploadCommand) {
        events.push("create");
        return fault === "create" ? {} : { UploadId: "stage" };
      }
      if (cmd instanceof UploadPartCommand) {
        const index = cmd.input.PartNumber!;
        events.push("part" + index);
        if (fault === "send") throw new Error("storage");
        expect(
          (cmd.input.Body as Buffer).equals(data.subarray((index - 1) * part, index * part))
        ).toBe(true);
        return fault === "receipt" ? {} : { ETag: "part" + index };
      }
      if (cmd instanceof CompleteMultipartUploadCommand) {
        events.push("complete");
        expect(cmd.input.MultipartUpload?.Parts?.map((p) => p.ETag)).toEqual(["part1", "part2"]);
        if (fault === "complete") throw new Error("storage");
        return {};
      }
      if (cmd instanceof AbortMultipartUploadCommand) events.push("abort");
      return {};
    });
    const body = Readable.from([data.subarray(0, 719), data.subarray(719)]);
    const length = data.length + (fault === "short" ? 1 : fault === "long" ? -1 : 0);
    const task = store.putObjectStream!({
      key,
      body,
      originalBytes: length,
      storedBytes: length,
      sha256: "digest",
      compression: "none"
    });
    if (fault === "none") {
      await expect(task).resolves.toMatchObject({ storedBytes: length });
      expect(events).toEqual(["create", "part1", "part2", "complete"]);
    } else {
      await expect(task).rejects.toThrow();
      expect(events.at(-1)).toBe(fault === "create" ? "create" : "abort");
    }
    expect(body.destroyed).toBe(true);
  }
});

it("only retries a transient cancellation for the original upload and keeps the first error", async () => {
  const conditions = [
    { code: "ECONNRESET" },
    { code: "EPIPE" },
    { name: "TimeoutError" },
    { code: "ETIMEDOUT" },
    { code: "ECONNREFUSED" },
    { code: "EAI_AGAIN" },
    ...[408, 429, 500, 502, 503, 504].map((httpStatusCode) => ({ $metadata: { httpStatusCode } }))
  ];
  const rejected = [
    { name: "AccessDenied", $metadata: { httpStatusCode: 403 } },
    { code: "ECONNRESET", $metadata: { httpStatusCode: 400 } },
    { name: "NoSuchBucket", $metadata: { httpStatusCode: 404 } },
    new Error("unexpected"),
    null
  ];
  const alreadyGone = { name: "NoSuchUpload", $metadata: { httpStatusCode: 404 } };
  const success = Symbol("success");
  for (const first of [...conditions, ...rejected, alreadyGone, success]) {
    for (const second of [conditions[0], rejected[0], success, alreadyGone]) {
      const attempts: unknown[] = [];
      let completed = 0;
      const failure = Object.assign(new Error("collision"), { $metadata: { httpStatusCode: 412 } });
      const store = provider(async (cmd) => {
        if (cmd instanceof CreateMultipartUploadCommand) return { UploadId: "stage" };
        if (cmd instanceof UploadPartCommand) return { ETag: "part" };
        if (cmd instanceof CompleteMultipartUploadCommand) {
          completed++;
          throw failure;
        }
        if (!(cmd instanceof AbortMultipartUploadCommand)) throw Error("Unexpected operation");
        attempts.push(cmd.input);
        const outcome = attempts.length === 1 ? first : second;
        if (outcome !== success) throw outcome;
        return {};
      });
      const body = Readable.from([Buffer.from([1])]);
      const before = multipartCleanupStats();
      await expect(
        store.putObjectStream!({
          key,
          body,
          originalBytes: 1,
          storedBytes: 1,
          sha256: "digest",
          compression: "none"
        })
      ).rejects.toBe(failure);
      const retry = conditions.some((c) => c === first);
      const last = retry ? second : first;
      expect(attempts).toEqual(
        Array(retry ? 2 : 1).fill({ Bucket: "evidence", Key: key, UploadId: "stage" })
      );
      expect(completed).toBe(1);
      expect(body.destroyed).toBe(true);
      expect(multipartCleanupStats()).toEqual({
        retried: before.retried + Number(retry),
        unconfirmed: before.unconfirmed + Number(last !== success && last !== alreadyGone)
      });
    }
  }
});

it("reads exactly the requested S3 range and destroys inconsistent responses", async () => {
  for (const bad of [false, true]) {
    const body = Readable.from([Buffer.from("345")]);
    const store = provider(async (cmd) => {
      expect(cmd).toBeInstanceOf(GetObjectCommand);
      expect((cmd as GetObjectCommand).input.Range).toBe("bytes=3-5");
      return {
        Body: body,
        ContentLength: 3,
        ContentRange: bad ? "bytes 2-4/10" : "bytes 3-5/10",
        Metadata: { originalbytes: "10", storedbytes: "10", sha256: "digest", compression: "none" }
      };
    });
    const read = store.openObjectStream!(key, { start: 3, end: 5 });
    if (bad) await expect(read).rejects.toThrow("range");
    else {
      const stream = await read;
      expect(stream?.storedBytes).toBe(10);
      expect(Buffer.concat(await stream!.body.toArray()).toString()).toBe("345");
    }
    expect(body.destroyed).toBe(true);
  }
});
