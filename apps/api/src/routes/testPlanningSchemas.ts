import type { FastifyReply, FastifyRequest } from "fastify";
import { maxCaseThqlLength } from "./caseSelector.js";
import { maxRunCases } from "../testManagement/limits.js";

const id = { type: "string", minLength: 1, maxLength: 200, pattern: "\\S" };
const name = id;
const caseId = { type: "string", minLength: 1, maxLength: 2048 };
const status = { type: "string", enum: ["open", "closed"] };
const text = { type: "string", maxLength: 10_000 };
const dueDate = { type: "string", format: "date", pattern: "^(?!0000)[0-9]{4}-[0-9]{2}-[0-9]{2}$" };
export const projectParams = {
  type: "object",
  required: ["projectId"],
  properties: { projectId: { type: "string", minLength: 1 } }
} as const;

export const selectorSchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    thql: { type: "string", minLength: 1, maxLength: maxCaseThqlLength, pattern: "\\S" },
    testCaseIds: {
      type: "array",
      minItems: 1,
      maxItems: maxRunCases,
      items: { ...caseId, pattern: "\\S" }
    },
    tags: {
      type: "array",
      minItems: 1,
      maxItems: 200,
      items: { type: "string", minLength: 1, maxLength: 100, pattern: "\\S" }
    }
  }
} as const;

// Check the original selector before Fastify strips unknown keys or coerces
// scalars. Dropping a filter would silently broaden the saved plan or run.
export async function validateSelectorInput(request: FastifyRequest, reply: FastifyReply) {
  const selector = (request.body as { selector?: unknown } | undefined)?.selector;
  if (selector === undefined) return;
  const nonBlank = (value: unknown) => typeof value === "string" && Boolean(value.trim());
  if (
    !selector ||
    typeof selector !== "object" ||
    Array.isArray(selector) ||
    Object.entries(selector).some(([key, value]) => {
      if (key === "thql") return !nonBlank(value);
      if (key !== "testCaseIds" && key !== "tags") return true;
      return !Array.isArray(value) || !value.every(nonBlank);
    })
  ) {
    return reply.code(400).send({ message: "Invalid selector field or value" });
  }
}

function objectBody(properties: Record<string, unknown>, required: string[] = []) {
  return { type: "object", additionalProperties: false, minProperties: 1, required, properties };
}

function itemParams(key: string) {
  return {
    type: "object",
    required: ["projectId", key],
    properties: { ...projectParams.properties, [key]: id }
  };
}

export const planPreviewSchema = {
  tags: ["test-plans"],
  params: projectParams,
  body: objectBody({ selector: selectorSchema }, ["selector"])
};

export const runListSchema = {
  tags: ["test-runs"],
  params: projectParams,
  querystring: { type: "object", additionalProperties: false, properties: { milestoneId: id } }
};
export const runCreateSchema = {
  tags: ["test-runs"],
  params: projectParams,
  body: objectBody(
    {
      name,
      testPlanId: id,
      milestoneId: id,
      selector: selectorSchema,
      suiteId: id,
      baselineId: id,
      configurationIds: { type: "array", maxItems: 100, uniqueItems: true, minItems: 1, items: id }
    },
    ["name"]
  )
};
export const runItemSchema = { tags: ["test-runs"], params: itemParams("runId") };
export const runPatchSchema = {
  ...runItemSchema,
  body: objectBody({
    status,
    milestoneId: { ...id, nullable: true },
    caseId,
    result: {
      type: "string",
      enum: ["untested", "passed", "failed", "blocked", "skipped", "retest"]
    },
    files: {
      type: "array",
      minItems: 1,
      maxItems: 10,
      items: objectBody(
        { name, contentBase64: { type: "string", minLength: 4, maxLength: 2796204 } },
        ["name", "contentBase64"]
      )
    },
    comment: text
  })
};

export const milestoneListSchema = { tags: ["milestones"], params: projectParams };
export const milestoneCreateSchema = {
  ...milestoneListSchema,
  body: objectBody({ name, dueDate, description: text }, ["name"])
};
export const milestonePatchSchema = {
  tags: ["milestones"],
  params: itemParams("milestoneId"),
  body: objectBody({ name, status, dueDate: { ...dueDate, nullable: true }, description: text })
};
