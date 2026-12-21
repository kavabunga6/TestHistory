import { expect, it } from "vitest";
import { TestRailReader, type Row } from "./client.js";
import { railFieldValue, sourceField, type SourceField } from "./railFields.js";

const connection = {
  deployment: "cloud" as const,
  baseUrl: "https://team.testrail.io",
  email: "tester@example.test",
  apiKey: "fictional-reader-key"
};
const reader = new TestRailReader(connection, new AbortController().signal);
const basic = { id: 8, type_id: 1, label: "Area", name: "area" };
const field = (typeId: number): SourceField => ({
  fieldId: 8,
  label: "Area",
  systemName: "custom_area",
  typeId,
  required: false
});

it("selects just the right project from a generated mix of configs regardless of order", () => {
  for (let i = 1; i <= 80; i++) {
    const all = { context: { is_global: 1 }, options: { default_value: "All" } };
    const other = { context: { project_ids: [i + 1] }, options: { default_value: "Private" } };
    const required = i % 2 === 0;
    const thisProject = {
      context: { project_ids: i % 3 === 0 ? [i] : [String(i), i + 2], is_global: false },
      options: { default_value: "Only " + i, is_required: required }
    };
    const entries = [all, other, thisProject];
    const expected = { ...field(1), defaultValue: "Only " + i, required };
    for (const configs of [JSON.stringify(entries), [...entries].reverse(), entries.slice(1)]) {
      expect(sourceField(reader, { ...basic, configs }, i)).toEqual(expected);
    }
    expect(sourceField(reader, { ...basic, configs: [other, all] }, i)).toEqual({
      ...field(1),
      defaultValue: "All"
    });
    expect(sourceField(reader, { ...basic, configs: [other] }, i)).toBeUndefined();
  }
});

it("preserves the default and template restrictions independently of the display name", () => {
  const options = { items: "2, API, mobile\r\n1, Browser\n", default_value: "2", is_required: "1" };
  const entry = {
    ...basic,
    system_name: "custom_case_area",
    type_id: 6,
    description: "Testing area",
    include_all: 0,
    template_ids: ["3", 1, 3],
    configs: [{ context: { is_global: true, project_ids: null }, options }]
  };
  expect(sourceField(reader, entry, 2)).toEqual({
    ...field(6),
    systemName: "custom_case_area",
    description: "Testing area",
    options: [
      { id: 2, label: "API, mobile" },
      { id: 1, label: "Browser" }
    ],
    templateIds: [1, 3],
    defaultValue: "API, mobile",
    required: true
  });
  expect(sourceField(reader, { ...entry, include_all: true }, 2)).not.toHaveProperty("templateIds");
  expect(sourceField(reader, { ...entry, template_ids: [] }, 2)?.templateIds).toEqual([]);
  expect(
    sourceField(reader, { ...basic, type_id: 5, options: { default_value: false } }, 1)
      ?.defaultValue
  ).toBe("Нет");
  expect(
    sourceField(reader, { ...basic, type_id: 2, options: { default_value: 0 } }, 1)?.defaultValue
  ).toBe("0");
  expect(sourceField(reader, { ...basic, type_id: 10 }, 1)).toEqual(field(10));
});

it("retains all selections exactly once in configured order under generated permutations", () => {
  const options = Array.from({ length: 10 }, (_, n) => ({ id: n + 1, label: "Area " + n }));
  const custom = sourceField(reader, { ...basic, type_id: 12, options: { items: options } }, 5)!;
  let seed = 9246;
  for (let n = 0; n < 128; n++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const selected = options.filter((o) => (seed & (1 << o.id)) !== 0);
    const values = selected.map((o) => o.id);
    const expected = selected.map((o) => o.label).join(", ") || undefined;
    expect(railFieldValue(reader, custom, values)).toBe(expected);
    expect(railFieldValue(reader, custom, [...values.map(String).reverse(), ...values])).toBe(
      expected
    );
    for (const o of selected)
      expect(railFieldValue(reader, { ...custom, typeId: 6 }, o.id)).toBe(o.label);
    expect(() => railFieldValue(reader, custom, [...values, 11])).toThrow("invalid_field_value");
  }
});

it("preserves plain text, numbers, checkboxes, locale-specific dates and related source IDs", () => {
  const samples: [number, unknown, string][] = [
    [1, "  plain  ", "  plain  "],
    [2, Number.MIN_SAFE_INTEGER, String(Number.MIN_SAFE_INTEGER)],
    [2, 0, "0"],
    [2, "42", "42"],
    [3, "a\nb", "a\nb"],
    [4, "https://example.test", "https://example.test"],
    [5, "1", "Да"],
    [5, false, "Нет"],
    [5, 0, "Нет"],
    [5, true, "Да"],
    [7, 42, "#42"],
    [8, "03/04/2022", "03/04/2022"],
    [9, "1180", "#1180"],
    [3, "x".repeat(5000), "x".repeat(5000)]
  ];
  for (const [type, value, expected] of samples)
    expect(railFieldValue(reader, field(type), value)).toBe(expected);
  for (const empty of ["", null, undefined, []])
    expect(railFieldValue(reader, field(12), empty)).toBeUndefined();
  for (const type of [10, 11, 13, 14, 15, 101])
    expect(() => railFieldValue(reader, field(type), "content")).toThrow("unsupported_field");
});

it("rejects malformed, ambiguous or secret-bearing definitions before storing them", () => {
  const ambiguous = [1, 2].map((n) => ({
    context: { project_ids: [3] },
    options: { default_value: String(n) }
  }));
  const invalid: Row[] = [
    { type_id: 0 },
    { system_name: "__proto__" },
    { label: " \r" },
    { system_name: "custom_case_a b" },
    { description: connection.apiKey },
    { label: "\ud800" },
    { template_ids: [-1] },
    { include_all: "maybe" },
    { configs: "{" },
    { configs: {} },
    { configs: ambiguous },
    { configs: [{ context: { project_ids: 3 } }] },
    { type_id: 6, options: { items: "1, A\n1, B" } },
    { type_id: 6, options: { items: "A" } },
    { type_id: 12, options: { items: "1, " + connection.email } }
  ];
  for (const override of invalid)
    expect(() => sourceField(reader, { ...basic, ...override }, 3)).toThrow("invalid_field");
  const username = new TestRailReader(
    { ...connection, email: "api-user" },
    new AbortController().signal
  );
  expect(() => sourceField(username, { ...basic, label: " api-user " }, 3)).toThrow(
    "invalid_field"
  );
  expect(() => sourceField(reader, { ...basic, template_ids: "1,".repeat(10_001) }, 3)).toThrow(
    "import_limit"
  );
});

it("never guesses values for unsupported wire formats or unknown options", () => {
  const invalid: [number, unknown][] = [
    [1, { key: "value" }],
    [1, [1]],
    [1, []],
    [1, "x".repeat(5001)],
    [1, "\0"],
    [1, "Key " + connection.apiKey],
    [1, Buffer.from(connection.email + ":" + connection.apiKey).toString("base64")],
    [2, Number.MAX_SAFE_INTEGER + 1],
    [2, 1.1],
    [2, "1e2"],
    [5, "yes"],
    [6, 1],
    [7, 0],
    [9, false],
    [12, "1,2"],
    [12, [1]]
  ];
  for (const [type, value] of invalid)
    expect(() => railFieldValue(reader, field(type), value)).toThrow("invalid_field_value");
  const long = {
    ...field(12),
    options: [
      { id: 1, label: "a".repeat(4998) },
      { id: 2, label: "b" }
    ]
  };
  expect(() => railFieldValue(reader, long, [1, 2])).toThrow("invalid_field_value");
});
