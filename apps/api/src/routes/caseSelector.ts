import {
  normalizeAutomatedTestSelector,
  replayDefectMuteAuditEvents,
  type AutomatedTestSelector,
  type CaseCoverageMetadata
} from "@testhistory/domain";
import type { AppStore } from "../store.js";
import { loadProjectDefectMuteEvents } from "./defectMutations.js";
import { readCaseCatalog, type TestCaseListItem } from "./testCaseCatalog.js";
import { automationIds } from "../testManagement/caseContent.js";
import { compareTestCases, matchesTestCaseFilters } from "./testCaseRouteSupport.js";
import { folderAncestors } from "./testCaseFolders.js";
import { evaluateThql, getThqlFields, parseThql, type ThqlExpression } from "./thql.js";

export const maxCaseThqlLength = 4000;

type CasePredicate<T> = (item: T, muted: boolean) => boolean;
type CompiledCaseThql = { matches: CasePredicate<TestCaseListItem>; needsMutes: boolean };
type Field<T> = (item: T, key?: string) => unknown;
type Scope<T> = {
  fields: Record<string, Field<T>>;
  search?: (item: T, query: string) => boolean;
  muted?: boolean;
};
type CaseMetadataItem = {
  id: string;
  name: string;
  projectId: string;
  testCase?: CaseCoverageMetadata & { manual?: boolean };
};
type MetadataField = { keys: (keyof CaseCoverageMetadata)[]; read: Field<CaseMetadataItem> };
type ResolvedCase = { id: string; name: string; automationId?: string; automationIds?: string[] };

function automationId(item: TestCaseListItem) {
  return item.testCase?.manual ? item.testCase.automationId : item.id;
}

function customFields(item: CaseMetadataItem, key?: string) {
  const fields = item.testCase?.customFields ?? {};
  if (key === undefined) return Object.values(fields);
  return Object.entries(fields)
    .filter(([name]) => name.toLowerCase() === key)
    .map(([, value]) => value);
}

// Declare snapshot dependencies next to each getter so a historical query
// reads only the fields it needs, never a case's entire authored content.
const custom: MetadataField = { keys: ["customFields"], read: customFields };
const metadata: Record<string, MetadataField> = {
  id: { keys: [], read: (item) => item.id },
  testcaseid: { keys: [], read: (item) => item.id },
  projectid: { keys: [], read: (item) => item.projectId },
  name: { keys: ["name"], read: (item) => item.name },
  allureid: { keys: ["allureId"], read: (item) => item.testCase?.allureId ?? item.id },
  suite: { keys: ["fullName"], read: (item) => item.testCase?.fullName ?? "" },
  layer: { keys: ["layer"], read: (item) => item.testCase?.layer ?? "E2E" },
  owner: { keys: ["members"], read: (item) => item.testCase?.members?.[0] ?? "" },
  member: { keys: ["members"], read: (item) => item.testCase?.members },
  members: { keys: ["members"], read: (item) => item.testCase?.members },
  tag: { keys: ["tags"], read: (item) => item.testCase?.tags },
  tags: { keys: ["tags"], read: (item) => item.testCase?.tags },
  testkey: { keys: ["testKeys"], read: (item) => item.testCase?.testKeys },
  issue: { keys: ["issues"], read: (item) => item.testCase?.issues },
  defect: { keys: ["issues"], read: (item) => item.testCase?.issues },
  link: {
    keys: ["links"],
    read: (item) => item.testCase?.links?.map((link) => link.name ?? link.url)
  },
  workflowstatus: {
    keys: ["workflowStatus"],
    read: (item) => item.testCase?.workflowStatus ?? "active"
  },
  workflow: {
    keys: ["workflowStatus"],
    read: (item) => {
      const status = item.testCase?.workflowStatus ?? "active";
      if (status === "active") return ["active", "ready"];
      if (status === "archived") return ["archived", "deprecated"];
      return status;
    }
  },
  casetype: { keys: [], read: (item) => (item.testCase?.manual ? "manual" : "automated") },
  priority: { keys: ["caseProperties"], read: (item) => item.testCase?.caseProperties?.priority },
  section: { keys: ["caseProperties"], read: (item) => item.testCase?.caseProperties?.section },
  folder: { keys: ["caseProperties"], read: folderAncestors },
  type: { keys: ["caseProperties"], read: (item) => item.testCase?.caseProperties?.type },
  assignee: { keys: ["caseProperties"], read: (item) => item.testCase?.caseProperties?.assignee },
  template: { keys: ["caseProperties"], read: (item) => item.testCase?.caseProperties?.template },
  references: {
    keys: ["caseProperties"],
    read: (item) => item.testCase?.caseProperties?.references
  },
  automationtype: {
    keys: ["caseProperties"],
    read: (item) => item.testCase?.caseProperties?.automationType
  },
  automationstatus: {
    keys: ["caseProperties"],
    read: (item) => item.testCase?.caseProperties?.automationStatus
  },
  automationid: {
    keys: ["automationId", "automationIds"],
    read: (item) => (item.testCase?.manual ? automationIds(item.testCase) : item.id)
  },
  cf: custom,
  customfield: custom,
  custom_field: custom,
  customfields: custom
};
const metadataFields = Object.fromEntries(
  Object.entries(metadata).map(([name, field]) => [name, field.read])
);

// Only catalog queries can depend on live execution data and quarantine.
const fields: Record<string, Field<TestCaseListItem>> = {
  ...metadataFields,
  suite: (item) =>
    item.testCase?.fullName ??
    (item.testCase?.manual ? "" : (item.fullName ?? item.historyIds[0] ?? "")),
  updatedat: (item) => item.testCase?.updatedAt,
  view: (item) =>
    matchesTestCaseFilters(item, { view: "archived" })
      ? ["archived"]
      : ["current", item.totalResults ? "automated" : "manual"],
  automated: (item) => item.totalResults > 0,
  status: (item) => item.lastStatus,
  laststatus: (item) => item.lastStatus,
  totalresults: (item) => item.totalResults,
  passrate: (item) => item.passRate,
  flakyscore: (item) => item.flakyScore
};

function compileExpression<T>(expression: ThqlExpression, scope: Scope<T>): CasePredicate<T> {
  if (expression.type === "not") {
    const matches = compileExpression(expression.expression, scope);
    return (item, muted) => !matches(item, muted);
  }
  if (expression.type !== "comparison") {
    const left = compileExpression(expression.left, scope);
    const right = compileExpression(expression.right, scope);
    return expression.type === "and"
      ? (item, muted) => left(item, muted) && right(item, muted)
      : (item, muted) => left(item, muted) || right(item, muted);
  }

  const { field, operator, value } = expression;
  const name = field.name.toLowerCase();
  const key = field.key?.toLowerCase();
  const read = Object.hasOwn(scope.fields, name) ? scope.fields[name] : undefined;
  if (key !== undefined && (metadata[name] !== custom || !key.trim())) {
    throw new Error(`Invalid THQL key for ${field.name}`);
  }
  const search = scope.search;
  if (name === "search" && search) {
    if (operator !== "~=" || typeof value !== "string" || !value.trim()) {
      throw new Error('Use search ~= "text"');
    }
    return (item) => search(item, value);
  }
  if (!read && !(scope.muted && name === "muted")) {
    throw new Error(
      `THQL field ${field.name} is not supported for ${scope.muted ? "test cases" : "automation coverage"}`
    );
  }
  const values = typeof value === "object" ? value.items : [value];
  const numeric = ["totalresults", "passrate", "flakyscore"].includes(name);
  const boolean = name === "automated" || name === "muted" || name === "linked";
  const expectedType = numeric ? "number" : boolean ? "boolean" : "string";
  if (!values.length || values.some((entry) => typeof entry !== expectedType)) {
    throw new Error(`THQL field ${field.name} requires a ${expectedType} value`);
  }
  if (
    (operator === "~=" && (numeric || boolean)) ||
    (!numeric && [">", ">=", "<", "<="].includes(operator))
  ) {
    throw new Error(`THQL operator ${operator} is not supported for ${field.name}`);
  }

  // For a collection, "tag != smoke" excludes the whole case if any tag is smoke.
  const comparison: ThqlExpression = {
    ...expression,
    field: { name: "value" },
    operator: operator === "!=" ? "=" : operator
  };
  return (item, muted) => {
    const actual = read ? read(item, key) : muted;
    const matches = evaluateThql({ value: actual }, comparison);
    return operator === "!=" ? !matches : matches;
  };
}

function parseCaseThql(thql: string | undefined) {
  if (thql === undefined) return;
  if (thql.length > maxCaseThqlLength) throw new Error("THQL expression is too long");
  const expression = parseThql(thql);
  if (!expression) throw new Error("THQL expression is empty");
  return expression;
}

export function compileCoverageThql(thql: string | undefined, projectId: string) {
  const expression = parseCaseThql(thql);
  if (!expression) return;
  const matches = compileExpression<CaseMetadataItem & { linked: boolean }>(expression, {
    fields: { ...metadataFields, linked: (item) => item.linked }
  });
  const keys = getThqlFields(expression).flatMap((key) => metadata[key.toLowerCase()]?.keys ?? []);
  return {
    fields: [...new Set(keys)],
    matches(id: string, linked: boolean, snapshot: CaseCoverageMetadata = {}) {
      return matches(
        {
          id,
          projectId,
          linked,
          name: snapshot.name ?? "",
          testCase: { ...snapshot, manual: true }
        },
        false
      );
    }
  };
}

export function compileCaseThql(thql: string | undefined): CompiledCaseThql | undefined {
  const expression = parseCaseThql(thql);
  if (!expression) return;
  return {
    matches: compileExpression<TestCaseListItem>(expression, {
      fields,
      muted: true,
      search: (item, q) => matchesTestCaseFilters(item, { q })
    }),
    needsMutes: getThqlFields(expression).some((field) => field.toLowerCase() === "muted")
  };
}

export function validateCaseThql(thql: string | undefined) {
  compileCaseThql(thql);
}

export async function filterCaseThql(
  store: AppStore,
  items: TestCaseListItem[],
  compiled: CompiledCaseThql | undefined
): Promise<TestCaseListItem[]> {
  if (!compiled) return items;
  const mutedIds = new Map<string, Set<string>>();
  if (compiled.needsMutes) {
    for (const projectId of new Set(items.map((item) => item.projectId))) {
      const events = await loadProjectDefectMuteEvents(store, projectId);
      const { activeRecords } = replayDefectMuteAuditEvents(events, { projectId });
      mutedIds.set(projectId, new Set(activeRecords.flatMap((record) => record.affectedTestIds)));
    }
  }
  return items.filter((item) =>
    compiled.matches(
      item,
      item.testCase?.manual
        ? automationIds(item.testCase).some((id) => mutedIds.get(item.projectId)?.has(id))
        : (mutedIds.get(item.projectId)?.has(item.id) ?? false)
    )
  );
}

// Authorization belongs to the calling route. Resolve from the entire project,
// never a page of the catalog, and keep each linked manual case's own ID.
export async function resolveCaseSelector(
  store: AppStore,
  projectId: string,
  selector: AutomatedTestSelector
): Promise<ResolvedCase[]> {
  if (!store.projects.has(projectId)) throw new Error("Project not found");
  const normalized = normalizeAutomatedTestSelector(selector);
  const compiled = compileCaseThql(normalized.thql);
  const order = normalized.testCaseIds && new Map(normalized.testCaseIds.map((id, i) => [id, i]));
  const tags = normalized.tags && new Set(normalized.tags.map((tag) => tag.toLowerCase()));
  const candidates = readCaseCatalog(store, [projectId]).filter(
    (item) =>
      matchesTestCaseFilters(item, { view: "current" }) &&
      (!order || order.has(item.id)) &&
      (!tags || item.testCase?.tags.some((tag) => tags.has(tag.toLowerCase())))
  );
  const items = await filterCaseThql(store, candidates, compiled);
  items.sort(order ? (a, b) => order.get(a.id)! - order.get(b.id)! : compareTestCases());
  return items.map((item) => {
    const target = automationId(item);
    const links = item.testCase?.manual ? automationIds(item.testCase) : [];
    return {
      id: item.id,
      name: item.name,
      ...(target !== undefined ? { automationId: target } : {}),
      ...(links.length > 1 ? { automationIds: [...links] } : {})
    };
  });
}
