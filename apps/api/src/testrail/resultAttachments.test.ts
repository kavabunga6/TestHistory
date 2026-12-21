import type { ManualResult } from "@testhistory/domain";
import { afterEach, expect, it, vi } from "vitest";
import { TestRailReader, type Row } from "./client.js";
import { readResultAttachments } from "./resultAttachments.js";

const cloud = {
  deployment: "cloud" as const,
  baseUrl: "https://team.testrail.io",
  email: "tester@example.test",
  apiKey: "fictional-reader-key"
};
const server = {
  ...cloud,
  deployment: "server" as const,
  baseUrl: "https://host.example.test/tools"
};
const maxBytes = 2 * 1024 * 1024;
const file = {
  id: 81,
  name: "evidence.txt",
  size: 9,
  project_id: 7,
  case_id: 4,
  test_id: 42,
  run_id: 3,
  result_id: 9
};
const uuid = "87a9f171-4f25-4533-908e-3ab5c5b10a33";
const dataId = "28a9d576-276a-484d-a722-37564376656d";
const modern = {
  id: uuid,
  filename: "photo.png",
  size: 17,
  project_id: 7,
  entity_type: "result",
  entity_id: "8",
  data_id: dataId,
  legacy_id: 0
};
function attempt(resultId: number, testId = 42): ManualResult {
  return {
    id: "a" + resultId,
    caseId: "local-4",
    kind: "result",
    result: "passed",
    testRail: { testId, resultId }
  };
}

function fixture(connection: typeof cloud | typeof server = cloud) {
  vi.stubEnv("TESTHISTORY_OUTBOUND_HOST_ALLOWLIST", "host.example.test");
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  const reader = new TestRailReader(connection, new AbortController().signal);
  const scope = {
    sourceProjectId: 7,
    runId: 3,
    caseId: 4,
    testId: 42,
    results: [attempt(9), attempt(8)]
  };
  function read(files: Row[], results: ManualResult[] = scope.results) {
    fetch.mockResolvedValueOnce(Response.json(files));
    return readResultAttachments(reader, { ...scope, results });
  }
  return { reader, fetch, scope, read };
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it.each([cloud, server])(
  "checks $deployment owner fields and deduplicates legacy IDs and UUIDs across attachment pages",
  async (connection) => {
    const { reader, fetch, scope } = fixture(connection);
    fetch
      .mockResolvedValueOnce(
        Response.json({
          attachments: [file],
          size: 0,
          offset: 0,
          _link: { next: "https://external.invalid/?offset=1" }
        })
      )
      .mockResolvedValueOnce(
        Response.json({
          attachments: [modern, { ...file, id: "81", result_id: "9", case_id: null }],
          size: 2,
          offset: 1,
          _links: { next: null }
        })
      );
    expect(await readResultAttachments(reader, scope)).toEqual({
      files: [
        { attachmentId: "81", resultId: 9, name: file.name, size: file.size },
        { attachmentId: uuid, resultId: 8, name: modern.filename, size: modern.size }
      ],
      unlinked: 0
    });
    expect(fetch.mock.calls.map(([url]) => url)).toEqual(
      ["", "&offset=1"].map(
        (s) => connection.baseUrl + "/index.php?/api/v2/get_attachments_for_test/42" + s
      )
    );
    for (const [, init] of fetch.mock.calls)
      expect(init).toMatchObject({ method: "GET", redirect: "manual" });
  }
);

it("resolves only unambiguous relative evidence links and never guesses a missing attempt", async () => {
  const { read } = fixture();
  const first = attempt(8);
  first.comment =
    '[a](index.php?/attachments/get/6) [b](?/attachments/download/7) <a href="/index.php?/attachments/get/8">file</a> [outside](https://other.invalid/index.php?/attachments/get/9) [foreign](?/attachments/get/10)';
  first.testRail!.steps = [
    { content: "?/attachments/get/11", actual: "?/api/v2/get_attachment/" + dataId }
  ];
  const second = attempt(9);
  second.comment = "Shared ?/attachments/get/6";
  const foreign = attempt(10, 43);
  const legacy = { ...file, result_id: null };
  const rows = [
    { ...legacy, id: 6 },
    { ...legacy, id: 7 },
    { ...legacy, id: 18, legacy_id: 8 },
    { ...legacy, id: 9 },
    { ...file, id: 10, result_id: 10 },
    { ...legacy, id: 11 },
    { ...legacy, id: 12 },
    { ...modern, entity_type: "test", entity_id: "42" }
  ];
  expect(await read(rows, [first, second, foreign])).toEqual({
    files: [
      { attachmentId: "18", resultId: 8, name: file.name, size: file.size },
      { attachmentId: "7", resultId: 8, name: file.name, size: file.size },
      { attachmentId: uuid, resultId: 8, name: modern.filename, size: modern.size }
    ],
    unlinked: 5
  });
  expect(await read([legacy, legacy], [first])).toEqual({ files: [], unlinked: 1 });
  expect(
    await read(
      [
        { ...legacy, legacy_id: 8 },
        { ...legacy, id: 82, legacy_id: 8 }
      ],
      [first]
    )
  ).toEqual({ files: [], unlinked: 2 });
  expect(await read([file], [first])).toEqual({ files: [], unlinked: 1 });
  expect(await read([file], [{ ...second, kind: "comment" }])).toMatchObject({
    files: [{ resultId: 9 }],
    unlinked: 0
  });
});

it("rejects cross-project, cross-run or mismatched metadata, invalid IDs and filenames", async () => {
  const { read } = fixture();
  for (const patch of [
    { project_id: 8 },
    { run_id: "4" },
    { test_id: 41 },
    { case_id: 8 },
    { result_id: "9x" },
    { id: "../../outside" },
    { id: 0 },
    { result_id: Number.MAX_SAFE_INTEGER + 1 },
    { id: cloud.apiKey },
    { name: "../outside" },
    { name: "." },
    { name: " " },
    { name: "a".repeat(201) },
    { name: cloud.apiKey },
    { name: cloud.email },
    { name: cloud.email + ".log" },
    { entity_type: "case", entity_id: 4 },
    { entity_type: "test", entity_id: "8" },
    { entity_type: "result", entity_id: "8" }
  ])
    await expect(read([{ ...file, ...patch }])).rejects.toHaveProperty(
      "reason",
      "invalid-attachment"
    );
  for (const patch of [{ result_id: 8 }, { size: 1 }, { name: "different" }, { legacy_id: 1 }])
    await expect(read([file, { ...file, ...patch }])).rejects.toHaveProperty(
      "reason",
      "invalid-attachment"
    );
  for (const size of [0, -1, 1.5, maxBytes + 1, "3", null])
    await expect(read([{ ...file, size }])).rejects.toHaveProperty("reason", "attachment-size");
});

it("preserves each unique ID and owner once across generated repeats, order changes and limits", async () => {
  const { read } = fixture();
  const events = Array.from({ length: 10 }, (_, i) => attempt(i + 1));
  for (const count of [0, 1, 2, 7, 9, 10, 11, 17, 50, 99, 100, 101]) {
    const files = Array.from({ length: count }, (_, i) => ({
      ...file,
      id: i + 1,
      result_id: (i % 10) + 1,
      size: 1 + ((i * 7) % 89)
    }));
    for (const order of [files, [...files].reverse(), [...files.slice(1), ...files]]) {
      const promise = read(order, events);
      if (count > 100) {
        await expect(promise).rejects.toHaveProperty("reason", "attachment-limit");
        continue;
      }
      const result = await promise;
      expect(result.unlinked).toBe(0);
      expect(result.files.map((f) => f.attachmentId)).toEqual(
        files.map((f) => String(f.id)).sort()
      );
      for (const f of result.files)
        expect(f.resultId).toBe(files[Number(f.attachmentId) - 1]!.result_id);
    }
    const one = read(
      files.map((f) => ({ ...f, result_id: 3 })),
      events
    );
    if (count > 10) await expect(one).rejects.toHaveProperty("reason", "attachment-limit");
    else expect((await one).files).toHaveLength(count);
  }
  const exact = [
    { ...file, size: 1 },
    { ...file, id: 3, size: maxBytes - 1 }
  ];
  expect((await read(exact)).files).toHaveLength(2);
  await expect(read([...exact, { ...file, id: 4, size: 1 }])).rejects.toHaveProperty(
    "reason",
    "attachment-limit"
  );
  const full = events
    .slice(0, 8)
    .map((_, i) => ({ ...file, id: i + 1, result_id: i + 1, size: maxBytes }));
  expect((await read(full, events)).files).toHaveLength(8);
  await expect(read([...full, { ...file, size: 1 }], events)).rejects.toHaveProperty(
    "reason",
    "attachment-limit"
  );
});
