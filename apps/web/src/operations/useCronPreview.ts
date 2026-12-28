import {
  backupScheduleLimits,
  type BackupCronIssue,
  type BackupCronPreview,
  type BackupTiming
} from "@testhistory/contracts";
import { useEffect, useMemo, useState } from "react";
import { requestJson } from "../apiHttp.js";
import { backupText } from "../i18n/backupText.js";
import { operationsBase } from "./operationsApi.js";

const messages: Record<BackupCronIssue, string> = {
  syntax: backupText.cronSyntax,
  minute: backupText.cronMinute,
  hour: backupText.cronHour,
  monthDay: backupText.cronMonthDay,
  month: backupText.cronMonth,
  weekDay: backupText.cronWeekDay,
  date: backupText.cronDate,
  timeZone: backupText.cronTimeZone
};

const debounceMs = 250;
const { maxCronLength } = backupScheduleLimits;

function validPreview(result: BackupCronPreview) {
  if (!result || typeof result !== "object") return false;
  if ("issue" in result)
    return (
      typeof result.issue === "string" &&
      !("runs" in result) &&
      Object.hasOwn(messages, result.issue)
    );
  return (
    typeof result.calculatedAt === "string" &&
    Array.isArray(result.runs) &&
    result.runs.length === backupScheduleLimits.previewCount &&
    result.runs.every(
      (run, i, runs) =>
        typeof run === "string" &&
        Date.parse(run) > Date.parse(i === 0 ? result.calculatedAt : runs[i - 1]!)
    )
  );
}

// Only the response for the current schedule can enable Save, even if an old
// request completes late or a user switches modes during the debounce.
export function useCronPreview(timing: BackupTiming) {
  const [attempt, setAttempt] = useState(0);
  const expression = timing.kind === "cron" ? timing.expression : undefined;
  const timeZone = timing.kind === "cron" ? timing.timeZone : undefined;
  const request = useMemo(
    () => ({ attempt, expression, timeZone }),
    [attempt, expression, timeZone]
  );
  const [view, setView] = useState<{ request: typeof request; data: BackupCronPreview | null }>();

  useEffect(() => {
    if (!request.expression || request.expression.length > maxCronLength) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function load(canRetry: boolean) {
      const started = Date.now();
      let data: BackupCronPreview | null = null;
      try {
        const result = await requestJson<BackupCronPreview>(
          operationsBase + "backups/cron/preview",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              kind: "cron",
              expression: request.expression,
              timeZone: request.timeZone
            }),
            signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)])
          }
        );
        if (validPreview(result)) data = result;
      } catch {
        // A transport failure is retryable. Never treat it as a valid schedule.
      }
      if (controller.signal.aborted) return;
      if (data && "runs" in data) {
        // Use server time for the countdown. A slow response may already have
        // crossed a minute boundary, so discard that result and refresh once.
        const horizon = Date.parse(data.runs[0]!) - Date.parse(data.calculatedAt);
        const remaining = horizon - Math.max(0, Date.now() - started);
        if (remaining > 0) {
          timer = setTimeout(
            () => setAttempt((previous) => previous + 1),
            Math.min(remaining, 2_147_483_647)
          );
        } else if (canRetry) {
          timer = setTimeout(() => void load(false), debounceMs);
          return;
        } else data = null;
      }
      setView({ request, data });
    }
    timer = setTimeout(() => void load(true), debounceMs);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [request]);

  const result = view?.request === request ? view.data : undefined;
  const issue = result && "issue" in result ? result.issue : undefined;
  const localError =
    expression === ""
      ? backupText.cronSyntax
      : expression && expression.length > maxCronLength
        ? backupText.cronLength(maxCronLength)
        : "";
  const runs = result && "runs" in result ? result.runs : undefined;
  return {
    ready: timing.kind !== "cron" || !!runs,
    runs,
    expressionError: issue && issue !== "timeZone" ? messages[issue] : localError,
    zoneError: issue === "timeZone" ? messages.timeZone : "",
    failed: result === null,
    retry: () => setAttempt((previous) => previous + 1)
  };
}

export type CronPreview = ReturnType<typeof useCronPreview>;
