import { afterEach, expect, it, vi } from "vitest";
import { readCaseAttachments } from "./attachments.js";
import { TestRailReader } from "./client.js";

const cloud = {
  deployment: "cloud" as const,
  baseUrl: "https://team.testrail.io",
  email: "tester@example.test",
  apiKey: "fictional-rail-key"
};
const server = {
  ...cloud,
  deployment: "server" as const,
  baseUrl: "https://host.example.test/rail"
};
const row = { id: 8, name: "Данные.dat", size: 3 };
const signal = new AbortController().signal;
const uuid = "2ec27be4-812f-4806-9a5d-d39130d1691a";
const dataId = "63c82867-526d-43be-b1a5-9ddfcf581cf5";
const modern = {
  id: uuid,
  filename: row.name,
  size: 3,
  project_id: 7,
  data_id: dataId,
  entity_id: "14",
  entity_type: "case",
  filetype: "dat",
  legacy_id: 81,
  url: "https://outside.invalid/download"
};

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it.each([cloud, server])(
  "reads $deployment binary contents by verified ID, including old and new attachment pages",
  async (connection) => {
    vi.stubEnv("TESTHISTORY_OUTBOUND_HOST_ALLOWLIST", "host.example.test");
    const content = new Uint8Array([0, 0x80, 0xff]);
    const network = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({
          offset: 0,
          size: 0,
          _link: { next: "https://outside.invalid/?offset=1" },
          attachments: [{ ...row, case_id: 14, project_id: 7, result_id: null }]
        })
      )
      .mockResolvedValueOnce(
        Response.json({
          offset: 1,
          size: 2,
          _links: { next: null },
          attachments: [modern, { ...row, id: "8" }]
        })
      )
      .mockResolvedValueOnce(
        new Response(content, { headers: { "content-type": "image/png; charset=utf-8" } })
      )
      .mockResolvedValueOnce(new Response(content));
    vi.stubGlobal("fetch", network);
    const reader = new TestRailReader(connection, signal);
    const files = await readCaseAttachments(
      reader,
      14,
      new Map([
        [dataId, 0],
        ["81", 0],
        ["8", 2]
      ]),
      true,
      7
    );
    expect(files).toEqual([
      {
        sourceId: uuid,
        name: row.name,
        mediaType: "image/png",
        size: 3,
        bytes: Buffer.from(content),
        stepIndex: 0
      },
      {
        sourceId: "8",
        name: row.name,
        mediaType: "application/octet-stream",
        size: 3,
        bytes: Buffer.from(content),
        stepIndex: 2
      }
    ]);
    expect(network.mock.calls.map(([url]) => url)).toEqual(
      [
        "get_attachments_for_case/14",
        "get_attachments_for_case/14&offset=1",
        "get_attachment/" + uuid,
        "get_attachment/8"
      ].map((path) => connection.baseUrl + "/index.php?/api/v2/" + path)
    );
    for (const [, init] of network.mock.calls) {
      expect(init).toMatchObject({ method: "GET", redirect: "manual" });
      expect(new Headers(init.headers).get("authorization")).toBe(
        "Basic " + Buffer.from(cloud.email + ":" + cloud.apiKey).toString("base64")
      );
    }
  }
);

it("keeps unique metadata and stable ordering across generated repeats, reordering and size boundaries", async () => {
  const network = vi.fn();
  vi.stubGlobal("fetch", network);
  const reader = new TestRailReader(cloud, signal);
  for (let count = 0; count <= 11; count++) {
    const records = Array.from({ length: count }, (_, i) => ({
      ...row,
      id: i + 1,
      size: i === 0 ? 1 : ((i * 13 + count) % 491) + 1
    }));
    for (const order of [records, [...records].reverse(), [...records.slice(2), ...records]]) {
      network.mockResolvedValueOnce(Response.json(order));
      const read = readCaseAttachments(reader, 14, new Map(), false);
      if (count > 10) await expect(read).rejects.toMatchObject({ reason: "attachment-limit" });
      else
        expect((await read).map((file) => file.sourceId)).toEqual(
          records.map(({ id }) => String(id)).sort()
        );
    }
  }
  const max = 5 * 1024 * 1024;
  const full = [
    { ...row, size: max, name: "a".repeat(255) },
    { ...row, id: 9, size: max }
  ];
  network.mockResolvedValueOnce(Response.json(full));
  network.mockResolvedValueOnce(Response.json([...full, { ...row, id: 10, size: 1 }]));
  await expect(readCaseAttachments(reader, 14, new Map(), false)).resolves.toHaveLength(2);
  await expect(readCaseAttachments(reader, 14, new Map(), true)).rejects.toMatchObject({
    reason: "attachment-limit"
  });
  expect(network.mock.calls.every(([url]) => url.endsWith("get_attachments_for_case/14"))).toBe(
    true
  );
});

it("leaves ambiguous aliases at case level and refuses unresolved references before downloading", async () => {
  const network = vi.fn().mockImplementation(async () => Response.json([modern]));
  vi.stubGlobal("fetch", network);
  const reader = new TestRailReader(cloud, signal);
  const step = new Map([
    [uuid, 1],
    ["shared-file", 2]
  ]);
  const files = await readCaseAttachments(reader, 14, step, false, 7, new Set(["81", uuid]));
  expect(files[0]).not.toHaveProperty("stepIndex");
  expect(files[0]).not.toHaveProperty("bytes");
  await expect(
    readCaseAttachments(reader, 14, step, true, 7, new Set(["99"]))
  ).rejects.toMatchObject({ reason: "missing-attachment" });
  await expect(readCaseAttachments(reader, 14, new Map([["99", 0]]), true)).rejects.toMatchObject({
    reason: "missing-attachment"
  });
  expect(network).toHaveBeenCalledTimes(3);
});

it("keeps attachments sharing a data ID at case level", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(Response.json([modern, { ...modern, id: "other-id" }]))
  );
  const reader = new TestRailReader(cloud, signal);
  const files = await readCaseAttachments(reader, 14, new Map([[dataId, 0]]), false);
  expect(files).toHaveLength(2);
  for (const file of files) expect(file).not.toHaveProperty("stepIndex");
});

it("rejects unsafe, inconsistent, excessive or unrelated metadata without leaking it or requesting files", async () => {
  const network = vi.fn();
  vi.stubGlobal("fetch", network);
  const reader = new TestRailReader(cloud, signal);
  const invalid = [
    { id: 0 },
    { id: -1 },
    { id: "a&offset=7" },
    { id: "../other" },
    { id: "https://outside.invalid" },
    { case_id: 8 },
    { project_id: 8 },
    { entity_type: "test" },
    { entity_id: "15" },
    { result_id: 88 },
    ...[
      "../file",
      ".",
      "..",
      "  ",
      "x".repeat(256),
      "a\u0000b",
      "\u202ef",
      cloud.email,
      cloud.apiKey
    ].map((name) => ({ name }))
  ];
  for (const patch of invalid) {
    network.mockResolvedValueOnce(Response.json([{ ...row, ...patch }]));
    await expect(readCaseAttachments(reader, 14, new Map(), true, 7)).rejects.toMatchObject({
      message: "invalid-attachment"
    });
  }
  network.mockResolvedValueOnce(Response.json([row, { ...row, name: "other.dat" }]));
  await expect(readCaseAttachments(reader, 14, new Map(), true)).rejects.toMatchObject({
    reason: "invalid-attachment"
  });
  const invalidSizes = [-1, 0, 1.5, 5 * 1024 * 1024 + 1, "3", null];
  for (const size of invalidSizes) {
    network.mockResolvedValueOnce(Response.json([{ ...row, size }]));
    await expect(readCaseAttachments(reader, 14, new Map(), true)).rejects.toMatchObject({
      reason: "attachment-size"
    });
  }
  expect(network).toHaveBeenCalledTimes(invalid.length + invalidSizes.length + 1);
});

it("stops oversized streams immediately, rejects truncation and redirects, and shares the request budget", async () => {
  const cancel = vi.fn();
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(2));
      controller.enqueue(new Uint8Array(2));
    },
    cancel
  });
  const network = vi
    .fn()
    .mockResolvedValueOnce(Response.json([row]))
    .mockResolvedValueOnce(new Response(stream))
    .mockResolvedValueOnce(Response.json([row]))
    .mockResolvedValueOnce(new Response("ab"))
    .mockResolvedValueOnce(Response.json([row]))
    .mockResolvedValueOnce(
      new Response("secret", {
        status: 302,
        headers: { location: "https://outside.invalid" }
      })
    )
    .mockResolvedValueOnce(Response.json([row]));
  vi.stubGlobal("fetch", network);
  const reader = new TestRailReader(cloud, signal, 7);
  for (const reason of ["attachment-size", "attachment-size", "http-302", "request-limit"]) {
    await expect(readCaseAttachments(reader, 14, new Map(), true)).rejects.toMatchObject({
      reason
    });
  }
  expect(cancel).toHaveBeenCalledOnce();
  expect(network).toHaveBeenCalledTimes(7);
});

it("propagates cancellation to the download and never returns a partial file set", async () => {
  const controller = new AbortController();
  const network = vi
    .fn()
    .mockResolvedValueOnce(Response.json([row, { ...row, id: 9 }]))
    .mockImplementationOnce(async (_url: string, init: RequestInit) => {
      controller.abort();
      init.signal!.throwIfAborted();
      return new Response("abc");
    });
  vi.stubGlobal("fetch", network);
  const reader = new TestRailReader(cloud, controller.signal);
  await expect(readCaseAttachments(reader, 14, new Map(), true)).rejects.toMatchObject({
    reason: "deadline"
  });
  expect(network).toHaveBeenCalledTimes(2);
});
