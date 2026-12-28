import { expect, it } from "vitest";
import {
  prepareArtifact,
  prepareArtifactForUpload,
  restoreArtifactPayload
} from "./artifactPreparation.js";

it("keeps compressed bytes, metadata and identity compatible across generated payloads and thresholds", async () => {
  let seed = 910;
  const now = new Date("2026-10-10T00:00:00.000Z");
  for (const length of [1, 1023, 1024, 1025, 65535, 65536, 65537, 220003]) {
    for (const path of ["result.json", "process.log", "evidence.mp4", "failed.png"]) {
      const bytes = Buffer.alloc(length, 64);
      if (path === "process.log") {
        for (let i = 0; i < length; i++) {
          seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
          bytes[i] = seed >>> 24;
        }
      }
      const input = { launchId: "compression", path, content: bytes, now };
      const sync = prepareArtifact(input);
      const asyncResult = await prepareArtifactForUpload(input);
      expect(JSON.stringify(asyncResult)).toEqual(JSON.stringify(sync));
      expect(asyncResult.payload.equals(sync.payload)).toBe(true);
      expect(restoreArtifactPayload(asyncResult).equals(bytes)).toBe(true);
      expect(asyncResult.storedBytes).toBeLessThanOrEqual(length);
      expect(asyncResult.compression).toBe(
        path === "result.json" && length >= 1024 ? "gzip" : "none"
      );
    }
  }
});

it("limits gzip expansion to the recorded byte count", async () => {
  const artifact = await prepareArtifactForUpload({
    launchId: "compression",
    path: "application.log",
    content: "hello".repeat(20000)
  });
  expect(artifact.compression).toBe("gzip");
  expect(() => restoreArtifactPayload({ ...artifact, originalBytes: 100 })).toThrow();
});
