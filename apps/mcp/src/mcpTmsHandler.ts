import Ajv from "ajv";
import { tmsMcpRoutes, type TmsMcpTool } from "@testhistory/contracts";
import { fetchApiValue } from "./mcpApiClient.js";
import { summarizeHistoryRead } from "./mcpLaunchResourceSummaries.js";
import { paginateItems } from "./mcpPagination.js";
import { compactOptions } from "./mcpReadOptions.js";
import { jsonTextResult } from "./mcpResponses.js";
import { invalidParams } from "./mcpRpcUtils.js";
import { tools } from "./mcpTools.js";
import type { JsonRpcResponse } from "./mcpTypes.js";
import {
  arrayField,
  isApiStatusPayload,
  isRecord,
  omitKeys,
  optionalString,
  withQuery
} from "./mcpValueUtils.js";

const reads = {
  "testhistory.test-cases.list": "/api/v1/test-cases",
  "testhistory.test-cases.find": "/api/v1/test-cases",
  "testhistory.test-case.get": "/api/v1/test-cases/{testCaseId}",
  "testhistory.test-case.history": "/api/v1/test-cases/{testCaseId}/history"
};
type ToolName = TmsMcpTool | keyof typeof reads;
type Input = Record<string, unknown>;

export function isTmsTool(name: string): name is ToolName {
  return Object.hasOwn(tmsMcpRoutes, name) || Object.hasOwn(reads, name);
}

// Only compile our own static tool schemas. Do not coerce, remove or default
// arguments: a silently dropped selector or patch field can change a write.
const validator = new Ajv({ ownProperties: true, format: "full" });
const validators = new Map(
  tools
    .filter((tool) => isTmsTool(tool.name))
    .map((tool) => [tool.name, validator.compile(tool.inputSchema)])
);

function validate(name: ToolName, args: Input) {
  const check = validators.get(name);
  if (!check || !check(args)) {
    const error = check?.errors?.[0];
    return "Invalid TMS arguments" + (error ? " " + error.schemaPath + " " + error.message : "");
  }
  if (args.query !== undefined && args.q !== undefined) return "Provide q or query, not both";
  if (args.caseFiles !== undefined && args.confirm !== true)
    return "Confirm the complete caseFiles replacement with confirm: true";
  if (args.thql !== undefined && args.aql !== undefined) return "Provide thql or aql, not both";
  if (args.cursor !== undefined && args.offset !== undefined)
    return "Provide cursor or offset, not both";
  if (name === "testhistory.case-library.create" && args.kind === "step") {
    const content = args.content as Input;
    if (Object.keys(content).length !== 1 || arrayField(content, "manualSteps").length !== 1)
      return "A reusable step requires exactly one step and no other content";
  }
  if (name === "testhistory.test-run.create" && Boolean(args.selector) === Boolean(args.testPlanId))
    return "Provide exactly one of testPlanId or selector";
  if (
    name === "testhistory.test-run.update" &&
    Boolean(args.caseId) !== (args.result !== undefined || args.comment !== undefined)
  )
    return "Provide caseId together with a result or comment";
  return undefined;
}

function requestFor(name: ToolName, args: Input) {
  const [method, template] = Object.hasOwn(reads, name)
    ? (["GET", reads[name as keyof typeof reads]] as const)
    : tmsMcpRoutes[name as TmsMcpTool];
  const body = omitKeys(args, ["apiUrl", "confirm", "cursor", "limit"]);
  const path = template.replace(/\{(\w+)\}/g, (_, key: string) => {
    delete body[key];
    return encodeURIComponent(String(args[key]));
  });
  const query: Record<string, string | undefined> = {};
  if (template.startsWith("/api/v1/test-cases") && method !== "POST") {
    query.projectId = optionalString(args.projectId);
    delete body.projectId;
  }
  if (name === "testhistory.automation-coverage.get") {
    for (const key of ["days", "thql", "filter", "q", "sort", "order", "limit", "offset"]) {
      if (args[key] !== undefined) query[key] = String(args[key]);
    }
  } else if (name === "testhistory.test-cases.find" || name === "testhistory.test-cases.list") {
    query.thql = optionalString(args.thql ?? args.aql);
    query.q = optionalString(args.q ?? args.query);
    for (const key of [
      "view",
      "folder",
      "includeFolders",
      "workflowStatus",
      "status",
      "tag",
      "sort",
      "order",
      "limit",
      "offset",
      "cursor"
    ]) {
      if (args[key] !== undefined) query[key] = String(args[key]);
    }
  } else if (name === "testhistory.test-case.history" || name === "testhistory.test-plans.find") {
    query.limit = String(compactOptions(args).limit);
    query.cursor = optionalString(args.cursor);
    query.status = optionalString(args.status);
  } else if (name === "testhistory.test-runs.find") {
    query.milestoneId = optionalString(args.milestoneId);
  } else if (name === "testhistory.thql-filters.find") {
    query.projectId = String(args.projectId);
    query.entity = "testCases";
  } else if (name === "testhistory.thql-filter.create") {
    body.scope = "project";
    body.entity = "testCases";
  }
  return {
    method,
    path: withQuery(path, query),
    hasChanges: Object.keys(body).some((key) => key !== "expectedUpdatedAt"),
    body: method === "POST" || method === "PATCH" ? JSON.stringify(body) : undefined
  };
}

function planResponse(plan: unknown, options: ReturnType<typeof compactOptions>) {
  if (!isRecord(plan) || !isRecord(plan.selector) || !Array.isArray(plan.selector.testCaseIds))
    return plan;
  const page = paginateItems(plan.selector.testCaseIds, options);
  return {
    ...plan,
    selector: { ...plan.selector, testCaseIds: page.items },
    testCaseIdsPage: page.metadata
  };
}

function projectResponse(name: ToolName, value: unknown, args: Input): unknown {
  const options = compactOptions(args);
  if (name === "testhistory.test-case.history") return summarizeHistoryRead(value, options);
  if (!isRecord(value) || isApiStatusPayload(value)) return value;
  if (name === "testhistory.test-plans.find") {
    const firstPage = compactOptions({});
    return {
      ...value,
      items: arrayField(value, "items").map((item) => planResponse(item, firstPage))
    };
  }
  if (name.startsWith("testhistory.test-plan.") && name !== "testhistory.test-plan.preview") {
    return planResponse(value, options);
  }
  if (
    name === "testhistory.test-case.get" &&
    Array.isArray(value.history) &&
    value.history.length > 100
  ) {
    const page = paginateItems(value.history, { ...options, limit: 100 });
    return { ...value, history: page.items, historyPage: page.metadata };
  }
  if (
    [
      "testhistory.test-runs.find",
      "testhistory.case-library.find",
      "testhistory.test-case-revisions.find",
      "testhistory.test-plan.preview",
      "testhistory.milestones.find",
      "testhistory.thql-filters.find"
    ].includes(name)
  ) {
    const page = paginateItems(arrayField(value, "items"), options);
    const items = page.items.map((item) =>
      name === "testhistory.test-runs.find" && isRecord(item)
        ? { ...omitKeys(item, ["cases"]), totalCases: arrayField(item, "cases").length }
        : item
    );
    return { ...value, items, page: page.metadata };
  }
  if (Array.isArray(value.cases)) {
    const page = paginateItems(value.cases, options);
    return { ...value, cases: page.items, casesPage: page.metadata };
  }
  return value;
}

function scrub(value: unknown, token: string | undefined): unknown {
  if (typeof value === "string") {
    if (
      (token && value.includes(token)) ||
      /(?:\bBearer\s+\S+|(?:password|secret|token|authorization|cookie|api[_-]?key|signature|signedurl|[?&]sig)\s*["']?\s*[:=]|https?:\/\/[^/\s@]+@|(?:storage|minio|blob|s3|file):\/\/|[a-z]:\\|\/(?:var|home|tmp|Users)\/)/i.test(
        value
      )
    )
      return "[redacted]";
    return value;
  }
  if (Array.isArray(value)) return value.map((item) => scrub(item, token));
  if (!isRecord(value)) return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(
        ([key]) =>
          !/^(?:__proto__|constructor|prototype|raw|blob|bytes|base64|buffer|payload|storage.*|signed.*|downloadUrl|artifactUrl|.*path)$/i.test(
            key
          ) && !(token && key.includes(token))
      )
      .map(([key, item]) => [key, scrub(item, token)])
  );
}

export async function callTmsTool(
  id: string | number | null,
  name: ToolName,
  args: Input
): Promise<JsonRpcResponse> {
  const invalid = validate(name, args);
  if (invalid) return invalidParams(id, invalid);
  const token = process.env.TESTHISTORY_MCP_API_TOKEN?.trim();
  if (token && !args.projectId)
    return invalidParams(id, "projectId is required for authenticated requests");

  // A tool call cannot redirect a configured credential or issue writes to
  // a caller-selected backend. The API decides permission and project access.
  let origin: string;
  let request: ReturnType<typeof requestFor>;
  try {
    const apiUrl = process.env.TESTHISTORY_API_URL?.trim();
    const configured = new URL(apiUrl || "http://127.0.0.1:18080");
    const selected = args.apiUrl ? new URL(String(args.apiUrl)) : configured;
    request = requestFor(name, args);
    if (request.method === "PATCH" && !request.hasChanges)
      return invalidParams(id, "No fields to update");
    if (request.method !== "GET" && name !== "testhistory.test-plan.preview" && !apiUrl && !token)
      return invalidParams(id, "Configure TESTHISTORY_API_URL or a project token before writing");
    if (
      !["https:", "http:"].includes(selected.protocol) ||
      selected.username ||
      selected.password ||
      ((token || request.method !== "GET") && configured.origin !== selected.origin)
    )
      return invalidParams(id, "Use the configured TestHistory API origin");
    origin = selected.origin;
  } catch {
    return invalidParams(id, "Invalid API URL or identifier");
  }
  const headers: Record<string, string> = token ? { Authorization: "Bearer " + token } : {};
  const get = (path: string) => fetchApiValue(origin, path, { headers, redirect: "error" });

  function reply(value: unknown) {
    if (isApiStatusPayload(value)) {
      const error = value as Input;
      return jsonTextResult(
        id,
        scrub(
          {
            status: error.status,
            code: error.code,
            message:
              error.status === "unavailable"
                ? "TestHistory API unavailable"
                : "TestHistory API request failed",
            permissionDenied: error.permissionDenied
          },
          token
        )
      );
    }
    const result = scrub(projectResponse(name, value, args), token);
    // REST folder paths are case section labels. Keep removing file/storage paths
    // everywhere else, including fields nested in revision snapshots.
    if (
      args.includeFolders &&
      isRecord(result) &&
      isRecord(value) &&
      Array.isArray(value.folders)
    ) {
      result.folders = value.folders.flatMap((item) =>
        isRecord(item) && typeof item.path === "string" && typeof item.count === "number"
          ? [{ path: scrub(item.path, token), count: item.count }]
          : []
      );
    }
    return jsonTextResult(id, result);
  }

  if (name === "testhistory.thql-filter.delete") {
    // DELETE has no project path, so verify membership against the authorized
    // filter list first. Never remove a global, personal or cross-project filter.
    const filters = await get(
      withQuery("/api/v1/thql/filters", { projectId: String(args.projectId), entity: "testCases" })
    );
    if (isApiStatusPayload(filters)) return reply(filters);
    if (
      !isRecord(filters) ||
      !arrayField(filters, "items").some(
        (item) =>
          isRecord(item) &&
          item.id === args.filterId &&
          item.entity === "testCases" &&
          item.scope === "project" &&
          item.projectId === args.projectId
      )
    )
      return invalidParams(id, "Filter not found in this project");
  }
  if (request.method === "GET") return reply(await get(request.path));
  return reply(
    await fetchApiValue(origin, request.path, {
      method: request.method,
      redirect: "error",
      headers: request.body ? { ...headers, "content-type": "application/json" } : headers,
      ...(request.body ? { body: request.body } : {})
    })
  );
}
