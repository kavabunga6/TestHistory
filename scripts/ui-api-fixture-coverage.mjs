import { evaluateThql, getThqlFields, parseThql } from "../apps/api/src/routes/thql.ts";
import { launch, project } from "./ui-api-fixture-data.mjs";
import { createTmsFixtureResponse } from "./ui-api-fixtures-tms.mjs";

// UTC revision dates for the manual cases in the TMS catalog. TC-1042 has
// two automated tests as of June 2, but contributes just one covered case.
const coverageRevisions = {
  "TC-1042": { created: "2026-06-01", linked: "2026-06-02" },
  "TC-1043": { created: "2026-03-01", linked: "2026-03-03" },
  "TC-1044": { created: "2026-03-01", linked: "2026-03-23" },
  "TC-1045": { created: "2026-04-04", linked: "2026-04-23" },
  "TC-1046": { created: "2026-04-12", linked: "2026-05-08" },
  "TC-1047": { created: "2026-04-23", linked: "2026-05-10", unlinked: "2026-05-16" },
  "TC-1048": { created: "2026-04-25", linked: "2026-05-17" },
  "TC-1049": { created: "2026-05-12", linked: "2026-05-29" },
  "TC-1050": { created: "2026-03-02" },
  "TC-1051": { created: "2026-04-25" },
  "TC-1052": { created: "2026-05-11", linked: "2026-05-30" },
  "TC-1053": { created: "2026-05-18", linked: "2026-06-03" },
  "TC-1054": { created: "2026-03-01", linked: "2026-05-19", unlinked: "2026-05-31" },
  "TC-1055": { created: "2026-04-17" },
  "TC-1056": { created: "2026-05-09" },
  "TC-1057": { created: "2026-05-13" },
  "TC-1058": { created: "2026-05-22" },
  "TC-1059": { created: "2026-06-03" }
};

export function withCoverageAssignee(record) {
  const { testCase } = record;
  if (!testCase?.manual || testCase.caseProperties.assignee) return record;
  return {
    ...record,
    testCase: {
      ...testCase,
      caseProperties: { ...testCase.caseProperties, assignee: testCase.members[0] }
    }
  };
}

const sorts = ["name", "id", "priority", "section", "assignee", "automationCount"];
const priorities = ["low", "medium", "high", "critical"];

function compareRows(sort, order) {
  function value(row) {
    if (sort === "automationCount") return row.automationIds.length;
    if (sort === "priority" && row.priority) return priorities.indexOf(row.priority);
    return row[sort];
  }
  return (a, b) => {
    const left = value(a),
      right = value(b);
    if ((left == null) !== (right == null)) return left == null ? 1 : -1;
    const diff =
      typeof left === "number" ? left - right : (left ?? "").localeCompare(right ?? "", "ru");
    return (
      (order === "desc" ? -diff : diff) ||
      a.name.localeCompare(b.name, "ru") ||
      a.id.localeCompare(b.id)
    );
  };
}

// Use the server parser and scalar comparisons with the metadata present in the demo catalog.
const fields = {
  id: (c) => c.id,
  testcaseid: (c) => c.id,
  name: (c) => c.name,
  projectid: () => project.id,
  workflow: (c) => c.workflowStatus,
  workflowstatus: (c) => c.workflowStatus,
  tag: (c) => c.tags,
  tags: (c) => c.tags,
  owner: (c) => c.members?.[0],
  member: (c) => c.members,
  members: (c) => c.members,
  priority: (c) => c.caseProperties?.priority,
  assignee: (c) => c.caseProperties?.assignee,
  section: (c) => c.caseProperties?.section,
  folder: (c) => {
    const path = (c.caseProperties?.section ?? "").split("/");
    return path.map((_, i) => path.slice(0, i + 1).join("/"));
  },
  type: (c) => c.caseProperties?.type,
  template: (c) => c.caseProperties?.template,
  automationtype: (c) => c.caseProperties?.automationType,
  automationstatus: (c) => c.caseProperties?.automationStatus,
  linked: (_, linked) => linked,
  automationid: (c, linked) => (linked ? c.automationIds : [])
};

function predicate(expr) {
  if (!expr) return () => true;
  if (expr.type === "not") {
    const test = predicate(expr.expression);
    return (c, linked) => !test(c, linked);
  }
  if (expr.type !== "comparison") {
    const left = predicate(expr.left),
      right = predicate(expr.right);
    return expr.type === "and"
      ? (c, linked) => left(c, linked) && right(c, linked)
      : (c, linked) => left(c, linked) || right(c, linked);
  }
  const { field, operator, value } = expr;
  const name = field.name.toLowerCase();
  const custom = ["cf", "customfield", "custom_field", "customfields"].includes(name);
  if (!custom && (!Object.hasOwn(fields, name) || field.key !== undefined))
    throw new Error("Unsupported THQL field " + field.name);
  const values = typeof value === "object" ? value.items : [value];
  const type = name === "linked" ? "boolean" : "string";
  if (
    !values.length ||
    values.some((v) => typeof v !== type) ||
    !["=", "!=", "in", ...(type === "string" ? ["~="] : [])].includes(operator)
  ) {
    throw new Error("Invalid THQL comparison for " + field.name);
  }
  const comparison = {
    ...expr,
    field: { name: "value" },
    operator: operator === "!=" ? "=" : operator
  };
  return (c, linked) => {
    const actual = custom ? c.customFields?.[field.key] : fields[name](c, linked);
    const matches = evaluateThql({ value: actual }, comparison);
    return operator === "!=" ? !matches : matches;
  };
}

function historyFor(cases, days, matches, needsIds) {
  // TC-1042 also has real changes to priority and tags in the fixture's revision log.
  const path = "/api/v1/projects/" + project.id + "/test-cases/TC-1042/revisions";
  const revision = (url) => createTmsFixtureResponse(url, "", "test-cases");
  const snapshots = revision(path).items.map(({ id }) => revision(path + "/" + id));
  const latest = Date.parse(launch.createdAt);
  return Array.from({ length: days }, (_, i) => {
    const date = new Date(latest - (days - i - 1) * 86400000).toISOString().slice(0, 10);
    const point = { date, total: 0, linked: 0 };
    for (const item of cases) {
      const events = coverageRevisions[item.id];
      if (events.created > date) continue;
      const linked = Boolean(
        events.linked && events.linked <= date && (!events.unlinked || date < events.unlinked)
      );
      const snapshot =
        item.id === "TC-1042" && snapshots.find((r) => r.createdAt.slice(0, 10) <= date)?.snapshot;
      const state = snapshot
        ? { id: item.id, workflowStatus: item.workflowStatus, members: item.members, ...snapshot }
        : item;
      if (linked && needsIds && !state.automationIds?.length) {
        // Only link and unlink dates are known for previously removed links.
        point.partial = true;
        continue;
      }
      if (!matches(state, linked)) continue;
      point.total++;
      if (linked) point.linked++;
    }
    return point;
  });
}

export function createCoverageFixture(search, paged, paginate) {
  const params = new URLSearchParams(search);
  const days = Number(params.get("days") ?? 30);
  const sort = params.get("sort") ?? "name";
  const order = params.get("order") ?? "asc";
  const filter = params.get("filter") ?? "all";
  const query = params.get("q")?.trim().toLowerCase();
  if (
    ![7, 30, 90].includes(days) ||
    !sorts.includes(sort) ||
    !["asc", "desc"].includes(order) ||
    !["all", "linked", "unlinked"].includes(filter)
  )
    return { statusCode: 400, message: "Invalid coverage options" };
  let matches, needsIds;
  try {
    const thql = params.get("thql");
    if (thql !== null && (!thql.trim() || thql.length > 4000))
      throw new Error("Invalid THQL length");
    const expression = parseThql(thql ?? "");
    matches = predicate(expression);
    needsIds = getThqlFields(expression).some((field) => field.toLowerCase() === "automationid");
  } catch (error) {
    return { statusCode: 400, message: error.message };
  }
  const catalog = createTmsFixtureResponse("/api/v1/test-cases", "", "test-cases", paged);
  const records = catalog.items
    .map((item) => withCoverageAssignee(item).testCase)
    .filter((item) => item.manual && ["active", "draft"].includes(item.workflowStatus));
  const series = historyFor(records, days, matches, needsIds);
  const cases = records
    .filter((item) => matches(item, Boolean(item.automationIds?.length)))
    .map(({ id, name, automationIds = [], caseProperties }) => ({
      id,
      name,
      automationIds,
      section: caseProperties.section,
      priority: caseProperties.priority,
      assignee: caseProperties.assignee
    }))
    .sort(compareRows(sort, order));
  const linked = cases.filter((item) => item.automationIds.length).length;
  const visible = cases.filter(({ id, name, automationIds }) => {
    if (filter === "linked" && !automationIds.length) return false;
    if (filter === "unlinked" && automationIds.length) return false;
    return (
      !query || [name, id, ...automationIds].some((value) => value.toLowerCase().includes(query))
    );
  });
  const pageParams = new URLSearchParams({ limit: params.get("limit") ?? "100" });
  const offset = Math.min(visible.length, Number(params.get("offset") ?? params.get("cursor")));
  if (offset > 0) pageParams.set("cursor", String(offset));
  return {
    kind: "automation-coverage",
    projectId: project.id,
    days,
    total: cases.length,
    linked,
    unlinked: cases.length - linked,
    historyPartial: series.some((point) => point.partial),
    series,
    ...paginate(visible, pageParams, 500)
  };
}
