import type { TestRailConnection } from "@testhistory/contracts";
import { afterEach, expect, it, vi } from "vitest";
import { TestRailReader, type Row } from "./client.js";
import { readRailFields, readRailSteps, readRailTemplates } from "./readAuthoring.js";

const cloud: TestRailConnection = {
  deployment: "cloud",
  baseUrl: "https://team.testrail.io",
  email: "tester@example.test",
  apiKey: "fictional-reader-key"
};
const server: TestRailConnection = {
  ...cloud,
  deployment: "server",
  baseUrl: "https://rail.example.test/tools/testrail/index.php"
};
const field = { id: 1, type_id: 3, label: "Scope", system_name: "custom_scope" };
const template = {
  id: 3,
  name: "Text",
  project_id: 5,
  i18n_custom_id: "templates_test_case_text",
  is_default: 1
};
const step = { id: 6, title: "Sign in", project_id: 5 };
const action = { content: "Account", expected: "Welcome" };

function fixture(data: Record<string, Row[] | Row>, connection = cloud, limit = 2) {
  vi.stubEnv("TESTHISTORY_OUTBOUND_HOST_ALLOWLIST", "rail.example.test");
  const calls: string[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const base = connection.deployment === "cloud" ? cloud.baseUrl + "/index.php" : server.baseUrl;
    expect(url.startsWith(base + "?/api/v2/")).toBe(true);
    expect(init).toMatchObject({ method: "GET", redirect: "manual" });
    const path = url.split("?/api/v2/")[1]!;
    calls.push(path);
    const [endpoint, bound] = path.split("&offset=");
    const rows = data[endpoint!];
    if (!rows) return new Response(null, { status: 404 });
    if (connection.deployment === "server" || !Array.isArray(rows)) return Response.json(rows);
    const key = endpoint!.slice(4).split("/")[0]!;
    const offset = Number(bound ?? 0);
    const page = rows.slice(offset, offset + limit);
    const next = offset + page.length;
    return Response.json({
      [key]: page,
      limit,
      offset,
      size: page.length,
      _links: { next: next < rows.length ? "https://other.invalid/get/3&offset=" + next : null }
    });
  });
  return { reader: new TestRailReader(connection, new AbortController().signal), calls };
}
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it.each([cloud, server])(
  "reads scoped $deployment catalogs and resolves a shared header only once",
  async (connection) => {
    const { reader, calls } = fixture(
      {
        get_case_fields: [
          { ...field, id: 2, system_name: "custom_case_second" },
          { ...field, id: 3, configs: [{ context: { project_ids: [3] } }] },
          { ...field, id: 4, is_active: 0 },
          { ...field, id: 5, project_id: 2 },
          field,
          { ...field }
        ],
        "get_templates/5": [
          template,
          { id: 2, name: "Localized steps", i18n_custom_id: "templates_test_case_steps" },
          { ...template }
        ],
        "get_shared_steps/5": [step, { ...step, id: 2, custom_case_flow: [action] }, step],
        "get_shared_step/6": {
          id: 6,
          project_id: 5,
          case_ids: [122, 5, 122],
          [connection === cloud ? "custom_case_steps_separated" : "custom_steps_separated"]: [
            { ...action, additional_info: "More", refs: "REF-5" },
            { content: "Leave" }
          ]
        }
      },
      connection
    );
    expect((await readRailFields(reader, 5)).map((f) => [f.fieldId, f.systemName])).toEqual([
      [1, "custom_scope"],
      [2, "custom_case_second"]
    ]);
    expect(await readRailTemplates(reader, 5)).toEqual([
      { templateId: 2, name: "Localized steps", isDefault: false, scenario: "steps" },
      { templateId: 3, name: "Text", isDefault: true, scenario: "text" }
    ]);
    expect(await readRailSteps(reader, 5)).toEqual([
      {
        sharedStepId: 2,
        name: "Sign in",
        manualSteps: [{ action: "Account", expected: "Welcome" }]
      },
      {
        sharedStepId: 6,
        name: "Sign in",
        caseIds: [5, 122],
        manualSteps: [
          { action: "Account\n\nMore\n\nREF-5", expected: "Welcome" },
          { action: "Leave", expected: "" }
        ]
      }
    ]);
    expect(calls.filter((s) => s.startsWith("get_shared_step/"))).toEqual(["get_shared_step/6"]);
    expect(calls.filter((s) => s.includes("&offset="))).toHaveLength(connection === cloud ? 4 : 0);
  }
);

it("produces stable groups and keeps the original action order through generated page boundaries", async () => {
  const rows = Array.from({ length: 39 }, (_, i) => ({
    id: i + 1,
    title: "Workflow",
    custom_steps_separated: Array.from({ length: 1 + ((i * 7) % 12) }, (_, j) => ({
      content: "Step " + j,
      expected: "Value " + i
    })),
    case_ids: [i + 2, i + 1]
  }));
  const base = await readRailSteps(fixture({ "get_shared_steps/5": rows }, server).reader, 5);
  for (const size of [1, 3, 7, 17, 50]) {
    const input = [
      ...rows.slice(size),
      ...rows.slice(0, size),
      ...rows.filter((r) => r.id % 3 === 0)
    ].reverse();
    const groups = await readRailSteps(
      fixture({ "get_shared_steps/5": input }, cloud, size).reader,
      5
    );
    expect(groups).toEqual(base);
    for (const group of groups) {
      const source = rows[group.sharedStepId - 1]!;
      expect(group.manualSteps).toEqual(
        source.custom_steps_separated.map((s) => ({ action: s.content, expected: s.expected }))
      );
    }
  }
});

it("checks project ownership before and after the shared-step detail request", async () => {
  const foreign = fixture({ "get_shared_steps/5": [{ ...step, project_id: 4 }] });
  await expect(readRailSteps(foreign.reader, 5)).rejects.toHaveProperty(
    "reason",
    "project_mismatch"
  );
  expect(foreign.calls).toEqual(["get_shared_steps/5"]);
  const mismatch = fixture({
    "get_shared_steps/5": [step],
    "get_shared_step/6": { ...step, project_id: 4, custom_steps_separated: [action] },
    "get_templates/5": [{ ...template, project_id: 4 }]
  });
  await expect(readRailSteps(mismatch.reader, 5)).rejects.toHaveProperty(
    "reason",
    "project_mismatch"
  );
  await expect(readRailTemplates(mismatch.reader, 5)).rejects.toHaveProperty(
    "reason",
    "project_mismatch"
  );
  const wrong = fixture({ "get_shared_steps/5": [step], "get_shared_step/6": { ...step, id: 7 } });
  await expect(readRailSteps(wrong.reader, 5)).rejects.toHaveProperty("reason", "invalid-response");
  await expect(
    readRailSteps(fixture({ "get_shared_steps/5": [step] }).reader, 5)
  ).rejects.toHaveProperty("reason", "http-404");
});

it("rejects contradictory identities, invalid groups and any exposed credentials", async () => {
  for (const conflicting of [
    { ...field, type_id: 2 },
    { ...field, id: 7 }
  ]) {
    const { reader } = fixture({ get_case_fields: [field, conflicting] });
    await expect(readRailFields(reader, 5)).rejects.toHaveProperty("reason", "invalid_field");
  }
  for (const row of [
    { ...template, name: "Changed" },
    { id: 4, name: cloud.apiKey },
    { id: 4, name: "x".repeat(201) }
  ])
    await expect(
      readRailTemplates(fixture({ "get_templates/5": [template, row] }).reader, 5)
    ).rejects.toHaveProperty("reason", "invalid_template");
  const valid = { ...step, custom_steps_separated: [action] };
  for (const altered of [
    { ...valid, title: "Other" },
    { ...valid, custom_steps_separated: [{ ...action, expected: cloud.apiKey }] },
    { ...valid, custom_steps_separated: [{ ...action, shared_step_id: 7 }] },
    { ...valid, custom_steps_separated: [] },
    { ...valid, custom_steps_separated: Array(501).fill(action) },
    { ...valid, case_ids: { id: 5 } }
  ]) {
    const { reader } = fixture({ "get_shared_steps/5": [valid, altered] });
    await expect(readRailSteps(reader, 5)).rejects.toHaveProperty("reason", "invalid_shared_step");
  }
});

it("enforces catalog size and byte bounds even with valid individual pages", async () => {
  const entries = Array.from({ length: 10_000 }, (_, i) => ({ id: i + 1, name: "Entry" }));
  const { reader } = fixture({ "get_templates/5": entries }, server);
  expect(await readRailTemplates(reader, 5)).toHaveLength(entries.length);
  entries.push({ id: 10_001, name: "Extra" });
  await expect(readRailTemplates(reader, 5)).rejects.toHaveProperty("reason", "import_limit");
  const expected = "я".repeat(50_000);
  vi.spyOn(reader, "list").mockImplementation(async function* () {
    for (let id = 1; id <= 170; id++)
      yield { ...step, id, custom_steps_separated: [{ ...action, expected }] };
  });
  await expect(readRailSteps(reader, 5)).rejects.toHaveProperty("reason", "import_limit");
});
