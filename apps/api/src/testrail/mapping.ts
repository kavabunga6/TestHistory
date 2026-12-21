import { isDeepStrictEqual } from "node:util";
import { numeric, object, RailError, type Row } from "./client.js";

function segment(value: unknown) {
  if (typeof value !== "string" || !value.trim() || /[\p{Cc}\p{Cs}]/u.test(value))
    throw new RailError("invalid-folder");
  const name = value.trim().replaceAll("/", "／");
  if (name.length > 200) throw new RailError("folder-too-long");
  return name;
}

// In the catalog, paths are case-insensitive and "/" separates levels.
// Use the lowest source ID for an unqualified name regardless of API page order.
function folders(rows: Row[], kind: "S" | "U", prefix = "") {
  const children = new Map<number, { id: number; name: string }[]>();
  const ids = new Set<number>();
  for (const row of rows) {
    const id = numeric(row.id);
    if (ids.has(id)) throw new RailError("invalid-folder");
    ids.add(id);
    const parent = kind === "S" && row.parent_id != null ? numeric(row.parent_id) : 0;
    const siblings = children.get(parent) ?? [];
    siblings.push({ id, name: segment(row.name) });
    children.set(parent, siblings);
  }

  const paths = new Map<number, string>();
  const queue = [0];
  for (const parent of queue) {
    const siblings = children.get(parent);
    if (!siblings) continue;
    const base = paths.get(parent) ?? prefix;
    const used = new Set<string>();
    for (const { id, name } of siblings.sort((a, b) => a.id - b.id)) {
      let part = name;
      while (used.has(part.toLowerCase())) part += " [" + kind + id + "]";
      used.add(part.toLowerCase());
      const path = base ? base + "/" + part : part;
      if (path.length > 200) throw new RailError("folder-too-long");
      paths.set(id, path);
      queue.push(id);
    }
  }
  // An orphaned subtree or a cycle cannot be reached from a root.
  if (paths.size !== rows.length) throw new RailError("invalid-folder");
  return paths;
}

export function mapSuiteNames(suites: Row[]) {
  return folders(suites, "U");
}

export function mapSections(sections: Row[], suiteName?: string) {
  return folders(sections, "S", suiteName === undefined ? "" : segment(suiteName));
}

type Scenario = {
  precondition?: string;
  manualSteps?: { action: string; expected: string }[];
  scenario?: string;
  expectedResult?: string;
  template: "steps" | "text" | "checklist";
  attachmentSteps: Map<string, number>;
  attachmentIds: Set<string>;
};

// Keep both Markdown and rich-text markup as inert source text. Do not fetch
// external URLs or parse HTML supplied by another installation.
function text(value: unknown) {
  if (value == null) return "";
  if (typeof value !== "string" || /\0|\p{Cs}/u.test(value)) throw new RailError("invalid-step");
  if (value.length > 50000) throw new RailError("scenario-too-long");
  return value;
}

// TestRail 9 added a case-specific prefix. Older fields keep their original
// system names, even on an upgraded installation.
export function scenarioField(row: Row, name: string) {
  const legacy = row["custom_" + name];
  const current = row["custom_case_" + name];
  const empty = (v: unknown) => v == null || v === "" || (Array.isArray(v) && !v.length);
  if (empty(legacy)) return current ?? legacy;
  if (!empty(current) && !isDeepStrictEqual(legacy, current)) throw new RailError("invalid-step");
  return legacy;
}

export function withScenarioFields(row: Row, fields: ReadonlyMap<string, number>) {
  const result = { ...row };
  for (const [key, value] of Object.entries(row)) {
    if (
      !key.startsWith("custom_") ||
      value == null ||
      value === "" ||
      (Array.isArray(value) && !value.length) ||
      /^custom_(?:case_)?(?:preconds|expected|steps|steps_separated)$/.test(key)
    )
      continue;
    const type = fields.get(key);
    const structured =
      type === 10 ||
      (Array.isArray(value) &&
        value.some(
          (item) =>
            item && typeof item === "object" && ("content" in item || "shared_step_id" in item)
        ));
    if (!structured && type !== 13 && !/^custom_(?:case_)?bdd_scenarios?$/.test(key)) continue;
    const target = structured ? "steps_separated" : "steps";
    const existing = scenarioField(result, target);
    if (
      existing != null &&
      existing !== "" &&
      !(Array.isArray(existing) && !existing.length) &&
      !isDeepStrictEqual(existing, value)
    )
      throw new RailError("invalid-step");
    result["custom_" + target] = value;
  }
  return result;
}

function separated(row: Row) {
  const steps = scenarioField(row, "steps_separated") ?? [];
  if (!Array.isArray(steps)) throw new RailError("invalid-step");
  if (steps.length > 500) throw new RailError("scenario-too-long");
  return steps.map(object);
}

// get_cases may already include one row per expanded shared step.
function unresolvedId(step: Row) {
  if (step.shared_step_id == null) return;
  const id = numeric(step.shared_step_id);
  if (text(step.content).trim()) return;
  if (text(step.expected) || text(step.additional_info) || text(step.refs))
    throw new RailError("invalid-step");
  return id;
}

export function sharedStepIds(row: Row) {
  const ids = new Set<number>();
  for (const step of separated(row)) {
    const id = unresolvedId(step);
    if (id !== undefined) ids.add(id);
  }
  return [...ids];
}

// Restrict matching to relative TestRail links. An external URL containing
// the same path does not identify a local attachment. Links in a shared step
// can belong to its own library, outside the case's attachment manifest.
function attachmentLinks() {
  const attachmentIds = new Set<string>();
  const attachmentSteps = new Map<string, number>();
  const unassigned = new Set<string>();
  function track(source: string, index?: number, isShared = false) {
    const links =
      /(?:^|[\s("'=<>])(?:\/?index\.php)?\?\/(?:attachments\/(?:get|download)|api\/v2\/get_attachment)\/([\w-]{1,128})(?![\w-])/gi;
    for (const match of source.matchAll(links)) {
      const id = match[1]!;
      if (!isShared) attachmentIds.add(id);
      const previous = attachmentSteps.get(id);
      if (index === undefined || (previous !== undefined && previous !== index)) {
        attachmentSteps.delete(id);
        unassigned.add(id);
      } else if (!unassigned.has(id)) attachmentSteps.set(id, index);
    }
  }
  return { attachmentIds, attachmentSteps, track };
}

export function mapScenario(
  row: Row,
  shared: ReadonlyMap<number, Row>,
  onShared?: (id: number, offset: number) => void
): Scenario {
  const precondition = text(scenarioField(row, "preconds"));
  const expectedResult = text(scenarioField(row, "expected"));
  const scenario = text(scenarioField(row, "steps"));
  const steps = separated(row);
  const { attachmentIds, attachmentSteps, track } = attachmentLinks();
  track(precondition);
  track(expectedResult);
  track(scenario);
  const result: Scenario = {
    template: steps.length ? "steps" : "text",
    attachmentIds,
    attachmentSteps,
    ...(precondition && { precondition }),
    ...(expectedResult && { expectedResult })
  };
  if (!steps.length) {
    if (scenario) result.scenario = scenario;
    return result;
  }
  if (scenario.trim()) throw new RailError("invalid-step");

  const manualSteps: NonNullable<Scenario["manualSteps"]> = [];
  let scenarioLength = 0;
  function append(step: Row, isShared: boolean) {
    if (manualSteps.length >= 500) throw new RailError("scenario-too-long");
    const content = text(step.content);
    if (!content.trim()) throw new RailError("invalid-step");
    const info = text(step.additional_info);
    const refs = text(step.refs);
    const action = [content, info, refs].filter(Boolean).join("\n\n");
    scenarioLength += action.length + (manualSteps.length ? 1 : 0);
    if (scenarioLength > 50000) throw new RailError("scenario-too-long");
    const expected = text(step.expected);
    track(action, manualSteps.length, isShared);
    track(expected, manualSteps.length, isShared);
    manualSteps.push({ action, expected });
  }

  for (const step of steps) {
    const id = unresolvedId(step);
    if (step.shared_step_id != null) onShared?.(numeric(step.shared_step_id), manualSteps.length);
    if (id === undefined) {
      append(step, step.shared_step_id != null);
      continue;
    }
    const group = shared.get(id);
    if (!group || (group.id !== undefined && group.id !== id))
      throw new RailError("missing-shared-step");
    const items = separated(group);
    if (!items.length) throw new RailError("missing-shared-step");
    for (const item of items) append(item, true);
  }
  result.manualSteps = manualSteps;
  result.scenario = manualSteps.map((step) => step.action).join("\n");

  return result;
}
