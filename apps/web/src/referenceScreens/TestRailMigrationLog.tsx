import { commonText } from "../i18n/commonText.js";
import { locale } from "../i18n/language.js";
import { migrationText } from "../i18n/migrationText.js";
import { testRailText } from "../i18n/testRailText.js";
import type { TestRailImportStage as Stage } from "@testhistory/contracts";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { downloadReport } from "./TestRailDownload.js";
import { IssueList, stageNames } from "./TestRailAnalyzerImport.js";
import {
  type Attempt,
  type StageLog,
  readLegacyAttempts,
  currentActor,
  exportAttempt,
  failureMessage,
  fingerprint,
  issueLimit,
  needsReview,
  retryStages
} from "./TestRailMigrationHistory.js";
import "./TestRailMigrationLog.css";

type Options = {
  busy: boolean;
  sourceProjectId: number | undefined;
  deployment?: "cloud" | "server";
  baseUrl?: string | undefined;
  onRetry: (stages: Stage[]) => void;
};

function statusText(attempt: Attempt) {
  if (attempt.status === "unfinished") return migrationText.incomplete;
  if (attempt.status === "interrupted") return migrationText.interrupted;
  if (attempt.status === "stopped") return migrationText.stopped;
  return attempt.stages.some(needsReview)
    ? migrationText.completedWithWarnings
    : commonText.completed;
}

function stageStatus(item: StageLog, attempt: Attempt) {
  if (item.stage === attempt.failedAt) return statusText(attempt);
  if (item.complete) return needsReview(item) ? migrationText.hasWarnings : commonText.ready;
  return migrationText.notStarted;
}

function StageRow({ item, attempt }: { item: StageLog; attempt: Attempt }) {
  const notes = [];
  if (item.failed) notes.push(migrationText.errors + item.failed + ")");
  if (item.conflicts) notes.push(migrationText.conflicts + item.conflicts + ")");
  if (item.skipped) notes.push(migrationText.skipped + item.skipped + ")");
  return (
    <li>
      <div className="rail-log-stage">
        <span>{stageNames[item.stage]}</span>
        <span>{stageStatus(item, attempt)}</span>
      </div>
      {!!item.batches && (
        <p>
          {migrationText.batches}
          {item.batches}
          {migrationText.processed}
          {item.processed}){notes.length ? " · " + notes.join(" · ") : ""}
        </p>
      )}
      {!!item.issues.length && (
        <details className="rail-log-issues">
          <summary>
            {migrationText.warningCount}
            {item.issues.length})
          </summary>
          <IssueList items={item.issues} stage={item.stage} />
        </details>
      )}
      {item.possiblyTruncated && <p>{migrationText.serverReturnsUp100Warnings}</p>}
      {!!item.omitted && (
        <p>
          {migrationText.warningsOmitted}
          {item.omitted}
          {migrationText.limitPerAttempt}
          {issueLimit}).
        </p>
      )}
    </li>
  );
}

function LogAttempt({
  attempt,
  options,
  sourceHash
}: {
  attempt: Attempt;
  options: Options;
  sourceHash: string | undefined;
}) {
  const [failed, setFailed] = useState(false);
  const date = new Date(attempt.startedAt);
  const retry = retryStages(attempt);
  const matches =
    options.sourceProjectId === attempt.sourceProjectId &&
    (!attempt.sourceHash || attempt.sourceHash === sourceHash);
  const message = failureMessage(attempt);
  return (
    <article className="rail-log-attempt">
      <strong>
        <time dateTime={date.toISOString()}>{date.toLocaleString(locale)}</time>
        {" · "}
        {migrationText.testrailProject}
        {attempt.sourceProjectId} · {statusText(attempt)}
      </strong>
      {message && (
        <p>
          {attempt.httpStatus && "HTTP " + attempt.httpStatus + " · "}
          {message}
        </p>
      )}
      <ol className="rail-log-stages">
        {attempt.stages.map((item) => (
          <StageRow key={item.stage} item={item} attempt={attempt} />
        ))}
      </ol>
      {!!retry.length && (
        <p>
          {matches
            ? migrationText.makeSureYouveSelectedSame
            : migrationText.retryConnectSameInstanceSelect + attempt.sourceProjectId + "."}
        </p>
      )}
      <div className="rail-log-actions">
        <button
          type="button"
          className="project-settings__button"
          onClick={() => {
            try {
              downloadReport(
                "testrail-import-" + attempt.sourceProjectId + "-" + attempt.startedAt,
                exportAttempt(attempt)
              );
              setFailed(false);
            } catch {
              setFailed(true);
            }
          }}
        >
          {testRailText.downloadJson}
        </button>
        {!!retry.length && (
          <button
            type="button"
            className="project-settings__button"
            disabled={options.busy || !matches}
            onClick={() => options.onRetry(retry)}
          >
            {migrationText.prepareRetry}
          </button>
        )}
      </div>
      {failed && <p role="alert">{migrationText.couldntDownloadJsonFileCheck}</p>}
    </article>
  );
}

function subscribeActor(notify: () => void) {
  window.addEventListener("testhistory-auth-changed", notify);
  window.addEventListener("storage", notify);
  return () => {
    window.removeEventListener("testhistory-auth-changed", notify);
    window.removeEventListener("storage", notify);
  };
}
export function useTestRailActor() {
  return useSyncExternalStore(subscribeActor, currentActor, currentActor);
}
function useSourceHash({ deployment, baseUrl }: Options) {
  const [stamp, setStamp] = useState<{ identity: string; hash: string }>();
  const identity = useMemo(() => {
    if (!baseUrl || !deployment) return;
    try {
      const url = new URL(baseUrl.trim());
      if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash)
        return;
      url.pathname = url.pathname.replace(/(?:\/index\.php)?\/*$/i, "") + "/index.php";
      return JSON.stringify([deployment, url.href]);
    } catch {
      return;
    }
  }, [deployment, baseUrl]);
  useEffect(() => {
    if (!identity) return;
    let active = true;
    void fingerprint(identity)
      .then((hash) => {
        if (active) setStamp({ identity, hash });
      })
      .catch(() => {
        /* Keep retry disabled for snapshots with an unverified source. */
      });
    return () => {
      active = false;
    };
  }, [identity]);
  return stamp?.identity === identity ? stamp?.hash : undefined;
}
export function useTestRailMigrationLog(projectId: string, options: Options) {
  const actor = useTestRailActor();
  const sourceHash = useSourceHash(options);
  const [expanded, setExpanded] = useState(false);
  const [history, setHistory] = useState<{
    actor: string;
    projectId: string;
    attempts: Attempt[];
  }>();
  useEffect(() => {
    let active = true;
    void readLegacyAttempts(actor, projectId).then((attempts) => {
      if (active && attempts.length) setHistory({ actor, projectId, attempts });
    });
    return () => {
      active = false;
    };
  }, [actor, projectId]);
  if (!history || history.actor !== actor || history.projectId !== projectId) return null;
  const { attempts } = history;
  const latest = attempts[0];
  return latest ? (
    <div className="rail-form rail-log-container">
      <details
        className="rail-migration-log"
        onToggle={(event) => setExpanded(event.currentTarget.open)}
      >
        <summary>
          {migrationText.legacyBrowserLog} {statusText(latest)}
        </summary>
        <p>{migrationText.lastThreeAttemptsBrowserCurrent}</p>
        {expanded &&
          attempts.map((attempt, index) => (
            <LogAttempt
              key={attempt.startedAt + "-" + index}
              attempt={attempt}
              options={options}
              sourceHash={sourceHash}
            />
          ))}
      </details>
    </div>
  ) : null;
}
