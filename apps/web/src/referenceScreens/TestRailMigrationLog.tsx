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
  if (attempt.status === "unfinished") return "Не завершён";
  if (attempt.status === "interrupted") return "Прерван";
  if (attempt.status === "stopped") return "Остановлен";
  return attempt.stages.some(needsReview) ? "Завершён с замечаниями" : "Завершён";
}

function stageStatus(item: StageLog, attempt: Attempt) {
  if (item.stage === attempt.failedAt) return statusText(attempt);
  if (item.complete) return needsReview(item) ? "Есть замечания" : "Готово";
  return "Не начато";
}

function StageRow({ item, attempt }: { item: StageLog; attempt: Attempt }) {
  const notes = [];
  if (item.failed) notes.push("Ошибок (" + item.failed + ")");
  if (item.conflicts) notes.push("Конфликтов (" + item.conflicts + ")");
  if (item.skipped) notes.push("Пропущено (" + item.skipped + ")");
  return (
    <li>
      <div className="rail-log-stage">
        <span>{stageNames[item.stage]}</span>
        <span>{stageStatus(item, attempt)}</span>
      </div>
      {!!item.batches && (
        <p>
          Пакеты ({item.batches}) · Обработано ({item.processed})
          {notes.length ? " · " + notes.join(" · ") : ""}
        </p>
      )}
      {!!item.issues.length && (
        <details className="rail-log-issues">
          <summary>Замечания ({item.issues.length})</summary>
          <IssueList items={item.issues} stage={item.stage} />
        </details>
      )}
      {item.possiblyTruncated && (
        <p>Сервер возвращает до 100 замечаний на пакет. Перечень может быть неполным.</p>
      )}
      {!!item.omitted && (
        <p>
          Пропущено замечаний ({item.omitted}). Лимит на попытку ({issueLimit}).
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
        <time dateTime={date.toISOString()}>{date.toLocaleString("ru-RU")}</time>
        {" · "}Проект TestRail #{attempt.sourceProjectId} · {statusText(attempt)}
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
            ? "Проверьте, что выбрана та же установка TestRail. Подготовка повтора отметит незавершённые разделы, разделы с замечаниями и зависимые данные. Перед импортом проверьте предпросмотр."
            : "Для повтора подключитесь к той же установке и выберите проект TestRail #" +
              attempt.sourceProjectId +
              "."}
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
          Скачать JSON
        </button>
        {!!retry.length && (
          <button
            type="button"
            className="project-settings__button"
            disabled={options.busy || !matches}
            onClick={() => options.onRetry(retry)}
          >
            Подготовить повтор
          </button>
        )}
      </div>
      {failed && <p role="alert">Не удалось скачать JSON. Проверьте разрешения браузера.</p>}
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
        <summary>Прежний журнал в браузере · {statusText(latest)}</summary>
        <p>
          Последние три попытки в этом браузере для текущего проекта и пользователя. Время указано
          по местному часовому поясу.
        </p>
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
