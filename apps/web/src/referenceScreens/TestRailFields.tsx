import type { TestRailField } from "@testhistory/contracts";
import { useEffect, useState } from "react";
import { getJson } from "../apiHttp.js";
import { toUserErrorMessage } from "../userFacingErrors.js";
import "./TestRailFields.css";

type Props = {
  projectId: string;
  onAdd?: (key: string, value: string) => void;
  full?: boolean;
};

const types: Record<number, string> = {
  1: "Строка",
  2: "Целое число",
  3: "Текст",
  4: "Ссылка",
  5: "Флажок",
  6: "Список",
  7: "Пользователь",
  8: "Дата",
  9: "Майлстоун",
  10: "Шаги",
  12: "Множественный выбор",
  13: "Сценарий BDD",
  15: "AI Automation"
};
const pageSize = 25;

function FieldList({ projectId, onAdd, full }: Props) {
  const [fields, setFields] = useState<TestRailField[]>();
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [offset, setOffset] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const url =
      "/api/v1/projects/" + encodeURIComponent(projectId) + "/integrations/testrail/fields";
    void getJson<{ items: TestRailField[] }>(url, { signal: controller.signal })
      .then(({ items }) => {
        if (!controller.signal.aborted) setFields(items);
      })
      .catch((cause) => {
        if (!controller.signal.aborted)
          setError(
            toUserErrorMessage(
              cause,
              "Не удалось загрузить поля TestRail. Закройте справочник и откройте снова."
            )
          );
      });
    return () => controller.abort();
  }, [projectId]);

  if (error) return <p role="alert">{error}</p>;
  if (!fields) return <p role="status">Загружаем справочник…</p>;
  const available = onAdd ? fields.filter((field) => field.key) : fields;
  if (!available.length)
    return <p>Нет доступных полей TestRail. Проверьте импорт в настройках проекта.</p>;
  const term = query.trim().toLowerCase();
  const matches = term
    ? available.filter((field) =>
        [field.key, field.label, field.systemName, "#" + field.fieldId]
          .join(" ")
          .toLowerCase()
          .includes(term)
      )
    : available;
  const buttonClass = onAdd ? undefined : "project-settings__button";
  return (
    <div className="rail-fields__body">
      <label>
        Поиск по названию или ID поля
        <input
          type="search"
          value={query}
          onInput={(event) => event.stopPropagation()}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.preventDefault();
          }}
          onChange={(event) => {
            setQuery(event.target.value);
            setOffset(0);
          }}
        />
      </label>
      {matches.length ? (
        <ul key={offset}>
          {matches.slice(offset, offset + pageSize).map((field) => {
            const key = field.key;
            return (
              <li key={field.id}>
                <div>
                  <strong>{field.label}</strong> · #{field.fieldId} ·{" "}
                  {types[field.typeId] ?? "Тип #" + field.typeId}
                  {field.required && " · Обязательное в TestRail"}
                  <p>
                    Проект #{field.sourceProjectId} · {field.systemName}
                  </p>
                  {key && key !== field.label && <p>В кейсе — {key}</p>}
                  {field.description && <p>{field.description}</p>}
                  {field.defaultValue && <p>По умолчанию — {field.defaultValue}</p>}
                  {!!field.options?.length && (
                    <p>Варианты — {field.options.map(({ label }) => label).join(", ")}</p>
                  )}
                  {!!field.templateIds?.length && <p>Шаблоны — #{field.templateIds.join(", #")}</p>}
                </div>
                {onAdd && key && (
                  <button
                    type="button"
                    disabled={full}
                    aria-label={"Добавить «" + key + "»"}
                    onClick={() => onAdd(key, field.defaultValue ?? "")}
                  >
                    Добавить
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p role="status">Совпадений нет.</p>
      )}
      {matches.length > pageSize && (
        <div className="rail-fields__pages">
          <button
            type="button"
            className={buttonClass}
            disabled={!offset}
            onClick={() => setOffset(offset - pageSize)}
          >
            Назад
          </button>
          <button
            type="button"
            className={buttonClass}
            disabled={offset + pageSize >= matches.length}
            onClick={() => setOffset(offset + pageSize)}
          >
            Далее
          </button>
          <span role="status">
            {offset + 1}–{Math.min(offset + pageSize, matches.length)} из {matches.length}
          </span>
        </div>
      )}
    </div>
  );
}

export function TestRailFields(props: Props) {
  const [open, setOpen] = useState(false);
  return (
    <details className="rail-fields" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>Справочник полей TestRail</summary>
      {open && <FieldList key={props.projectId} {...props} />}
    </details>
  );
}
