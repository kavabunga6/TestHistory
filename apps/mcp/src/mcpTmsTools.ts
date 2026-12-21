import type { TmsMcpTool } from "@testhistory/contracts";
import type { ToolDefinition } from "./mcpTypes.js";

const text = (maxLength: number) => ({ type: "string", maxLength });
const nonBlank = (maxLength: number) => ({ ...text(maxLength), minLength: 1, pattern: "\\S" });
const oneOf = (...values: string[]) => ({ type: "string", enum: values });
const list = (items: unknown, maxItems: number) => ({ type: "array", items, maxItems });
const object = (properties: Record<string, unknown>, required: string[] = []) => ({
  type: "object" as const,
  additionalProperties: false as const,
  properties,
  ...(required.length ? { required } : {})
});
const id = { ...nonBlank(200), pattern: "^(?!\\.{1,2}$)\\S(?:.*\\S)?$" };
export const tmsId = { ...id, maxLength: 2048 };
const name = nonBlank(200);
const date = { ...text(10), format: "date" };
const lifecycle = oneOf("open", "closed");
const planStatus = oneOf("active", "disabled", "archived");
const workflowStatus = oneOf("draft", "active", "deprecated", "archived");
const thql = nonBlank(4000);
const selector = {
  ...object({
    testCaseIds: { ...list(nonBlank(2048), 10000), minItems: 1 },
    thql,
    tags: { ...list(nonBlank(100), 200), minItems: 1 }
  }),
  minProperties: 1,
  description:
    "Use testCaseIds for a fixed set, thql or tags for a live selection. Preview before creating a run."
};
const plan = {
  name,
  selector,
  description: text(4000),
  launchNameTemplate: text(300),
  status: planStatus
};
const page = {
  limit: { type: "integer", minimum: 1, maximum: 200, default: 20 },
  cursor: { ...text(20), pattern: "^\\d+$" }
};
const apiUrl = {
  ...nonBlank(2048),
  description:
    "REST origin. Writes and authenticated calls must use the configured TESTHISTORY_API_URL."
};

const stepIndex = { type: "integer", minimum: 0, maximum: 499 };
const caseFields = {
  caseFiles: {
    ...list(
      {
        oneOf: [
          object({ id: { type: "string", format: "uuid" }, stepIndex }, ["id"]),
          object(
            {
              name: nonBlank(255),
              mediaType: text(127),
              base64: {
                ...nonBlank(4 * Math.ceil((5 * 1024 * 1024) / 3)),
                pattern: "^[a-zA-Z0-9+/]+={0,2}$"
              },
              stepIndex
            },
            ["name", "mediaType", "base64"]
          )
        ]
      },
      10
    ),
    description:
      "Requires confirm: true. Supply the entire list, retaining existing files by id. Omit stepIndex for a case-level file. Step numbers start at zero. New files require base64 data, never a path. Limit 5 MiB per file, 10 MiB total."
  },
  name: nonBlank(500),
  workflowStatus,
  tags: list(nonBlank(500), 500),
  members: list(nonBlank(500), 500),
  description: text(50000),
  precondition: text(50000),
  manualSteps: list(
    object({ action: nonBlank(50000), expected: text(50000) }, ["action", "expected"]),
    500
  ),
  scenario: text(50000),
  expectedResult: text(50000),
  automationId: {
    ...text(2048),
    description:
      "Link a manual case to an imported test in the same project. Empty string unlinks it."
  },
  automationIds: {
    ...list(nonBlank(2048), 50),
    uniqueItems: true,
    description:
      "Ordered list of imported tests in this project. The first is primary. Replaces all links, including automationId. Use [] to unlink all."
  },
  caseProperties: object({
    section: nonBlank(200),
    template: oneOf("steps", "text", "checklist"),
    type: nonBlank(100),
    priority: oneOf("low", "medium", "high", "critical"),
    assignee: nonBlank(200),
    estimate: nonBlank(60),
    references: list(nonBlank(1000), 50),
    automationType: nonBlank(100),
    automationStatus: oneOf("evaluate", "planned", "in_progress", "automated", "not_planned")
  }),
  customFields: {
    type: "object",
    maxProperties: 100,
    propertyNames: { ...nonBlank(120), not: { enum: ["__proto__", "constructor", "prototype"] } },
    additionalProperties: text(5000)
  }
};

const confirm = { type: "boolean", const: true };
const libraryContent = object(
  {
    manualSteps: caseFields.manualSteps,
    description: caseFields.description,
    precondition: caseFields.precondition,
    expectedResult: caseFields.expectedResult,
    tags: list(text(500), 200),
    caseProperties: caseFields.caseProperties,
    customFields: caseFields.customFields
  },
  ["manualSteps"]
);

export const caseSearchFields = {
  apiUrl,
  projectId: tmsId,
  q: nonBlank(4000),
  query: { ...nonBlank(4000), description: "Alias for q." },
  thql,
  aql: { ...thql, description: "Legacy alias for thql. Use THQL syntax." },
  view: oneOf("current", "manual", "automated", "archived", "automation-targets"),
  folder: {
    ...text(200),
    description: "Section path and its descendants. Use an empty string for unfiled cases."
  },
  includeFolders: {
    type: "boolean",
    description: "Include project folder paths and match counts."
  },
  workflowStatus,
  status: oneOf("passed", "failed", "broken", "skipped", "unknown"),
  tag: nonBlank(500),
  sort: oneOf("name", "lastStatus", "passRate", "flakyScore", "lastSeenAt", "totalResults"),
  order: oneOf("asc", "desc"),
  ...page,
  limit: { type: "integer", minimum: 1, maximum: 500 },
  offset: { type: "integer", minimum: 0 }
};

function tool(description: string, fields: Record<string, unknown>, required: string[] = []) {
  return {
    description,
    inputSchema: object({ apiUrl, projectId: tmsId, ...fields }, ["projectId", ...required])
  };
}

export const tmsDefinitions = {
  "testhistory.automation-coverage.get": tool(
    "Read automation coverage of active and draft manual cases. Each case with linked automated tests counts once. THQL scopes totals, daily history and the case list. Only the list is affected by filter, q, sort, order and pagination.",
    {
      days: { type: "integer", enum: [7, 30, 90], default: 30 },
      thql: {
        ...thql,
        description:
          'Case metadata expression evaluated on current and historical revisions at UTC day end, e.g. priority = "high". Use linked for automation links. Result fields are unsupported.'
      },
      filter: { ...oneOf("all", "linked", "unlinked"), default: "all" },
      q: {
        ...text(2048),
        description: "Search by case name, case ID or linked automated test ID."
      },
      sort: {
        ...oneOf("name", "id", "priority", "section", "assignee", "automationCount"),
        default: "name"
      },
      order: { ...oneOf("asc", "desc"), default: "asc" },
      limit: { type: "integer", minimum: 1, maximum: 500, default: 100 },
      offset: { type: "integer", minimum: 0, default: 0 }
    }
  ),
  "testhistory.test-case.create": tool(
    "Create a manual test case, optionally linked to one or more imported automated tests.",
    { ...caseFields, confirm },
    ["name"]
  ),
  "testhistory.test-case.update": tool(
    "Patch a test case. Omitted fields are preserved. Supplied lists, customFields and caseProperties replace the complete value. Use workflowStatus archived to archive or active/draft to restore.",
    {
      testCaseId: tmsId,
      expectedUpdatedAt: {
        ...nonBlank(64),
        description: "Use testCase.updatedAt from test-case.get to reject conflicting writes."
      },
      confirm,
      ...caseFields,
      allureId: text(500),
      layer: text(200),
      links: list(object({ name: text(500), url: nonBlank(2000), type: text(100) }, ["url"]), 500),
      issues: list(nonBlank(500), 500),
      testKeys: list(nonBlank(500), 500),
      relations: list(nonBlank(500), 500)
    },
    ["testCaseId"]
  ),
  "testhistory.case-library.find": tool(
    "List project templates and reusable steps, including archived entries.",
    page
  ),
  "testhistory.case-library.create": tool(
    "Save a template or a reusable step after confirmation. A step takes exactly one manualStep and no other content.",
    { name, kind: oneOf("step", "template"), content: libraryContent, confirm },
    ["name", "kind", "content", "confirm"]
  ),
  "testhistory.case-library.update": tool(
    "Rename, replace the entire content, archive or restore a library entry after confirmation.",
    { itemId: id, name, content: libraryContent, archived: { type: "boolean" }, confirm },
    ["itemId", "confirm"]
  ),
  "testhistory.test-case-revisions.find": tool(
    "List authoring revisions for a test case and the fields changed by each edit.",
    { testCaseId: tmsId, ...page },
    ["testCaseId"]
  ),
  "testhistory.test-case-revision.get": tool(
    "Read one stored test case revision with its field snapshot.",
    { testCaseId: tmsId, revisionId: id },
    ["testCaseId", "revisionId"]
  ),
  "testhistory.thql-filters.find": tool(
    "List visible saved THQL filters for test cases in one project.",
    page
  ),
  "testhistory.thql-filter.create": tool(
    "Save a project-wide test-case filter. Requires project settings write permission.",
    { name, query: thql, description: text(4000) },
    ["name", "query"]
  ),
  "testhistory.thql-filter.delete": tool(
    "Delete a saved project-wide test-case filter after verifying its project and scope. Requires explicit confirmation.",
    { filterId: id, confirm: { type: "boolean", const: true } },
    ["filterId", "confirm"]
  ),
  "testhistory.test-plans.find": tool(
    "List project test plans with optional status and pagination.",
    { ...page, status: planStatus }
  ),
  "testhistory.test-plan.get": tool(
    "Read a saved test plan and its selector. For static IDs use testCaseIdsPage.nextCursor to read the entire list before updating it.",
    { planId: id, ...page },
    ["planId"]
  ),
  "testhistory.test-plan.preview": tool(
    "Resolve a selector without saving a plan or creating a run. Returns a page of matching cases.",
    { selector, ...page },
    ["selector"]
  ),
  "testhistory.test-plan.create": tool(
    "Create a static or dynamic test plan. The selector is evaluated when a run starts.",
    plan,
    ["name", "selector"]
  ),
  "testhistory.test-plan.update": tool(
    "Update plan fields, replace its selector or set status to archived.",
    { planId: id, ...plan },
    ["planId"]
  ),
  "testhistory.test-runs.find": tool(
    "List manual run summaries, optionally for a milestone. Use test-run.get to page through cases.",
    { milestoneId: id, ...page }
  ),
  "testhistory.test-run.get": tool(
    "Read a manual run and a page of its frozen case set and results.",
    { runId: id, ...page },
    ["runId"]
  ),
  "testhistory.test-run.create": tool(
    "Create a run with a frozen case set from exactly one source: testPlanId or selector.",
    { name, testPlanId: id, selector, milestoneId: id },
    ["name"]
  ),
  "testhistory.test-run.update": tool(
    "Record a result or comment for caseId, close/reopen a run or change milestoneId (null clears it). Reopen a closed run separately.",
    {
      runId: id,
      status: lifecycle,
      milestoneId: { anyOf: [id, { type: "null" }] },
      caseId: tmsId,
      result: oneOf("untested", "passed", "failed", "blocked", "skipped", "retest"),
      comment: text(10000)
    },
    ["runId"]
  ),
  "testhistory.milestones.find": tool("List project milestones.", page),
  "testhistory.milestone.create": tool(
    "Create a milestone with an optional YYYY-MM-DD due date.",
    { name, description: text(10000), dueDate: date },
    ["name"]
  ),
  "testhistory.milestone.update": tool(
    "Update a milestone, close or reopen it. A null dueDate clears the date.",
    {
      milestoneId: id,
      name,
      description: text(10000),
      dueDate: { anyOf: [date, { type: "null" }] },
      status: lifecycle
    },
    ["milestoneId"]
  )
} satisfies Record<TmsMcpTool, Omit<ToolDefinition, "name">>;

export const tmsTools: ToolDefinition[] = Object.entries(tmsDefinitions).map(
  ([name, definition]) => ({ name, ...definition })
);
