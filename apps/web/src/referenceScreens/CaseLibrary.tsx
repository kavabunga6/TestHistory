import type { CaseLibraryContent, CaseLibraryItem } from "@testhistory/contracts";
import {
  Archive,
  ArchiveRestore,
  BookOpen,
  ChevronLeft,
  FileStack,
  ListPlus,
  Pencil,
  Plus,
  Search,
  X
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { getJson, requestJson } from "../apiHttp.js";
import { toUserErrorMessage } from "../userFacingErrors.js";
import type { ClipboardStep } from "./caseStepClipboard.js";

type Kind = CaseLibraryItem["kind"];
export type LibraryRequest = {
  kind: Kind;
  step?: ClipboardStep;
  onInsert?: (steps: ClipboardStep[]) => void;
  remaining?: number;
};
type Edit = { item?: CaseLibraryItem; kind: Kind; name: string; content: CaseLibraryContent };
const plural = { step: "Шаги", template: "Шаблоны" };
const singular = { step: "Общий шаг", template: "Шаблон кейса" };

export function CaseLibrary({
  request,
  projectId,
  onClose,
  readTemplate,
  apply
}: {
  request: LibraryRequest;
  projectId: string;
  onClose: () => void;
  readTemplate: () => { name: string; content: CaseLibraryContent } | string;
  apply: (content: CaseLibraryContent) => string | undefined;
}) {
  const url = "/api/v1/projects/" + encodeURIComponent(projectId) + "/case-library";
  const [list, setList] = useState<{ items: CaseLibraryItem[]; canWrite: boolean }>();
  const [tab, setTab] = useState<Kind | "archive">(request.kind);
  const [edit, setEdit] = useState<Edit | undefined>(() =>
    request.step
      ? {
          kind: "step",
          name: request.step.action.trim().slice(0, 200),
          content: { manualSteps: [request.step] }
        }
      : undefined
  );
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(0);
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current;
    el?.showModal?.();
    return () => el?.close?.();
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    getJson<NonNullable<typeof list>>(url, { signal: controller.signal }).then(
      (response) => {
        if (!controller.signal.aborted) setList(response);
      },
      () => {
        if (!controller.signal.aborted) setError("Не удалось загрузить библиотеку проекта.");
      }
    );
    return () => controller.abort();
  }, [url, retry]);
  useEffect(() => {
    ref.current?.querySelector<HTMLInputElement>("input")?.focus();
  }, [Boolean(edit)]);
  const items = (list?.items ?? []).filter(
    (item) =>
      (tab === "archive" ? item.archived : !item.archived && item.kind === tab) &&
      [
        item.name,
        item.testRail ? "TestRail #" + item.testRail.sourceId : "",
        item.content.description,
        ...item.content.manualSteps.flatMap((s) => [s.action, s.expected])
      ]
        .join(" ")
        .toLowerCase()
        .includes(search.trim().toLowerCase())
  );
  function reset() {
    setNotice("");
    setError("");
    setEdit(undefined);
    setSearch("");
  }
  async function write(body: Partial<CaseLibraryItem>, id?: string) {
    if (busy || !list?.canWrite) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const item = await requestJson<CaseLibraryItem>(
        id ? url + "/" + encodeURIComponent(id) : url,
        {
          method: id ? "PATCH" : "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body)
        }
      );
      setList({ ...list, items: [item, ...list.items.filter((previous) => previous.id !== id)] });
      if (edit) setTab(edit.kind);
      reset();
      setNotice(
        item.archived
          ? "Перенесено в архив"
          : body.archived === false
            ? "Восстановлено"
            : "Сохранено в библиотеке"
      );
    } catch (e) {
      setError(
        toUserErrorMessage(e, "Не удалось обновить библиотеку. Проверьте поля и повторите попытку.")
      );
    } finally {
      setBusy(false);
    }
  }
  function save() {
    if (!edit || !edit.name.trim() || busy) return;
    if (edit.item && group) {
      void write({ name: edit.name.trim() }, edit.item.id);
      return;
    }
    const body = { name: edit.name.trim(), content: edit.content };
    void write(edit.item ? body : { ...body, kind: edit.kind }, edit.item?.id);
  }
  function exceedsLimit(item: CaseLibraryItem) {
    return (
      item.kind === "step" &&
      request.remaining !== undefined &&
      item.content.manualSteps.length > request.remaining
    );
  }
  function insert(item: CaseLibraryItem) {
    if (exceedsLimit(item)) return;
    if (item.kind === "step" && request.onInsert) {
      request.onInsert(item.content.manualSteps);
    } else {
      const problem = apply(item.content);
      if (problem) {
        setError(problem);
        return;
      }
    }
    onClose();
  }
  function fromTemplate() {
    const value = readTemplate();
    if (typeof value === "string") {
      setError(value);
      return;
    }
    reset();
    setEdit({ kind: "template", name: value.name.slice(0, 200), content: value.content });
  }
  function changeStep(key: keyof ClipboardStep, value: string) {
    if (!edit) return;
    setEdit({
      ...edit,
      content: {
        manualSteps: [{ action: "", expected: "", ...edit.content.manualSteps[0], [key]: value }]
      }
    });
  }
  const step = edit?.content.manualSteps[0];
  const group = edit?.kind === "step" && edit.content.manualSteps.length > 1;
  return (
    <dialog
      ref={ref}
      className="case-library"
      aria-labelledby="case-library-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (
          (e.key === "Enter" && e.target instanceof HTMLInputElement) ||
          ((e.ctrlKey || e.metaKey) && e.code === "KeyS")
        ) {
          e.preventDefault();
          if (edit && !e.repeat && !e.nativeEvent.isComposing) save();
        }
      }}
      onPaste={(e) => e.stopPropagation()}
      onDrop={(e) => e.stopPropagation()}
    >
      <div className="case-library__bar">
        {edit ? (
          <button type="button" aria-label="Назад в библиотеку" disabled={busy} onClick={reset}>
            <ChevronLeft size={18} />
          </button>
        ) : (
          <BookOpen size={22} aria-hidden="true" />
        )}
        <h3 id="case-library-title">{edit ? singular[edit.kind] : "Библиотека проекта"}</h3>
        <button type="button" disabled={busy} onClick={onClose} aria-label="Закрыть библиотеку">
          <X size={18} />
        </button>
      </div>
      {!edit && (
        <label className="case-library__search">
          <Search size={16} />
          <input
            aria-label="Поиск в библиотеке"
            placeholder="Поиск по названию и сценарию"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
      )}
      {!edit && (
        <div className="case-library__bar">
          <div className="case-library__tabs">
            {(["step", "template", "archive"] as const).map((key) => (
              <button
                key={key}
                type="button"
                disabled={busy}
                aria-pressed={tab === key}
                onClick={() => {
                  reset();
                  setTab(key);
                }}
              >
                {key === "archive" ? "Архив" : plural[key]}
              </button>
            ))}
          </div>
          {list?.canWrite && tab !== "archive" && (
            <button
              type="button"
              className="case-library__primary"
              disabled={busy}
              onClick={
                tab === "template"
                  ? fromTemplate
                  : () => {
                      reset();
                      setEdit({
                        kind: "step",
                        name: "",
                        content: { manualSteps: [{ action: "", expected: "" }] }
                      });
                    }
              }
            >
              <Plus size={16} />
              {tab === "template" ? "Сохранить как шаблон" : "Новый шаг"}
            </button>
          )}
        </div>
      )}
      {error ? (
        <div className="case-library__bar">
          <small role="alert">{error}</small>
          {!list && (
            <button
              type="button"
              onClick={() => {
                setError("");
                setRetry(retry + 1);
              }}
            >
              Повторить
            </button>
          )}
        </div>
      ) : notice ? (
        <small role="status">{notice}</small>
      ) : null}
      {!list && !error ? <p>Загружаем библиотеку…</p> : null}
      {list && edit ? (
        <div className="case-library__edit">
          <label>
            Название в библиотеке
            <input
              maxLength={200}
              value={edit.name}
              onChange={(e) => setEdit({ ...edit, name: e.target.value })}
            />
          </label>
          {group ? (
            <>
              <p>
                Группу можно переименовать. Для изменения шагов обновите их в TestRail и повторите
                импорт.
              </p>
              <Preview content={edit.content} />
            </>
          ) : edit.kind === "step" ? (
            <>
              <label>
                Действие
                <textarea
                  rows={3}
                  maxLength={50000}
                  value={step?.action ?? ""}
                  onChange={(e) => changeStep("action", e.target.value)}
                />
              </label>
              <label>
                Ожидание
                <textarea
                  rows={3}
                  maxLength={50000}
                  value={step?.expected ?? ""}
                  onChange={(e) => changeStep("expected", e.target.value)}
                />
              </label>
              <p>
                Сохранятся только действие и ожидание. Вставленные копии можно менять независимо.
              </p>
            </>
          ) : (
            <>
              <p>
                В шаблон войдут описание, предусловия, сценарий, ожидания, теги и свойства. Папка,
                люди, ссылки, файлы и привязки АТ останутся только в кейсе.
              </p>
              {edit.item && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    const value = readTemplate();
                    if (typeof value === "string") {
                      setError(value);
                      return;
                    }
                    setEdit({ ...edit, content: value.content });
                    setNotice("Для сохранения подготовлена замена содержимого.");
                    setError("");
                  }}
                >
                  Заменить содержимым открытого кейса
                </button>
              )}
              <Preview content={edit.content} />
            </>
          )}
          {!list.canWrite && <p role="alert">У вас есть доступ только к чтению библиотеки.</p>}
          <button
            type="button"
            className="case-library__primary"
            onClick={save}
            disabled={
              !list.canWrite ||
              !edit.name.trim() ||
              busy ||
              (edit.kind === "step" && !step?.action.trim())
            }
          >
            Сохранить в библиотеке
          </button>
        </div>
      ) : (
        list && (
          <div className="case-library__items">
            {tab === "template" && (
              <p>
                Шаблон добавит шаги в конец, заполнит пустые тексты, добавит поля и теги. Тип,
                приоритет, оценка и свойства автоматизации обновятся.
              </p>
            )}
            {!items.length && (
              <p>
                {search
                  ? "Совпадений нет"
                  : tab === "archive"
                    ? "В архиве пока пусто"
                    : tab === "step"
                      ? "Здесь будут общие шаги. Создайте шаг или сохраните его из сценария."
                      : "Сохраните открытый кейс как шаблон, чтобы использовать его в других проверках."}
              </p>
            )}
            {items.map((item) => (
              <article key={item.id}>
                <div className="case-library__bar">
                  {item.kind === "step" ? <ListPlus size={18} /> : <FileStack size={18} />}
                  <strong>{item.name}</strong>
                  <div className="case-library__actions">
                    {list.canWrite && (
                      <>
                        {!item.archived && (
                          <button
                            type="button"
                            disabled={busy}
                            title="Изменить"
                            aria-label={"Изменить «" + item.name + "»"}
                            onClick={() => {
                              reset();
                              setEdit({
                                item,
                                kind: item.kind,
                                name: item.name,
                                content: item.content
                              });
                            }}
                          >
                            <Pencil size={16} />
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busy}
                          title={item.archived ? "Восстановить" : "В архив"}
                          aria-label={
                            (item.archived ? "Восстановить «" : "В архив «") + item.name + "»"
                          }
                          onClick={() => void write({ archived: !item.archived }, item.id)}
                        >
                          {item.archived ? <ArchiveRestore size={16} /> : <Archive size={16} />}
                        </button>
                      </>
                    )}
                    {!item.archived && (
                      <button
                        type="button"
                        className="case-library__insert"
                        disabled={busy || exceedsLimit(item)}
                        onClick={() => insert(item)}
                      >
                        {item.kind === "template" ? "Применить" : "Вставить"}
                      </button>
                    )}
                  </div>
                </div>
                {item.testRail && (
                  <p>
                    TestRail · {item.kind === "step" ? "Общий шаг" : "Шаблон"} #
                    {item.testRail.sourceId} · Проект #{item.testRail.sourceProjectId}
                    {item.testRail.isDefault && " · По умолчанию"}
                    {!!item.testRail.fieldIds?.length &&
                      " · Полей в шаблоне " + item.testRail.fieldIds.length}
                  </p>
                )}
                {!item.archived && exceedsLimit(item) && (
                  <p>
                    Для вставки нужно шагов — {item.content.manualSteps.length}. Осталось мест —{" "}
                    {request.remaining}.
                  </p>
                )}
                {item.kind === "step" && item.content.manualSteps.length === 1 ? (
                  <p>
                    {item.content.manualSteps[0]?.action}
                    {item.content.manualSteps[0]?.expected && (
                      <>
                        <br />
                        Ожидание — {item.content.manualSteps[0].expected}
                      </>
                    )}
                  </p>
                ) : (
                  <Preview content={item.content} />
                )}
              </article>
            ))}
          </div>
        )
      )}
    </dialog>
  );
}

function Preview({ content }: { content: CaseLibraryContent }) {
  return (
    <details>
      <summary>
        Шагов {content.manualSteps.length} · Полей {Object.keys(content.customFields ?? {}).length}{" "}
        · Предпросмотр
      </summary>
      {content.description && <p>{content.description}</p>}
      {content.precondition && <p>{content.precondition}</p>}
      <ol>
        {content.manualSteps.map((step, i) => (
          <li key={i}>
            {step.action}
            {step.expected && " → " + step.expected}
          </li>
        ))}
      </ol>
      {content.expectedResult && <p>{content.expectedResult}</p>}
      {Object.entries(content.customFields ?? {}).map(([name, value]) => (
        <p key={name}>
          {name} — {value}
        </p>
      ))}
    </details>
  );
}
