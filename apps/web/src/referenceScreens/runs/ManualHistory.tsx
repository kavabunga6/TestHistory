import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import type { TestRailResultSource } from "@testhistory/contracts";
import { getJson, getBinary } from "../../apiHttp.js";
import { assignedToLabel, customStatus, verdicts, type RunCase } from "./runApi.js";

type Entry = Pick<RunCase, "result" | "comment" | "id"> & {
  kind: "result" | "legacy" | "comment";
  actorId?: string;
  createdAt?: string;
  testRail?: TestRailResultSource;
  files?: { id: string; name: string }[];
};

const stepVerdicts = [
  undefined,
  verdicts.passed,
  verdicts.blocked,
  verdicts.untested,
  verdicts.retest,
  verdicts.failed
];

function SourceDetails({ source }: { source: TestRailResultSource }) {
  const [expanded, setExpanded] = useState(false);
  const { steps, testId, resultId, version, elapsed, defects } = source;
  return (
    <>
      <small>
        {[
          "TestRail T" + testId,
          "Результат #" + resultId,
          version && "Версия " + version,
          elapsed && "Время " + elapsed,
          defects && "Дефекты " + defects,
          assignedToLabel(source)
        ]
          .filter(Boolean)
          .join(" · ")}
      </small>
      {!!steps?.length && (
        <button
          type="button"
          className="runs-link"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          Результаты шагов ({steps.length})
        </button>
      )}
      {expanded && steps && (
        <ol>
          {steps.map((step, i) => (
            <li key={i}>
              <b>
                {step.statusId === undefined
                  ? "Без оценки"
                  : (stepVerdicts[step.statusId] ?? customStatus(step))}
              </b>
              {step.content && <p>{step.content}</p>}
              {step.additionalInfo && <p>{step.additionalInfo}</p>}
              {step.expected && (
                <p>
                  <b>Ожидание</b> · {step.expected}
                </p>
              )}
              {step.actual && (
                <p>
                  <b>Фактически</b> · {step.actual}
                </p>
              )}
              {step.refs && (
                <p>
                  <b>Ссылки</b> · {step.refs}
                </p>
              )}
            </li>
          ))}
        </ol>
      )}
    </>
  );
}

function entryLabel(entry: Entry) {
  if (entry.kind === "comment")
    return entry.testRail && !entry.comment ? "Запись без оценки" : "Комментарий";
  return (entry.testRail && customStatus(entry.testRail)) ?? verdicts[entry.result];
}

export function ManualHistory({
  projectId,
  runId,
  item
}: {
  projectId: string;
  runId: string;
  item: RunCase;
}) {
  const [offset, setOffset] = useState(0);
  const [page, setPage] = useState<{ items: Entry[]; nextOffset?: number }>();
  const [error, setError] = useState(false);
  const base =
    "/api/v1/projects/" + encodeURIComponent(projectId) + "/test-runs/" + encodeURIComponent(runId);
  useEffect(() => {
    setOffset(0);
  }, [item]);
  useEffect(() => {
    const controller = new AbortController();
    setError(false);
    setPage(undefined);
    void getJson<{ items: Entry[]; nextOffset?: number }>(
      base + "/results?caseId=" + encodeURIComponent(item.id) + "&limit=10&offset=" + offset,
      { signal: controller.signal }
    )
      .then((data) => {
        if (!controller.signal.aborted) setPage(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => controller.abort();
  }, [base, item, offset]);
  async function download(id: string, name: string) {
    try {
      setError(false);
      const blob = await getBinary(base + "/result-files/" + encodeURIComponent(id));
      const link = document.createElement("a");
      link.download = name;
      link.href = URL.createObjectURL(blob);
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    } catch {
      setError(true);
    }
  }
  return (
    <section className="runs-log" aria-label="История проверок">
      {error && <span role="alert">Не удалось загрузить данные проверки.</span>}
      {!page && !error && <span role="status">Загружаем историю…</span>}
      {page?.items.length === 0 && "Оценок и комментариев пока нет."}
      {page?.items.map((entry) => (
        <article key={entry.id}>
          <div className="runs-actions">
            <b>{entryLabel(entry)}</b>
            <small>
              {entry.kind === "legacy"
                ? "Состояние до начала ведения истории"
                : [
                    entry.testRail?.createdByName,
                    entry.actorId,
                    entry.createdAt && new Date(entry.createdAt).toLocaleString("ru-RU")
                  ]
                    .filter(Boolean)
                    .join(" · ")}
            </small>
          </div>
          {entry.comment ? (
            <p>{entry.comment}</p>
          ) : (
            entry.kind === "comment" && !entry.testRail && <em>Комментарий удалён</em>
          )}
          {entry.testRail && <SourceDetails source={entry.testRail} />}
          {entry.files?.map((f) => (
            <button
              type="button"
              className="runs-link"
              key={f.id}
              aria-label={"Скачать " + f.name}
              onClick={() => void download(f.id, f.name)}
            >
              <Download size={15} aria-hidden="true" />
              <span>{f.name}</span>
            </button>
          ))}
        </article>
      ))}
      {(offset > 0 || page?.nextOffset !== undefined) && (
        <div className="runs-actions">
          {offset > 0 && (
            <button type="button" onClick={() => setOffset(offset - 10)}>
              Новее
            </button>
          )}
          {page?.nextOffset !== undefined && (
            <button type="button" onClick={() => setOffset(page.nextOffset!)}>
              Старше
            </button>
          )}
        </div>
      )}
    </section>
  );
}
