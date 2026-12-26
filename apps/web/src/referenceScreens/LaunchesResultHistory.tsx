import { commonText } from "../i18n/commonText.js";
import { resultText } from "../i18n/resultText.js";
import { formatStatus } from "../resultStatus.js";
import { ChevronRight } from "lucide-react";
import type { TestCaseHistoryPoint, TestResult } from "../m1Workspace.js";
import { getCurrentRunAttempts } from "../resultHistory.js";
import { formatHistoryDate, formatHistoryRailLabel } from "../resultFormatters.js";
import { getHistoryPoints } from "./LaunchesReferenceModel.js";
import { formatResultDuration } from "./LaunchesResultDuration.js";
import { StatusIcon } from "./LaunchesStatusIcon.js";

export type OpenHistoricalResult = (resultUuid: string, launchId: string) => void;
type HistoryProps = {
  onSelectResult: OpenHistoricalResult | undefined;
  result: TestResult;
};

function historyButtonProps(
  point: TestCaseHistoryPoint,
  onSelect: OpenHistoricalResult | undefined
) {
  const label = [
    point.launchName,
    point.variant,
    formatStatus(point.status),
    formatHistoryDate(point.startedAt),
    formatResultDuration(point.duration),
    point.flaky ? commonText.flaky : ""
  ]
    .filter(Boolean)
    .join(" · ");
  return {
    "aria-label": label,
    title: onSelect ? label : resultText.youCannotOpenResultFrom,
    disabled: onSelect === undefined,
    onClick: () => onSelect?.(point.resultUuid, point.launchId)
  };
}

export function ResultHistoryTab({ onSelectResult, result }: HistoryProps) {
  const historyPoints = getHistoryPoints(result);

  return (
    <div className="launches-reference-result-tab-panel">
      <section>
        <h4>{commonText.resultHistory}</h4>
        <p className="launches-reference-history-note">{resultText.eachLaunchShowsLastAttempt}</p>
        <HistoryList result={result} points={historyPoints} onSelectResult={onSelectResult} />
      </section>
    </div>
  );
}

export function ResultRetriesTab({ result }: { result: TestResult }) {
  return (
    <div className="launches-reference-result-tab-panel">
      <section>
        <h4>{commonText.retries}</h4>
        <p className="launches-reference-history-note">{resultText.theseAttemptsAreFromCurrent}</p>
        <RetryAttemptsSection result={result} />
      </section>
    </div>
  );
}

export function HistoryRail({ onSelectResult, result }: HistoryProps) {
  const points = getHistoryPoints(result).slice(0, 7);

  if (points.length === 0) {
    return (
      <h4>
        <span className="launches-reference-muted">{commonText.resultHistory}</span>
      </h4>
    );
  }

  return (
    <>
      <h4>{commonText.resultHistory}</h4>
      <div className="launches-reference-history-rail" aria-label={resultText.recentTestLaunches}>
        {points.map((point, index) => (
          <button
            key={`${point.resultUuid}-${index}`}
            type="button"
            {...historyButtonProps(point, onSelectResult)}
          >
            <span className={`launches-reference-history-status ${point.status}`}>
              {formatStatus(point.status)}
            </span>
            <span className="launches-reference-history-date">{formatHistoryRailLabel(point)}</span>
          </button>
        ))}
      </div>
    </>
  );
}

function RetryAttemptsSection({ result }: { result: TestResult }) {
  const attempts = getCurrentRunAttempts(result);

  if (attempts.length <= 1) {
    return <p className="launches-reference-muted">{resultText.thereWereNoRetriesCurrent}</p>;
  }

  return (
    <div className="launches-reference-attempts" aria-label={resultText.attemptsCurrentLaunch}>
      <h5>{resultText.attemptsCurrentLaunch}</h5>
      <div className="launches-reference-attempt-list">
        {attempts.map((attempt) => (
          <article className={attempt.final ? "is-final" : ""} key={attempt.attempt}>
            <span className={`launches-reference-status-mark ${attempt.status}`}>
              <StatusIcon status={attempt.status} />
            </span>
            <div>
              <strong>
                {commonText.attempt} {attempt.attempt}
                {attempt.final ? " " + commonText.finalResult : ""}
              </strong>
              <small>
                {formatStatus(attempt.status)}
                {attempt.startedAt ? ` · ${formatHistoryDate(attempt.startedAt)}` : ""}
                {attempt.message ? ` · ${attempt.message}` : ""}
              </small>
            </div>
            <em>{formatResultDuration(attempt.duration)}</em>
          </article>
        ))}
      </div>
    </div>
  );
}

function HistoryList({
  onSelectResult,
  points,
  result
}: HistoryProps & {
  points: TestCaseHistoryPoint[];
}) {
  if (points.length === 0) {
    return <p className="launches-reference-muted">{resultText.noHistoryYet}</p>;
  }

  return (
    <div className="launches-reference-history-table" aria-label={resultText.testLaunchHistory}>
      {points.map((point, index) => (
        <button
          key={`${point.resultUuid}-${index}`}
          type="button"
          aria-current={
            point.launchId === result.launchId && point.resultUuid === result.id
              ? "true"
              : undefined
          }
          {...historyButtonProps(point, onSelectResult)}
        >
          <span className={`launches-reference-status-mark ${point.status}`}>
            <StatusIcon status={point.status} />
          </span>
          <span className="launches-reference-history-copy">
            <strong>{point.launchName}</strong>
            <small>
              {formatStatus(point.status)}
              {point.startedAt ? ` · ${formatHistoryDate(point.startedAt)}` : ""}
              {point.flaky ? " " + commonText.flakySuffix : ""}
            </small>
            {point.variant && <small>{point.variant}</small>}
          </span>
          <em>{formatResultDuration(point.duration)}</em>
          {onSelectResult && <ChevronRight size={16} aria-hidden="true" />}
        </button>
      ))}
    </div>
  );
}
