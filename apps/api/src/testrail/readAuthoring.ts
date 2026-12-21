import { isDeepStrictEqual } from "node:util";
import { numeric, object, RailError, type Row, type TestRailReader } from "./client.js";
import { checkSource } from "./importBatch.js";
import { mapScenario, scenarioField, withScenarioFields } from "./mapping.js";
import { checkedLabel, checkedText, flag, sourceField, type SourceField } from "./railFields.js";

type Template = {
  templateId: number;
  name: string;
  isDefault: boolean;
  scenario?: "text" | "steps";
};
type StepGroup = {
  sharedStepId: number;
  name: string;
  manualSteps: { action: string; expected: string }[];
  caseIds?: number[];
};

function catalog<T>(reason: "invalid_field" | "invalid_template" | "invalid_shared_step") {
  const values = new Map<number, T>();
  let bytes = 0;
  function add(id: number, entry: T) {
    if (values.has(id)) {
      if (!isDeepStrictEqual(values.get(id), entry)) throw new RailError(reason);
      return;
    }
    bytes += Buffer.byteLength(JSON.stringify(entry));
    if (values.size >= 10_000 || bytes > 16 * 1024 * 1024) throw new RailError("import_limit");
    values.set(id, entry);
  }
  return {
    add,
    get: (id: number) => values.get(id),
    sorted: () => [...values].sort(([a], [b]) => a - b).map(([, item]) => item)
  };
}

export async function readRailFields(reader: TestRailReader, sourceProjectId: number) {
  const fields = catalog<SourceField>("invalid_field");
  const names = new Map<string, number>();
  const project = numeric(sourceProjectId);
  for await (const row of reader.list("get_case_fields", "case_fields")) {
    const field = sourceField(reader, row, project);
    if (!field) continue;
    const owner = names.get(field.systemName);
    if (owner !== undefined && owner !== field.fieldId) throw new RailError("invalid_field");
    names.set(field.systemName, field.fieldId);
    fields.add(field.fieldId, field);
  }
  return fields.sorted();
}

export async function readRailTemplates(reader: TestRailReader, sourceProjectId: number) {
  const templates = catalog<Template>("invalid_template");
  for await (const row of reader.list("get_templates/" + numeric(sourceProjectId), "templates")) {
    checkSource(row, sourceProjectId);
    const template: Template = {
      templateId: numeric(row.id),
      name: checkedLabel(reader, row.name, 200, "invalid_template"),
      isDefault: flag(row.is_default ?? false, "invalid_template")
    };
    // These keys identify the built-in layouts regardless of display language.
    if (
      row.i18n_custom_id === "templates_test_case_text" ||
      row.i18n_custom_id === "templates_behaviour_driven_development" ||
      row.i18n_custom_id === "templates_exploratory_session"
    )
      template.scenario = "text";
    if (row.i18n_custom_id === "templates_test_case_steps") template.scenario = "steps";
    templates.add(template.templateId, template);
  }
  return templates.sorted();
}

function separated(row: Row) {
  // The field can have a nonstandard name if it was recreated in TestRail.
  return scenarioField(withScenarioFields(row, new Map()), "steps_separated");
}

function groupSteps(reader: TestRailReader, id: number, steps: unknown) {
  if (!Array.isArray(steps) || steps.length === 0 || steps.length > 500)
    throw new RailError("invalid_shared_step");
  for (const raw of steps) {
    const step = object(raw);
    if (step.shared_step_id != null && step.shared_step_id !== id)
      throw new RailError("invalid_shared_step");
  }
  // The case importer uses this exact expansion of additional_info and refs.
  const { manualSteps } = mapScenario({ custom_steps_separated: steps }, new Map());
  if (!manualSteps?.length) throw new RailError("invalid_shared_step");
  for (const step of manualSteps) {
    checkedText(reader, step.action, 50_000, "invalid_shared_step");
    checkedText(reader, step.expected, 50_000, "invalid_shared_step");
  }
  return manualSteps;
}

export async function readRailSteps(
  reader: TestRailReader,
  sourceProjectId: number,
  onUnavailable?: (sharedStepId: number, reason: string) => void
) {
  const groups = catalog<StepGroup>("invalid_shared_step");
  const unavailable = new Set<number>();
  const path = "get_shared_steps/" + numeric(sourceProjectId);
  for await (const header of reader.list(path, "shared_steps")) {
    checkSource(header, sourceProjectId);
    const sharedStepId = numeric(header.id);
    const previous = groups.get(sharedStepId);
    let steps = separated(header);
    let row = header;
    if (steps == null && !previous) {
      // Some responses contain only the ID and title. Never follow a source URL.
      if (unavailable.has(sharedStepId)) continue;
      let detail: Row;
      try {
        detail = await reader.single("get_shared_step", sharedStepId);
      } catch (error) {
        // A group can disappear between the index and its detail request.
        // Keep all other groups and report the failed ID once.
        if (
          !onUnavailable ||
          !(error instanceof RailError) ||
          !["http-400", "http-403", "http-404"].includes(error.reason)
        )
          throw error;
        unavailable.add(sharedStepId);
        onUnavailable(
          sharedStepId,
          error.reason === "http-403" ? error.reason : "missing_shared_step"
        );
        continue;
      }
      checkSource(detail, sourceProjectId);
      steps = separated(detail);
      row = { ...header, ...detail };
    }
    const group: StepGroup = {
      sharedStepId,
      name: checkedLabel(
        reader,
        row.title ?? row.name ?? previous?.name,
        200,
        "invalid_shared_step"
      ),
      manualSteps:
        steps == null && previous ? previous.manualSteps : groupSteps(reader, sharedStepId, steps)
    };
    if (row.case_ids != null) {
      if (!Array.isArray(row.case_ids)) throw new RailError("invalid_shared_step");
      if (row.case_ids.length > 100_000) throw new RailError("import_limit");
      group.caseIds = [...new Set(row.case_ids.map(numeric))].sort((a, b) => a - b);
    } else if (previous?.caseIds) group.caseIds = previous.caseIds;
    groups.add(sharedStepId, group);
  }
  return groups.sorted();
}
