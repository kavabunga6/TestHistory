import type { TestRailAsset } from "@testhistory/contracts";
import { useEffect, useRef, useState } from "react";
import { ChevronDown, Download } from "lucide-react";
import { downloadFile } from "./TestRailDownload.js";
import { getBinary, requestJson } from "../apiHttp.js";

const kinds: Record<string, string> = {
  change: "История правок кейсов",
  file: "Дополнительные вложения",
  planEntry: "Группы прогонов",
  suite: "Наборы",
  baseline: "Базовые версии",
  section: "Разделы",
  configuration: "Конфигурации",
  caseType: "Типы кейсов",
  priority: "Приоритеты",
  status: "Статусы",
  resultField: "Поля результатов",
  caseMetadata: "Свойства кейсов",
  resultValues: "Значения полей результатов"
};
type Page = { items: TestRailAsset[]; nextOffset?: number };

function sourceId(item: TestRailAsset) {
  const value =
    item.kind === "file"
      ? item.data.attachmentId
      : item.kind === "planEntry"
        ? item.data.entryId
        : item.kind === "change"
          ? item.data.id
          : item.sourceKey;
  return typeof value === "number" || typeof value === "string" ? value : item.sourceKey;
}

function FileDownload({ endpoint, item }: { endpoint: string; item: TestRailAsset }) {
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  async function save() {
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setFailed(false);
    try {
      const data = await getBinary(endpoint + "/" + encodeURIComponent(item.id) + "/file", {
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(60000)])
      });
      if (controller.signal.aborted) return;
      downloadFile(item.name || "attachment", data);
    } catch {
      if (!controller.signal.aborted) setFailed(true);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  return (
    <div className="rail-row">
      <button
        className="project-settings__button"
        type="button"
        disabled={busy}
        onClick={() => void save()}
      >
        <Download size={16} /> Скачать файл
      </button>
      {failed && <p role="alert">Не удалось скачать вложение.</p>}
    </div>
  );
}
function ArchivePage({ endpoint, kind }: { endpoint: string; kind: string }) {
  const [page, setPage] = useState<Page>();
  const [offset, setOffset] = useState(0);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const limit = 20;
  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ offset: String(offset), limit: String(limit) });
    if (kind) params.set("kind", kind);
    setPage(undefined);
    setFailed(false);
    void requestJson<Page>(endpoint + "?" + params, {
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(60000)])
    })
      .then((result) => {
        if (!controller.signal.aborted) setPage(result);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [endpoint, offset, kind, retry]);
  if (failed)
    return (
      <div className="rail-row">
        <p role="alert">Не удалось загрузить архив TestRail.</p>
        <button
          type="button"
          className="project-settings__button"
          onClick={() => setRetry(retry + 1)}
        >
          Повторить
        </button>
      </div>
    );
  if (!page) return <p role="status">Загружаем архив…</p>;
  return (
    <>
      {page.items.length ? (
        <div className="rail-archive-items">
          {page.items.map((item) => (
            <details key={item.id}>
              <summary>
                {Object.hasOwn(kinds, item.kind) ? kinds[item.kind] : item.kind} ·{" "}
                {item.name ?? sourceId(item)}
              </summary>
              <p>ID в источнике · {sourceId(item)}</p>
              {item.ownerId && <p>Связанная запись · {item.ownerId}</p>}
              <pre>{JSON.stringify(item.data, null, 2)}</pre>
              {item.kind === "file" && <FileDownload item={item} endpoint={endpoint} />}
            </details>
          ))}
        </div>
      ) : (
        <p>Нет записей в архиве.</p>
      )}
      {(!!offset || page.nextOffset !== undefined) && (
        <div className="rail-log-actions">
          <button
            type="button"
            className="project-settings__button"
            disabled={!offset}
            onClick={() => setOffset(Math.max(0, offset - limit))}
          >
            Назад
          </button>
          <button
            type="button"
            className="project-settings__button"
            disabled={page.nextOffset === undefined}
            onClick={() => setOffset(page.nextOffset ?? offset)}
          >
            Далее
          </button>
        </div>
      )}
    </>
  );
}
export function TestRailArchive({ endpoint }: { endpoint: string }) {
  const [expanded, setExpanded] = useState(false);
  const [kind, setKind] = useState("");
  return (
    <div className="rail-form rail-log-container">
      <details className="rail-archive" onToggle={(event) => setExpanded(event.currentTarget.open)}>
        <summary>Архив TestRail</summary>
        {expanded && (
          <div className="rail-source">
            <label>
              Данные архива
              <span className="rail-select">
                <select value={kind} onChange={(event) => setKind(event.target.value)}>
                  <option value="">Все записи</option>
                  {Object.entries(kinds).map(([id, name]) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
                </select>
                <ChevronDown size={16} aria-hidden="true" />
              </span>
            </label>
            <ArchivePage key={kind} endpoint={endpoint} kind={kind} />
          </div>
        )}
      </details>
    </div>
  );
}
