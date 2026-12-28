import { expect, it } from "vitest";
import { drainApiUploadQueue, processApiUploadQueue } from "./workerApiUploadQueue.js";

const baseUrl = "http://worker.test";
const queuePath = "/api/v1/uploads/jobs";

it("releases unused bodies before polling again without replaying an accepted upload", async () => {
  // All success/failure sequences of three jobs, both API versions and a failing transport.
  for (const legacy of [false, true]) {
    for (const cancelFails of [false, true]) {
      for (let mask = 0; mask < 8; mask++) {
        const ids = ["one", "two", "three"];
        const items = ids.map((id) => ({
          job: { id, status: legacy ? "queued" : "processing" },
          ...(legacy ? {} : { claim: { token: id } }),
          source: { mode: "chunked-session", payloadAvailable: true },
          links: { process: "/api/v1/uploads/" + id + "/process" }
        }));
        const calls: string[] = [];
        const discarded: string[] = [];
        const responses: Response[] = [];
        const succeeded = ids.filter((_, n) => mask & (1 << n));
        const discardable = (id: string, status: number) =>
          new Response(
            new ReadableStream({
              cancel() {
                discarded.push(id);
                if (cancelFails) throw new Error("transport closed");
              }
            }),
            { status }
          );
        const result = await processApiUploadQueue({
          baseUrl,
          fetch: async (input) => {
            expect(responses.at(-1)?.bodyUsed ?? true).toBe(true);
            const path = new URL(input).pathname;
            calls.push(path);
            const item = items.find((entry) => entry.links.process === path);
            const response =
              path === queuePath + "/claim" && legacy
                ? discardable("legacy", 404)
                : !item
                  ? Response.json({ items })
                  : succeeded.includes(item.job.id)
                    ? discardable(item.job.id, 200)
                    : new Response("capacity", { status: 409 });
            responses.push(response);
            return response;
          }
        });
        expect(calls).toEqual([
          queuePath + "/claim",
          ...(legacy ? [queuePath] : []),
          ...items.map((item) => item.links.process)
        ]);
        expect(discarded).toEqual([...(legacy ? ["legacy"] : []), ...succeeded]);
        expect(responses.every((response) => response.bodyUsed)).toBe(true);
        expect(result.processedJobs).toBe(succeeded.length);
        expect(result.failedJobs).toBe(ids.length - succeeded.length);
        expect(result.errors).toEqual(
          ids
            .filter((id) => !succeeded.includes(id))
            .map((jobId) => ({
              jobId,
              status: 409,
              message: "capacity"
            }))
        );
      }
    }
  }
});

it("supports bodyless legacy clients and HTTP 204 responses", async () => {
  const item = {
    job: { id: "job", status: "queued" },
    source: { mode: "chunked-session", payloadAvailable: true },
    links: { process: "/api/v1/uploads/job/process" }
  };
  for (const response of [
    { ok: true, status: 200, json: async () => ({}), text: async () => "" },
    new Response(null, { status: 204 })
  ]) {
    const result = await processApiUploadQueue({
      baseUrl,
      fetch: async (input) =>
        new URL(input).pathname.endsWith("/claim") ? Response.json({ items: [item] }) : response
    });
    expect(result).toMatchObject({ status: "processed", processedJobs: 1, failedJobs: 0 });
  }
});

it("leases sequentially up to both bounds and releases a failed poll before the next cycle", async () => {
  for (const limit of [1, 3, 7])
    for (const maxJobs of [1, 2, 6])
      for (const fail of [0, 1, 3]) {
        let active = false,
          issued = 0;
        const result = await drainApiUploadQueue({
          baseUrl,
          limit,
          maxJobs,
          fetch: async (input, init) => {
            expect(init?.signal).toBeInstanceOf(AbortSignal);
            if (new URL(input).pathname === queuePath + "/claim") {
              expect(active).toBe(false);
              expect(JSON.parse(String(init?.body)).limit).toBe(1);
              active = true;
              const id = String(++issued);
              return Response.json({
                items: [
                  {
                    job: { id, status: "processing" },
                    claim: { token: id },
                    source: { mode: "chunked-session", payloadAvailable: true },
                    links: { process: "/api/v1/uploads/" + id + "/process" }
                  }
                ]
              });
            }
            expect(active).toBe(true);
            active = false;
            expect(JSON.parse(String(init?.body)).claimToken).toBe(String(issued));
            return new Response(null, { status: fail === issued ? 503 : 204 });
          }
        });
        const count = Math.min(limit, maxJobs, fail || Infinity);
        expect(active).toBe(false);
        expect(result).toMatchObject({
          polledJobs: count,
          failedJobs: Number(count === fail),
          processedJobs: count - Number(count === fail)
        });
      }
});
