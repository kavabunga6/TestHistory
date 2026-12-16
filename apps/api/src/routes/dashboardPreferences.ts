import type { DashboardPreferencesUpdate } from "@testhistory/contracts";
import type { FastifyError, FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { getRequestUserPrincipal } from "../requestAuthContext.js";
import type { AppStore } from "../store.js";
import { authorizeProjectVisibilityRead } from "./project-auth.js";

type Route = { Params: { projectId: string } };
const params = {
  type: "object",
  required: ["projectId"],
  properties: { projectId: { type: "string", minLength: 1 } }
};
const text = (maxLength: number) => ({ type: "string", maxLength });
const requiredText = (limit: number) => ({ ...text(limit), minLength: 1, pattern: "\\S" });
const identifier = {
  ...text(120),
  pattern: "^(?!constructor$|prototype$)[A-Za-z0-9][A-Za-z0-9_.:-]{0,119}$"
};
const dictionary = (maxProperties: number, entry: object) => ({
  type: "object",
  maxProperties,
  propertyNames: identifier,
  additionalProperties: entry
});
const setting = {
  type: "object",
  additionalProperties: false,
  required: ["title", "thql", "options", "columns"],
  properties: {
    title: requiredText(120),
    thql: text(4000),
    options: dictionary(32, text(256)),
    columns: { type: "array", maxItems: 64, uniqueItems: true, items: identifier }
  }
};
const widget = {
  type: "object",
  additionalProperties: false,
  required: ["id", "kind", "title", "entity", "metric", "groupBy", "thql"],
  properties: {
    id: identifier,
    kind: { type: "string", enum: ["metric", "bar", "donut", "table", "line"] },
    title: requiredText(200),
    entity: text(120),
    metric: text(120),
    groupBy: text(120),
    thql: requiredText(2000)
  }
};
const update = {
  type: "object",
  additionalProperties: false,
  required: ["revision", "settings", "widgets"],
  properties: {
    revision: { type: "integer", minimum: 0, maximum: 2147483646 },
    settings: dictionary(100, setting),
    widgets: { type: "array", nullable: true, maxItems: 100, items: widget }
  }
};

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function string(value: unknown): value is string {
  // PostgreSQL JSONB rejects NUL and unpaired surrogates.
  return typeof value === "string" && !/\0|\p{Cs}/u.test(value);
}
function exact(value: unknown, keys: string[]): value is Record<string, unknown> {
  return (
    object(value) &&
    Object.keys(value).length === keys.length &&
    keys.every((key) => Object.hasOwn(value, key))
  );
}

// Fastify normally coerces scalars and removes additional properties. A full
// replacement must fail rather than silently dropping a field or changing a type.
function validInput(body: unknown) {
  if (!exact(body, update.required) || !Number.isInteger(body.revision) || !object(body.settings))
    return false;
  for (const draft of Object.values(body.settings)) {
    if (
      !exact(draft, setting.required) ||
      !string(draft.title) ||
      !string(draft.thql) ||
      !object(draft.options) ||
      !Object.values(draft.options).every(string) ||
      !Array.isArray(draft.columns) ||
      !draft.columns.every(string)
    )
      return false;
  }
  if (body.widgets === null) return true;
  if (!Array.isArray(body.widgets)) return false;
  const ids = new Set<string>();
  for (const item of body.widgets) {
    if (
      !exact(item, widget.required) ||
      !Object.values(item).every(string) ||
      !string(item.id) ||
      ids.has(item.id)
    )
      return false;
    ids.add(item.id);
  }
  return true;
}

function invalid(reply: FastifyReply) {
  return reply.code(400).send({ message: "Invalid dashboard preferences", redacted: true });
}

function handleError(error: FastifyError, request: FastifyRequest, reply: FastifyReply) {
  if (error.validation || (error instanceof SyntaxError && request.body === undefined)) {
    return invalid(reply);
  }
  if (error.statusCode && error.statusCode < 500) return reply.send(error);
  request.log.error({ code: error.code }, "Dashboard preference storage failed");
  return reply.code(500).send({ message: "Dashboard preferences unavailable", redacted: true });
}

export function registerDashboardPreferences(app: FastifyInstance, store: AppStore) {
  async function authorize(request: FastifyRequest<Route>, reply: FastifyReply) {
    reply.header("Cache-Control", "private, no-store");
    const principal = getRequestUserPrincipal(request);
    if (principal?.method !== "session") {
      return reply.code(401).send({ message: "User session required", redacted: true });
    }
    const project = store.projects.get(request.params.projectId);
    if (!project) return reply.code(404).send({ message: "Project not found" });
    // Viewers can customize their own dashboard without project write access.
    const denial = authorizeProjectVisibilityRead(request, project, "dashboards:read");
    if (denial) return reply.code(403).send(denial);
    if (Object.keys(request.query ?? {}).length) return invalid(reply);
  }

  app.get<Route>(
    "/api/v1/projects/:projectId/dashboard-preferences",
    {
      onRequest: authorize,
      errorHandler: handleError,
      schema: { tags: ["dashboards"], operationId: "getDashboardPreferences", params }
    },
    async (request) => {
      const { projectId } = request.params;
      const userId = getRequestUserPrincipal(request)!.user.id;
      return (
        (await store.repositories.dashboardPreferences.find(projectId, userId)) ?? {
          projectId,
          userId,
          revision: 0,
          settings: {},
          widgets: null
        }
      );
    }
  );
  app.put<Route & { Body: DashboardPreferencesUpdate }>(
    "/api/v1/projects/:projectId/dashboard-preferences",
    {
      onRequest: authorize,
      errorHandler: handleError,
      bodyLimit: 1_048_576,
      schema: {
        tags: ["dashboards"],
        operationId: "updateDashboardPreferences",
        params,
        body: update
      },
      preValidation: async (request, reply) => {
        if (!validInput(request.body)) return invalid(reply);
      }
    },
    async (request, reply) => {
      const { projectId } = request.params;
      const userId = getRequestUserPrincipal(request)!.user.id;
      const saved = await store.repositories.dashboardPreferences.compareAndSet(
        projectId,
        userId,
        request.body
      );
      if (!saved) {
        return reply.code(409).send({
          message: "Dashboard preferences have changed. Reload before saving.",
          redacted: true
        });
      }
      return saved;
    }
  );
}
