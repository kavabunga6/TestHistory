import type { TestRailImportStage as Stage } from "@testhistory/contracts";
import { issues, issueMessage } from "./TestRailAnalyzerImport.js";

// v1 snapshots predate server jobs and had only four stages.
export const legacyStages: Stage[] = ["cases", "authoring", "runs", "details"];

export const issueLimit = 2000;
const perBatch = 100;
const attemptLimit = 3;
const sourceIds = [
  "caseId",
  "fieldId",
  "templateId",
  "sharedStepId",
  "planId",
  "runId",
  "testId",
  "resultId",
  "milestoneId",
  "userId"
] as const;
type Issue = { batch: number; reason: string } & Partial<
  Record<(typeof sourceIds)[number], number>
>;
export type StageLog = {
  stage: Stage;
  batches: number;
  processed: number;
  failed: number;
  conflicts: number;
  skipped: number;
  complete: boolean;
  partial: boolean;
  possiblyTruncated: boolean;
  omitted: number;
  issues: Issue[];
};
export type Attempt = {
  sourceProjectId: number;
  sourceHash?: string;
  startedAt: number;
  status: "completed" | "interrupted" | "stopped" | "unfinished";
  stages: StageLog[];
  failedAt?: Stage;
  httpStatus?: number;
};

function number(value: unknown) {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : 0;
}
function httpStatus(value: unknown) {
  const n = number(value);
  return n >= 400 && n < 600 ? n : undefined;
}
function object(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

// Treat old localStorage data as untrusted. Never write these snapshots back.
// Copy only known numeric source IDs and codes from the static message catalog.
function readIssues(input: unknown, budget: number): Issue[] {
  if (!Array.isArray(input)) return [];
  return input.slice(0, budget).map((raw) => {
    const row = object(raw);
    const reason =
      typeof row.reason === "string" && Object.hasOwn(issues, row.reason)
        ? row.reason
        : "unknown_issue";
    const issue: Issue = { batch: number(row.batch), reason };
    for (const key of sourceIds) {
      const id = number(row[key]);
      if (id) issue[key] = id;
    }
    return issue;
  });
}
function stageLog(stage: Stage, row: Record<string, unknown>, budget: number): StageLog {
  return {
    stage,
    batches: number(row.batches),
    processed: number(row.processed),
    failed: number(row.failed),
    conflicts: number(row.conflicts),
    skipped: number(row.skipped),
    complete: row.complete === true,
    partial: row.partial === true,
    possiblyTruncated: row.possiblyTruncated === true,
    omitted: number(row.omitted),
    issues: readIssues(row.issues, budget)
  };
}
function readAttempt(raw: unknown): Attempt[] {
  const row = object(raw);
  const startedAt = number(row.startedAt);
  const sourceProjectId = number(row.sourceProjectId);
  if (!startedAt || startedAt > 8.64e15 || !sourceProjectId || !Array.isArray(row.stages))
    return [];
  const input = row.stages.slice(0, legacyStages.length).map(object);
  let budget = issueLimit;
  const stages: StageLog[] = [];
  for (const key of legacyStages) {
    const value = input.find((s) => s.stage === key);
    if (!value) continue;
    const result = stageLog(key, value, budget);
    budget -= result.issues.length;
    stages.push(result);
  }
  if (!stages.length) return [];
  const status =
    row.status === "completed" && stages.every((item) => item.complete)
      ? "completed"
      : row.status === "interrupted" || row.status === "stopped"
        ? row.status
        : "unfinished";
  const attempt: Attempt = { sourceProjectId, startedAt, stages, status };
  if (typeof row.sourceHash === "string" && /^[a-f0-9]{64}$/.test(row.sourceHash))
    attempt.sourceHash = row.sourceHash;
  const failedAt =
    stages.find((s) => s.stage === row.failedAt)?.stage ?? stages.find((s) => !s.complete)?.stage;
  if (failedAt && status !== "completed") attempt.failedAt = failedAt;
  const code = httpStatus(row.httpStatus);
  if (code) attempt.httpStatus = code;
  return [attempt];
}
export async function readLegacyAttempts(actor: string, projectId: string): Promise<Attempt[]> {
  if (!actor || !projectId || !globalThis.crypto?.subtle) return [];
  try {
    const hash = await fingerprint(JSON.stringify([actor, projectId]));
    const value = localStorage.getItem("testhistory:testrail-log:v1:" + hash);
    if (!value || value.length > 3_000_000) return [];
    const list: unknown = JSON.parse(value);
    return Array.isArray(list) ? list.slice(0, attemptLimit).flatMap(readAttempt) : [];
  } catch {
    // A corrupt snapshot or restricted browser must not block server jobs.
    return [];
  }
}

export function needsReview(item: StageLog) {
  return !!(
    item.partial ||
    item.failed ||
    item.skipped ||
    item.conflicts ||
    item.issues.length ||
    item.omitted
  );
}
// Only repeat dependencies of a failed stage if the original selection included them.
export function retryStages(attempt: Attempt) {
  const retry = new Set<Stage>();
  for (const item of attempt.stages) {
    if (item.complete && !needsReview(item) && item.stage !== attempt.failedAt) continue;
    retry.add(item.stage);
    if (item.stage === "cases") legacyStages.forEach((stage) => retry.add(stage));
    if (item.stage === "runs") retry.add("details");
  }
  return attempt.stages.map((item) => item.stage).filter((stage) => retry.has(stage));
}

export function failureMessage(attempt: Attempt) {
  const code = attempt.httpStatus;
  if (attempt.status === "unfinished")
    return "Последний запрос остался без подтверждения. Сверьте результат в предпросмотре.";
  if (attempt.status === "stopped")
    return "Остановлено пользователем. Уже записанные данные сохранены.";
  if (attempt.status !== "interrupted") return "";
  switch (code) {
    case 400:
      return "Проверьте параметры подключения и выбранные данные.";
    case 401:
    case 403:
      return "Проверьте вход в TestHistory и права на импорт.";
    case 409:
      return "Сеанс прерван или уже идёт другой импорт. Повторите предпросмотр.";
    case 422:
      return "Проверьте логин, ключ API и доступ к проекту TestRail.";
    case 429:
      return "Достигнут лимит запросов TestRail. Повторите попытку позже.";
    case 500:
      return "Не удалось обработать пакет в TestHistory. Проверьте журнал API и доступность хранилища.";
    case 502:
      return "Не удалось получить или обработать ответ TestRail.";
    default:
      return "Нет подтверждения от сервера. Проверьте соединение и повторите предпросмотр.";
  }
}
export function exportAttempt(attempt: Attempt) {
  return {
    sourceProjectId: attempt.sourceProjectId,
    status: attempt.status,
    failedAt: attempt.failedAt,
    httpStatus: attempt.httpStatus,
    startedAt: new Date(attempt.startedAt).toISOString(),
    message: failureMessage(attempt),
    issueLimit,
    issuesPerBatch: perBatch,
    stages: attempt.stages.map((item) => ({
      ...item,
      issues: item.issues.map((issue) => ({
        ...issue,
        message: issueMessage(issue.reason, item.stage === "details")
      }))
    }))
  };
}

export function currentActor() {
  try {
    return localStorage.getItem("testhistory.actorId")?.trim() || "";
  } catch {
    return "";
  }
}
export async function fingerprint(text: string) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(hash), (n) => n.toString(16).padStart(2, "0")).join("");
}
