import { isDeepStrictEqual } from "node:util";
import type { TestRailField } from "@testhistory/contracts";
import { object, RailError, type Row, type TestRailReader } from "./client.js";

export type SourceField = Omit<TestRailField, "id" | "projectId" | "sourceProjectId">;

type Reason = "invalid_field" | "invalid_field_value" | "invalid_template" | "invalid_shared_step";

export function checkedText(reader: TestRailReader, value: unknown, max: number, reason: Reason) {
  const login = reader.connection.email.trim();
  if (
    typeof value !== "string" ||
    value.length > max ||
    /\0|\p{Cs}/u.test(value) ||
    reader.containsSecret(value) ||
    value.trim() === login ||
    (login.includes("@") && value.includes(login))
  )
    throw new RailError(reason);
  return value;
}

export function checkedLabel(reader: TestRailReader, value: unknown, max: number, reason: Reason) {
  const text = checkedText(reader, value, max, reason).trim();
  if (!text || /\p{Cc}/u.test(text)) throw new RailError(reason);
  return text;
}

export function flag(value: unknown, reason: Reason = "invalid_field") {
  if (value === true || value === 1 || value === "1" || value === "true") return true;
  if (value === false || value === 0 || value === "0" || value === "false") return false;
  throw new RailError(reason);
}

function integer(value: unknown, reason: Reason) {
  const n = typeof value === "string" && /^-?(?:0|[1-9]\d*)$/.test(value) ? Number(value) : value;
  if (typeof n !== "number" || !Number.isSafeInteger(n)) throw new RailError(reason);
  return n;
}

function id(value: unknown, reason: Reason = "invalid_field") {
  const n = integer(value, reason);
  if (n <= 0) throw new RailError(reason);
  return n;
}

function ids(input: unknown) {
  if (typeof input === "string") input = input.split(",", 10_001).map((part) => part.trim());
  if (!Array.isArray(input)) throw new RailError("invalid_field");
  if (input.length > 10_000) throw new RailError("import_limit");
  return [...new Set(input.map((n) => id(n)))].sort((a, b) => a - b);
}

// An installation-wide catalog can include definitions and options belonging
// to other projects. Never merge those labels or defaults into this one.
function projectOptions(row: Row, project: number): Row | undefined {
  let configs = row.configs;
  if (typeof configs === "string") {
    try {
      configs = JSON.parse(configs);
    } catch {
      throw new RailError("invalid_field");
    }
  }
  if (configs == null || (Array.isArray(configs) && !configs.length))
    return object(row.options ?? {});
  if (!Array.isArray(configs)) throw new RailError("invalid_field");
  if (configs.length > 10_000) throw new RailError("import_limit");
  const global: Row[] = [];
  const own: Row[] = [];
  for (const raw of configs) {
    const config = object(raw);
    const context = object(config.context);
    if (flag(context.is_global ?? false)) global.push(config);
    else if (ids(context.project_ids).includes(project)) own.push(config);
  }
  const matches = own.length ? own : global;
  const first = matches[0];
  if (!first) return;
  const options = object(first.options ?? {});
  for (const config of matches)
    if (!isDeepStrictEqual(config.options ?? {}, options)) throw new RailError("invalid_field");
  return options;
}

function choices(reader: TestRailReader, value: unknown) {
  const entries = new Map<number, string>();
  function add(rawId: unknown, rawLabel: unknown) {
    const key = id(rawId);
    const label = checkedLabel(reader, rawLabel, 5000, "invalid_field");
    if (entries.has(key) && entries.get(key) !== label) throw new RailError("invalid_field");
    entries.set(key, label);
  }
  if (typeof value === "string") {
    // Each line begins with the option ID. A label can contain further commas.
    const lines = value.split(/\r\n?|\n/, 10_001);
    if (lines.length > 10_000) throw new RailError("import_limit");
    for (const line of lines) {
      if (!line.trim()) continue;
      const comma = line.indexOf(",");
      if (comma < 1) throw new RailError("invalid_field");
      add(line.slice(0, comma).trim(), line.slice(comma + 1));
    }
  } else if (Array.isArray(value)) {
    if (value.length > 10_000) throw new RailError("import_limit");
    for (const row of value) {
      const item = object(row);
      add(item.id, item.label ?? item.name);
    }
  } else throw new RailError("invalid_field");
  return [...entries].map(([id, label]) => ({ id, label }));
}

// TestHistory custom field values are strings. Do not lose false or zero and
// do not silently coerce arbitrary objects to "[object Object]".
export function railFieldValue(
  reader: TestRailReader,
  field: SourceField,
  value: unknown
): string | undefined {
  if (
    value == null ||
    value === "" ||
    (field.typeId === 12 && Array.isArray(value) && !value.length)
  )
    return;
  const reason = "invalid_field_value";
  let result: unknown;
  switch (field.typeId) {
    case 1:
    case 3:
    case 4:
    case 8: // Date strings depend on the TestRail API user's locale.
      result = value;
      break;
    case 2:
      result = String(integer(value, reason));
      break;
    case 5:
      result = flag(value, reason) ? "Да" : "Нет";
      break;
    case 6:
    case 12: {
      const values = field.typeId === 6 ? [value] : value;
      if (!Array.isArray(values)) throw new RailError(reason);
      if (values.length > 10_000) throw new RailError("import_limit");
      const selected = new Set(values.map((item) => id(item, reason)));
      const labels: string[] = [];
      let length = 0;
      // Use configured option order even when API pages reorder selected IDs.
      for (const option of field.options ?? []) {
        if (!selected.delete(option.id)) continue;
        length += option.label.length + (labels.length ? 2 : 0);
        if (length > 5000) throw new RailError(reason);
        labels.push(option.label);
      }
      if (selected.size) throw new RailError(reason);
      result = labels.join(", ");
      break;
    }
    case 7:
    case 9:
      result = "#" + id(value, reason);
      break;
    default:
      throw new RailError("unsupported_field");
  }
  return checkedText(reader, result, 5000, reason);
}

export function sourceField(
  reader: TestRailReader,
  row: Row,
  project: number
): SourceField | undefined {
  if (row.project_id != null && id(row.project_id) !== project) return;
  if (row.is_active != null && !flag(row.is_active)) return;
  const options = projectOptions(row, project);
  if (!options) return;
  const fieldId = id(row.id);
  const typeId = id(row.type_id);
  const systemName = checkedLabel(
    reader,
    row.system_name ?? (typeof row.name === "string" ? "custom_" + row.name : undefined),
    200,
    "invalid_field"
  );
  if (!/^custom_[A-Za-z0-9_]+$/.test(systemName)) throw new RailError("invalid_field");
  const field: SourceField = {
    fieldId,
    typeId,
    systemName,
    label: checkedLabel(reader, row.label ?? row.name ?? systemName, 120, "invalid_field"),
    required: flag(options.is_required ?? false)
  };
  if (row.description != null && row.description !== "")
    field.description = checkedText(reader, row.description, 5000, "invalid_field");
  const includeAll = row.include_all == null ? undefined : flag(row.include_all);
  if (includeAll !== true) {
    const templates = ids(row.template_ids ?? []);
    if (templates.length || includeAll === false) field.templateIds = templates;
  }
  if ((typeId === 6 || typeId === 12) && options.items != null)
    field.options = choices(reader, options.items);
  // Structured steps, BDD and system-controlled fields are not scalar defaults.
  if ((typeId <= 9 || typeId === 12) && options.default_value != null) {
    const value = railFieldValue(reader, field, options.default_value);
    if (value !== undefined) field.defaultValue = value;
  }
  return field;
}
