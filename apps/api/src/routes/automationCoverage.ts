import type { AutomationCoverageReadModel } from "@testhistory/contracts";
import type { CaseCoverageChange } from "@testhistory/domain";
import type { FastifyInstance } from "fastify";
import type { AppStore, TestCaseRecord } from "../store.js";
import { compileCoverageThql, maxCaseThqlLength } from "./caseSelector.js";
import { automationIds } from "../testManagement/caseContent.js";
import {
  authorizeTestCaseReadQuery,
  maxListLimit,
  paginate,
  parseListPagination
} from "./testCaseRouteSupport.js";

const sorts = ["name", "id", "priority", "section", "assignee", "automationCount"] as const;
const priorityOrder = ["low", "medium", "high", "critical"];
type CoverageRow = AutomationCoverageReadModel["items"][number];
type CoveragePredicate = ReturnType<typeof compileCoverageThql>;
type CoverageQuery = {
  days?: 7 | 30 | 90;
  filter?: "all" | "linked" | "unlinked";
  q?: string;
  thql?: string;
  sort?: (typeof sorts)[number];
  order?: "asc" | "desc";
  limit?: number;
  offset?: number;
};
const byName = new Intl.Collator("ru");

function compareRows({ sort = "name", order = "asc" }: CoverageQuery) {
  const direction = order === "desc" ? -1 : 1;
  return (a: CoverageRow, b: CoverageRow) => {
    let difference: number;
    if (sort === "automationCount") {
      difference = a.automationIds.length - b.automationIds.length;
    } else {
      const left = a[sort],
        right = b[sort];
      // Unassigned metadata belongs after populated values in both directions.
      if (Boolean(left) !== Boolean(right)) return left ? -1 : 1;
      difference =
        sort === "priority"
          ? priorityOrder.indexOf(left ?? "") - priorityOrder.indexOf(right ?? "")
          : byName.compare(left ?? "", right ?? "");
    }
    return difference * direction || byName.compare(a.name, b.name) || a.id.localeCompare(b.id);
  };
}

function isIncluded(record: TestCaseRecord, predicate: CoveragePredicate) {
  return (
    record.workflowStatus !== "archived" &&
    record.workflowStatus !== "deprecated" &&
    (!predicate || predicate.matches(record.id, automationIds(record).length > 0, record))
  );
}

function coverageSeries(
  records: TestCaseRecord[],
  changes: CaseCoverageChange[],
  predicate: CoveragePredicate,
  dates: string[],
  total: number,
  linked: number
) {
  const first = dates[0]!;
  const today = dates[dates.length - 1]!;
  const deltas = new Map(dates.map((date) => [date, { total: 0, linked: 0, unknown: 0 }]));
  const previous = new Map<string, { included: boolean; linked: boolean }>();
  const knownSince = new Map<string, string>();
  // Count transitions rather than replaying every case on every day.
  for (const change of changes) {
    const delta = deltas.get(change.date);
    if (!delta) continue;
    const before = previous.get(change.testCaseId);
    if (!before) knownSince.set(change.testCaseId, change.date);
    // Historical membership follows the metadata at that time, even when the
    // same case no longer matches today.
    const included =
      change.current &&
      (!predicate || predicate.matches(change.testCaseId, change.linked, change.metadata));
    const linked = included && change.linked;
    delta.total += Number(included) - Number(before?.included ?? false);
    delta.linked += Number(linked) - Number(before?.linked ?? false);
    previous.set(change.testCaseId, { included, linked });
  }
  for (const record of records) {
    const created = record.createdAt.slice(0, 10);
    let known = knownSince.get(record.id);
    if (!known) {
      // Older records may predate revisions. The current snapshot is reliable
      // from its last edit only, never from the automation's first execution.
      const date = record.updatedAt.slice(0, 10);
      known = date < first ? first : date > today ? today : date;
      if (isIncluded(record, predicate)) {
        const delta = deltas.get(known)!;
        delta.total++;
        if (automationIds(record).length) delta.linked++;
      }
    }
    const start = created < first ? first : created;
    if (start < known) {
      deltas.get(start)!.unknown++;
      deltas.get(known)!.unknown--;
    }
  }
  const series: AutomationCoverageReadModel["series"] = [];
  let count = 0,
    covered = 0,
    unknown = 0;
  for (const [date, delta] of deltas) {
    count += delta.total;
    covered += delta.linked;
    unknown += delta.unknown;
    series.push(
      date === today
        ? { date, total, linked }
        : { date, total: count, linked: covered, ...(unknown > 0 ? { partial: true } : {}) }
    );
  }
  return series;
}

async function readCoverage(
  store: AppStore,
  projectId: string,
  options: CoverageQuery,
  predicate: CoveragePredicate,
  { limit, offset }: { limit: number; offset: number }
): Promise<AutomationCoverageReadModel> {
  const { days = 30, q, filter = "all" } = options;
  const now = Date.now();
  const dates = Array.from({ length: days }, (_, i) =>
    new Date(now - (days - i - 1) * 86400000).toISOString().slice(0, 10)
  );
  const records = Array.from(store.testCases.values()).filter(
    (record) => record.projectId === projectId && record.manual
  );
  const query = q?.trim().toLowerCase();
  const matches = (value: string) => !query || value.toLowerCase().includes(query);
  const rows: AutomationCoverageReadModel["items"] = [];
  let total = 0,
    linked = 0;
  for (const record of records) {
    if (!isIncluded(record, predicate)) continue;
    const ids = automationIds(record);
    total++;
    if (ids.length) linked++;
    if (filter !== "all" && (filter === "linked") !== Boolean(ids.length)) continue;
    if (!matches(record.name) && !matches(record.id) && !ids.some(matches)) continue;
    const { section, priority, assignee } = record.caseProperties ?? {};
    rows.push({
      id: record.id,
      name: record.name,
      automationIds: ids,
      ...(section ? { section } : {}),
      ...(priority ? { priority } : {}),
      ...(assignee ? { assignee } : {})
    });
  }
  rows.sort(compareRows(options));
  const page = paginate(rows, limit, offset);
  const changes = records.length
    ? await store.repositories.caseAuthoring.listCoverageChanges(
        projectId,
        dates[0]!,
        predicate?.fields
      )
    : [];
  const series = coverageSeries(records, changes, predicate, dates, total, linked);
  return {
    kind: "automation-coverage",
    projectId,
    days,
    total,
    linked,
    unlinked: total - linked,
    historyPartial: series.some((day) => day.partial),
    series,
    page: page.metadata,
    items: page.items
  };
}

export function registerAutomationCoverage(app: FastifyInstance, store: AppStore) {
  app.get<{ Params: { projectId: string }; Querystring: CoverageQuery }>(
    "/api/v1/projects/:projectId/automation-coverage",
    {
      schema: {
        tags: ["test-cases"],
        params: {
          type: "object",
          required: ["projectId"],
          properties: { projectId: { type: "string", minLength: 1 } }
        },
        querystring: {
          type: "object",
          properties: {
            days: { type: "integer", enum: [7, 30, 90] },
            filter: { type: "string", enum: ["all", "linked", "unlinked"] },
            q: { type: "string", maxLength: 2048 },
            thql: { type: "string", minLength: 1, maxLength: maxCaseThqlLength },
            sort: { type: "string", enum: sorts },
            order: { type: "string", enum: ["asc", "desc"] },
            limit: { type: "integer", minimum: 1, maximum: maxListLimit },
            offset: { type: "integer", minimum: 0 }
          }
        }
      }
    },
    async (request, reply) => {
      const { projectId } = request.params;
      const denial = authorizeTestCaseReadQuery(store, request, projectId);
      if (denial) return reply.code(denial.statusCode).send(denial.body);
      const pagination = parseListPagination(request.query);
      if (typeof pagination === "string") return reply.code(400).send({ message: pagination });
      let predicate: CoveragePredicate;
      try {
        predicate = compileCoverageThql(request.query.thql, projectId);
      } catch (error) {
        return reply
          .code(400)
          .send({ message: "Invalid coverage THQL: " + (error as Error).message });
      }
      return readCoverage(store, projectId, request.query, predicate, pagination);
    }
  );
}
