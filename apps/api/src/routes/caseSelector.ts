import {
  normalizeAutomatedTestSelector,
  replayDefectMuteAuditEvents,
  type AutomatedTestSelector
} from "@testhistory/domain";
import type { AppStore } from "../store.js";
import { loadProjectDefectMuteEvents } from "./defectMutations.js";
import { readCaseCatalog, type TestCaseListItem } from "./testCaseCatalog.js";
import { automationIds } from "./testCaseAutomations.js";
import { compareTestCases, matchesTestCaseFilters } from "./testCaseRouteSupport.js";
import { folderAncestors } from "./testCaseFolders.js";
import { evaluateThql, getThqlFields, parseThql, type ThqlExpression } from "./thql.js";

export const maxCaseThqlLength = 4000;

type CasePredicate = (item: TestCaseListItem, muted: boolean) => boolean;
type CompiledCaseThql = { matches: CasePredicate; needsMutes: boolean };
type ResolvedCase = { id: string; name: string; automationId?: string; automationIds?: string[] };

function automationId(item: TestCaseListItem) {
  return item.testCase?.manual ? item.testCase.automationId : item.id;
}

function customFields(item: TestCaseListItem, key?: string) {
  const fields = item.testCase?.customFields ?? {};
  if (key === undefined) return Object.values(fields);
  return Object.entries(fields)
    .filter(([name]) => name.toLowerCase() === key)
    .map(([, value]) => value);
}

// Keep case metadata independent of its linked automation. Only the execution
// metrics and quarantine follow the automation identity.
const fields: Record<string, (item: TestCaseListItem, key?: string) => unknown> = {
  id: (item) => item.id,
  testcaseid: (item) => item.id,
  projectid: (item) => item.projectId,
  name: (item) => item.name,
  allureid: (item) => item.testCase?.allureId ?? item.id,
  suite: (item) =>
    item.testCase?.fullName ??
    (item.testCase?.manual ? "" : (item.fullName ?? item.historyIds[0] ?? "")),
  layer: (item) => item.testCase?.layer ?? "E2E",
  owner: (item) => item.testCase?.members[0] ?? "",
  member: (item) => item.testCase?.members,
  members: (item) => item.testCase?.members,
  tag: (item) => item.testCase?.tags,
  tags: (item) => item.testCase?.tags,
  testkey: (item) => item.testCase?.testKeys,
  issue: (item) => item.testCase?.issues,
  defect: (item) => item.testCase?.issues,
  link: (item) => item.testCase?.links.map((link) => link.name ?? link.url),
  updatedat: (item) => item.testCase?.updatedAt,
  workflowstatus: (item) => item.testCase?.workflowStatus ?? "active",
  workflow: (item) => {
    const status = item.testCase?.workflowStatus ?? "active";
    if (status === "active") return ["active", "ready"];
    if (status === "archived") return ["archived", "deprecated"];
    return status;
  },
  casetype: (item) => (item.testCase?.manual ? "manual" : "automated"),
  view: (item) =>
    matchesTestCaseFilters(item, { view: "archived" })
      ? ["archived"]
      : ["current", item.totalResults ? "automated" : "manual"],
  priority: (item) => item.testCase?.caseProperties?.priority,
  section: (item) => item.testCase?.caseProperties?.section,
  folder: folderAncestors,
  type: (item) => item.testCase?.caseProperties?.type,
  assignee: (item) => item.testCase?.caseProperties?.assignee,
  template: (item) => item.testCase?.caseProperties?.template,
  references: (item) => item.testCase?.caseProperties?.references,
  automationtype: (item) => item.testCase?.caseProperties?.automationType,
  automationstatus: (item) => item.testCase?.caseProperties?.automationStatus,
  automationid: (item) => (item.testCase?.manual ? automationIds(item.testCase) : item.id),
  automated: (item) => item.totalResults > 0,
  status: (item) => item.lastStatus,
  laststatus: (item) => item.lastStatus,
  totalresults: (item) => item.totalResults,
  passrate: (item) => item.passRate,
  flakyscore: (item) => item.flakyScore,
  cf: customFields,
  customfield: customFields,
  custom_field: customFields,
  customfields: customFields
};

function compileExpression(expression: ThqlExpression): CasePredicate {
  if (expression.type === "not") {
    const matches = compileExpression(expression.expression);
    return (item, muted) => !matches(item, muted);
  }
  if (expression.type !== "comparison") {
    const left = compileExpression(expression.left);
    const right = compileExpression(expression.right);
    return expression.type === "and"
      ? (item, muted) => left(item, muted) && right(item, muted)
      : (item, muted) => left(item, muted) || right(item, muted);
  }

  const { field, operator, value } = expression;
  const name = field.name.toLowerCase();
  const key = field.key?.toLowerCase();
  const read = Object.hasOwn(fields, name) ? fields[name] : undefined;
  if (key !== undefined && (read !== customFields || !key.trim())) {
    throw new Error(`Invalid THQL key for ${field.name}`);
  }
  if (name === "search") {
    if (operator !== "~=" || typeof value !== "string" || !value.trim()) {
      throw new Error('Use search ~= "text"');
    }
    return (item) => matchesTestCaseFilters(item, { q: value });
  }
  if (!read && name !== "muted") {
    throw new Error(`THQL field ${field.name} is not supported for test cases`);
  }
  const values = typeof value === "object" ? value.items : [value];
  const numeric = ["totalresults", "passrate", "flakyscore"].includes(name);
  const boolean = name === "automated" || name === "muted";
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

export function compileCaseThql(thql: string | undefined): CompiledCaseThql | undefined {
  if (thql === undefined) return;
  if (thql.length > maxCaseThqlLength) throw new Error("THQL expression is too long");
  const expression = parseThql(thql);
  if (!expression) throw new Error("THQL expression is empty");
  return {
    matches: compileExpression(expression),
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
