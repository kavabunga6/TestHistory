import type { CaseView } from "../../workspaceRouting.js";
import { isLikelyThqlQuery } from "../../thqlQueryDetection.js";
import { priorityLabels } from "../casePropertyOptions.js";
import type { Selector, TestRun } from "./runApi.js";

export const fields = {
  tag: "Тег",
  status: "Итог АТ",
  priority: "Приоритет",
  section: "Раздел",
  folder: "Папка и подпапки",
  type: "Тип теста",
  assignee: "Исполнитель",
  owner: "Владелец",
  workflow: "Статус кейса",
  automated: "Есть запуски АТ",
  totalResults: "Число результатов",
  passRate: "Успешность, %",
  flakyScore: "Нестабильность",
  caseType: "Источник кейса",
  automationStatus: "Статус автоматизации",
  automationType: "Тип автоматизации",
  muted: "Карантин",
  name: "Название",
  id: "ID кейса",
  suite: "Набор",
  search: "Поиск"
};
type Field = keyof typeof fields;
const boolOptions = { true: "Да", false: "Нет" };
export const options: Partial<Record<Field, Record<string, string>>> = {
  status: {
    passed: "Пройден",
    failed: "Провален",
    broken: "Сломан",
    skipped: "Пропущен",
    unknown: "Неизвестен"
  },
  priority: priorityLabels,
  caseType: { manual: "Ручной", automated: "Автотест" },
  workflow: { draft: "Черновик", active: "Активный" },
  automated: boolOptions,
  muted: boolOptions
};
export const ops = {
  "=": "равно",
  "!=": "не равно",
  "~=": "содержит",
  ">": "больше",
  "<": "меньше",
  ">=": "не меньше",
  "<=": "не больше"
};
type Operator = keyof typeof ops;
export type Condition = { id: number; field: Field; op: Operator; value: string };
export const isNumeric = (field: Field) =>
  ["totalResults", "passRate", "flakyScore"].includes(field);
export const operators = (field: Field): Operator[] =>
  field === "search"
    ? ["~="]
    : isNumeric(field)
      ? ["=", "!=", ">", "<", ">=", "<="]
      : options[field]
        ? ["=", "!="]
        : ["=", "!=", "~="];

export function newCondition(id: number, field: Field = "tag"): Condition {
  return {
    id,
    field,
    op: operators(field)[0]!,
    value: Object.keys(options[field] ?? {})[0] ?? (isNumeric(field) ? "0" : "")
  };
}
export function asThql(query: string, view: CaseView = "current", folder?: string) {
  const value = query.trim();
  const clause = value
    ? isLikelyThqlQuery(value)
      ? value
      : "search ~= " + JSON.stringify(value)
    : "";
  const scope = [
    view !== "current" && "view = " + JSON.stringify(view),
    folder !== undefined && "folder = " + JSON.stringify(folder)
  ]
    .filter(Boolean)
    .join(" and ");
  return scope ? scope + (clause ? " and (" + clause + ")" : "") : clause;
}
export function buildQuery(base: string, conditions: Condition[], match: "and" | "or") {
  const terms = conditions.map(({ field, op, value }) => {
    const v = value.trim();
    const literal = isNumeric(field)
      ? String(Number(v))
      : field === "automated" || field === "muted"
        ? v
        : JSON.stringify(v);
    return field + " " + op + " " + literal;
  });
  const a = base.trim(),
    b = terms.join(" " + match + " ");
  if (!a || !b) return a || b;
  return "(" + a + ") and (" + b + ")";
}
export const isDynamic = (selector: Selector) => Boolean(selector.thql || selector.tags?.length);
export const selectorLabel = (selector: Selector) =>
  [
    selector.thql,
    selector.tags?.length ? "Теги · " + selector.tags.join(", ") : "",
    selector.testCaseIds?.length ? "По ID · " + selector.testCaseIds.length : ""
  ]
    .filter(Boolean)
    .join(" · ");

export function needsRepeat({ result }: TestRun["cases"][number]) {
  return result === "failed" || result === "blocked" || result === "retest";
}

export function runProgress(runs: TestRun[]) {
  const counts = { passed: 0, failed: 0, blocked: 0, skipped: 0, untested: 0, retest: 0 };
  let total = 0;
  for (const run of runs) {
    total += run.cases.length;
    for (const item of run.cases) counts[item.result]++;
  }
  const done = total - counts.untested;
  // Only show 100% once the last case has a verdict.
  const percent = total
    ? Math.min(counts.untested ? 99 : 100, Math.round((done / total) * 100))
    : 0;
  return { counts, done, total, issues: counts.failed + counts.blocked + counts.retest, percent };
}
