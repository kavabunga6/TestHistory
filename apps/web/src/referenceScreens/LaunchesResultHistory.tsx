import { ChevronRight } from "lucide-react";
import type { TestCaseHistoryPoint, TestResult } from "../m1Workspace.js";
import { getCurrentRunAttempts } from "../resultHistory.js";
import {
  formatHistoryDate,
  formatHistoryRailLabel,
  formatStatus
} from "./LaunchesReferenceFormatters.js";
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
    point.flaky ? "нестабилен" : ""
  ]
    .filter(Boolean)
    .join(" · ");
  return {
    "aria-label": label,
    title: onSelect ? label : "Навигация к результату недоступна в этом контексте",
    disabled: onSelect === undefined,
    onClick: () => onSelect?.(point.resultUuid, point.launchId)
  };
}

export function ResultHistoryTab({ onSelectResult, result }: HistoryProps) {
  const historyPoints = getHistoryPoints(result);

  return (
    <div className="launches-reference-result-tab-panel">
      <section>
        <h4>История результатов</h4>
        <p className="launches-reference-history-note">
          В каждом запуске показана последняя попытка для каждого набора параметров.
        </p>
        <HistoryList result={result} points={historyPoints} onSelectResult={onSelectResult} />
      </section>
    </div>
  );
}

export function ResultRetriesTab({ result }: { result: TestResult }) {
  return (
    <div className="launches-reference-result-tab-panel">
      <section>
        <h4>Перезапуски</h4>
        <p className="launches-reference-history-note">
          Попытки относятся только к текущему запуску. Итоговой считается последняя попытка.
        </p>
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
        <span className="launches-reference-muted">История результатов</span>
      </h4>
    );
  }

  return (
    <>
      <h4>История результатов</h4>
      <div className="launches-reference-history-rail" aria-label="Последние запуски теста">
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
    return <p className="launches-reference-muted">В текущем запуске перезапусков не было.</p>;
  }

  return (
    <div className="launches-reference-attempts" aria-label="Попытки текущего запуска">
      <h5>Попытки текущего запуска</h5>
      <div className="launches-reference-attempt-list">
        {attempts.map((attempt) => (
          <article className={attempt.final ? "is-final" : ""} key={attempt.attempt}>
            <span className={`launches-reference-status-mark ${attempt.status}`}>
              <StatusIcon status={attempt.status} />
            </span>
            <div>
              <strong>
                Попытка {attempt.attempt}
                {attempt.final ? " · итоговый результат" : ""}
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
    return <p className="launches-reference-muted">История пока пустая.</p>;
  }

  return (
    <div className="launches-reference-history-table" aria-label="История запусков теста">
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
              {point.flaky ? " · нестабилен" : ""}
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
