import type { TestCaseAuthoring } from "@testhistory/domain";
import type { TestCaseProperties } from "@testhistory/contracts";

const text = (maxLength: number) => ({ type: "string", minLength: 1, maxLength, pattern: "\\S" });

export const casePropertiesSchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    section: text(200),
    template: { type: "string", enum: ["steps", "text", "checklist"] },
    type: text(100),
    priority: { type: "string", enum: ["low", "medium", "high", "critical"] },
    assignee: text(200),
    estimate: text(60),
    references: { type: "array", maxItems: 50, items: text(1000) },
    automationType: text(100),
    automationStatus: {
      type: "string",
      enum: ["evaluate", "planned", "in_progress", "automated", "not_planned"]
    }
  } satisfies Record<keyof TestCaseProperties, unknown>
};

function isText(value: unknown) {
  return typeof value === "string" && !/\0|\p{Cs}/u.test(value);
}

function object(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function caseContentError(body: unknown) {
  if (!object(body)) return "Expected an object";
  for (const key of ["name", "description", "expectedResult", "precondition", "scenario"]) {
    if (body[key] !== undefined && !isText(body[key])) return "Invalid text for " + key;
  }
  for (const key of ["tags", "members"]) {
    const values = body[key];
    if (values !== undefined && (!Array.isArray(values) || !values.every(isText)))
      return "Invalid list for " + key;
  }
  const { manualSteps, customFields, caseProperties: properties } = body;
  if (
    manualSteps !== undefined &&
    (!Array.isArray(manualSteps) ||
      manualSteps.some(
        (step) =>
          !object(step) ||
          !isText(step.action) ||
          !isText(step.expected) ||
          Object.keys(step).length !== 2
      ))
  )
    return "Invalid manual step";
  if (
    customFields !== undefined &&
    (!object(customFields) ||
      Object.entries(customFields).some(
        ([key, value]) =>
          !key.trim() ||
          key.length > 120 ||
          /[\p{Cc}\p{Cs}]/u.test(key) ||
          ["__proto__", "prototype", "constructor"].includes(key) ||
          typeof value !== "string" ||
          value.length > 5000 ||
          !isText(value)
      ))
  )
    return "Invalid custom field name or value";
  if (
    properties !== undefined &&
    (!object(properties) ||
      Object.entries(properties).some(
        ([key, value]) =>
          !Object.hasOwn(casePropertiesSchema.properties, key) ||
          (key === "references" ? !Array.isArray(value) || !value.every(isText) : !isText(value))
      ))
  )
    return "Invalid caseProperties key or value";
}

export type AutomationLinks = Pick<TestCaseAuthoring, "automationId" | "automationIds">;

export function automationIds(record: AutomationLinks) {
  return record.automationIds ?? (record.automationId ? [record.automationId] : []);
}

// Sections on cases and imported empty folders share the same path rules.
export function folderPath(section = "") {
  return section
    .split("/")
    .map((part) => part.trim())
    .filter(Boolean)
    .join("/");
}
