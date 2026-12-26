import { expect, it } from "vitest";
import { folderPath } from "../testManagement/caseContent.js";
import { RailError, type Row } from "./client.js";
import { mapScenario, mapSections, mapSuiteNames, sharedStepIds } from "./mapping.js";

it("maps generated forests to unique catalog paths regardless of section order", () => {
  let state = 0x7e57;
  function next(bound: number) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state % bound;
  }
  const names = ["Web", " web ", "A/B", "A／B", "WEB [S2]", "Счёт", "счёт"];
  for (let n = 0; n < 36; n++) {
    const sections = Array.from({ length: n }, (_, index) => ({
      id: index + 1,
      parent_id: next(index + 1) || null,
      name: names[next(names.length)]!
    }));
    const paths = mapSections(sections, " QA/Mobile ");
    expect(mapSections([...sections].reverse(), " QA/Mobile ")).toEqual(paths);
    expect(new Set([...paths.values()].map((path) => folderPath(path).toLowerCase())).size).toBe(n);
    for (const { id, parent_id } of sections) {
      const path = paths.get(id)!;
      expect(path.slice(0, path.lastIndexOf("/"))).toBe(
        parent_id ? paths.get(parent_id) : "QA／Mobile"
      );
    }
    if (sections.length) {
      const invalid = sections[next(n)]!;
      expect(() => mapSections([...sections, invalid])).toThrow("invalid-folder");
      invalid.parent_id = invalid.id;
      expect(() => mapSections(sections)).toThrow("invalid-folder");
    }
  }
});

it("distinguishes suite names and reserved-looking literal suffixes", () => {
  const rows = [
    { id: 3, name: "WEB" },
    { id: 1, name: "web" },
    { id: 2, name: "WEB [S3]" }
  ];
  expect(mapSuiteNames(rows).get(3)).toBe("WEB [U3]");
  expect(mapSections(rows).get(3)).toBe("WEB [S3] [S3]");
});

it("rejects orphaned, cyclic, invalid or oversized paths without truncation", () => {
  const root = { id: 1, name: "root" };
  const child = { id: 2, parent_id: 1, name: "part" };
  expect(() => mapSections([child])).toThrow("invalid-folder");
  expect(() => mapSections([{ ...root, parent_id: 2 }, child])).toThrow("invalid-folder");
  for (const name of ["\n", " ", "a\0b", "\ud800", null]) {
    expect(() => mapSections([{ ...root, name }])).toThrow("invalid-folder");
  }
  expect(mapSections([root, child], "s".repeat(190)).get(2)).toHaveLength(200);
  expect(() => mapSections([root, child], "s".repeat(191))).toThrow("folder-too-long");
});

it("keeps modern HTML and legacy Markdown text verbatim, including newlines", () => {
  for (const content of [
    "\r\n **Click**\r\n2. Submit ",
    '<p><img src="https://example.test/a">Go</p>'
  ]) {
    const row = {
      custom_preconds: content,
      custom_steps: content,
      custom_expected: content,
      custom_steps_separated: null
    };
    const result = mapScenario(row, new Map());
    expect(result).toMatchObject({
      template: "text",
      precondition: content,
      scenario: content,
      expectedResult: content
    });
    expect(result.manualSteps).toBeUndefined();
    expect(sharedStepIds(row)).toEqual([]);
  }
});

it("expands references once per occurrence and keeps fully expanded step rows in order", () => {
  const shared = new Map([
    [
      7,
      {
        id: 7,
        custom_steps_separated: [
          { content: "A", expected: "1" },
          { content: "B", expected: "2" }
        ]
      }
    ]
  ]);
  for (let n = 1; n <= 24; n++) {
    const row: Row = {
      custom_steps_separated: Array.from({ length: n }, (_, i) =>
        i % 3 === 0
          ? { shared_step_id: 7 }
          : { shared_step_id: 8, content: "C" + i, expected: null }
      )
    };
    const expected = Array.from({ length: n }, (_, i) =>
      i % 3 === 0
        ? [
            { action: "A", expected: "1" },
            { action: "B", expected: "2" }
          ]
        : [{ action: "C" + i, expected: "" }]
    ).flat();
    expect(sharedStepIds(row)).toEqual([7]);
    expect(mapScenario(row, shared)).toMatchObject({
      template: "steps",
      manualSteps: expected,
      scenario: expected.map((step) => step.action).join("\n")
    });
    expect(() => mapScenario(row, new Map())).toThrow("missing-shared-step");
  }
});

it("assigns only unambiguous inline attachments to the expanded zero-based step", () => {
  const link = (id: string) => "![](index.php?/attachments/get/" + id + ")";
  const row = {
    custom_preconds: link("1"),
    custom_expected: link("2"),
    custom_steps_separated: [
      { content: link("3") + link("4"), expected: link("4") + link("2") },
      { shared_step_id: 1 },
      { content: "Done", additional_info: link("x-y"), refs: "QA-10, QA-11" }
    ]
  };
  const shared = new Map([
    [
      1,
      {
        custom_steps_separated: [
          { content: link("1") + link("3") },
          { content: '<img src="index.php?/attachments/get/abc_12-3">' }
        ]
      }
    ]
  ]);
  const result = mapScenario(row, shared);
  expect(result.manualSteps?.[3]?.action).toBe("Done\n\n" + link("x-y") + "\n\nQA-10, QA-11");
  expect(result.attachmentSteps).toEqual(
    new Map([
      ["4", 0],
      ["abc_12-3", 2],
      ["x-y", 3]
    ])
  );
  expect(result.attachmentIds).toEqual(new Set(["1", "2", "3", "4", "x-y"]));
});

it("requires local attachments in plain scenarios and ignores links to other servers", () => {
  const row = {
    custom_steps:
      "![](index.php?/attachments/get/5) ![](https://other.example/index.php?/attachments/get/4)",
    custom_expected:
      '<img src="/index.php?/attachments/get/6"><img src="//other.example/index.php?/attachments/get/3">'
  };
  const result = mapScenario(row, new Map());
  expect(result.attachmentIds).toEqual(new Set(["5", "6"]));
  expect(result.attachmentSteps.size).toBe(0);
});

it("rejects incomplete or unrepresentable source steps", () => {
  const shared = new Map([[1, { custom_steps_separated: [] }]]);
  for (const step of [
    null,
    {},
    { expected: "yes" },
    { content: "\t" },
    { content: "\0" },
    { content: "\udc00" },
    { content: "A", expected: 1 },
    { content: "A", refs: ["1"] },
    { shared_step_id: 1 },
    { shared_step_id: -1 },
    { shared_step_id: "1" },
    { shared_step_id: 1, expected: "A" }
  ]) {
    expect(() => mapScenario({ custom_steps_separated: [step] }, shared)).toThrow(RailError);
  }
  expect(() => mapScenario({ custom_steps_separated: "invalid" }, shared)).toThrow("invalid-step");
  expect(() =>
    mapScenario({ custom_steps: "A", custom_steps_separated: [{ content: "B" }] }, shared)
  ).toThrow("invalid-step");
});

it("applies authoring limits after expansion and including scenario separators", () => {
  const shared = new Map([
    [1, { custom_steps_separated: Array.from({ length: 500 }, () => ({ content: "A" })) }]
  ]);
  const group = { shared_step_id: 1 };
  const from = (...steps: Row[]) => mapScenario({ custom_steps_separated: steps }, shared);
  expect(from(group).manualSteps).toHaveLength(500);
  expect(() => from(group, group)).toThrow("scenario-too-long");
  expect(() => from(...Array(501).fill(group))).toThrow("scenario-too-long");
  const content = "x".repeat(49998);
  expect(from({ content }, { content: "y" }).scenario).toHaveLength(50000);
  expect(() => from({ content }, { content: "yy" })).toThrow("scenario-too-long");
  expect(() => mapScenario({ custom_expected: content + "yyy" }, shared)).toThrow(
    "scenario-too-long"
  );
});
