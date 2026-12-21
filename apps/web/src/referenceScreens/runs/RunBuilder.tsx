import { useEffect, useRef, useState } from "react";
import { Check, Plus, Trash2 } from "lucide-react";
import { createTestPlan, updateTestPlan, type TestPlanReadModel } from "../../automationApi.js";
import { toUserErrorMessage } from "../../userFacingErrors.js";
import {
  asThql,
  isNumeric,
  buildQuery,
  fields,
  isDynamic,
  newCondition,
  operators,
  ops,
  options,
  selectorLabel,
  type Condition
} from "./runFilters.js";
import {
  createRun,
  loadMilestones,
  milestoneLabel,
  planLabel,
  previewCases,
  type Milestone,
  type Preview,
  type Selector
} from "./runApi.js";
import { RunDialog } from "./RunDialog.js";

export type BuilderInput = {
  kind: "run" | "plan" | "filter";
  plan?: TestPlanReadModel;
  initialQuery?: string;
  folder?: string | undefined;
  caseView?: import("../../workspaceRouting.js").CaseView;
  initialName?: string;
  milestoneId?: string;
  ids?: string[];
};
type Props = {
  projectId: string;
  initial: BuilderInput;
  plans?: TestPlanReadModel[];
  writable: boolean;
  onClose: () => void;
  onFilter?: ((query: string) => void) | undefined;
  onPlanSaved?: (plan: TestPlanReadModel) => void;
};
const kindLabels = { filter: "Фильтр", plan: "Тест-план", run: "Прогон" };
const presets = [
  ["Падения АТ", 'status in ["failed", "broken"]'],
  ["Без запусков", "totalResults = 0"],
  ["Smoke", 'tag = "smoke"'],
  ["Высокий приоритет", 'priority in ["high", "critical"]']
] as const;
function Conditions({
  value,
  onChange
}: {
  value: Condition[];
  onChange: (items: Condition[]) => void;
}) {
  const next = useRef(1);
  return (
    <>
      {value.map((item, index) => {
        const update = (patch: Partial<Condition>) =>
          onChange(value.map((x) => (x.id === item.id ? { ...x, ...patch } : x)));
        const choices = options[item.field];
        const number = index + 1;
        return (
          <div key={item.id} className="runs-condition">
            <select
              aria-label={"Поле " + number}
              value={item.field}
              onChange={(e) => update(newCondition(item.id, e.target.value as Condition["field"]))}
            >
              {Object.entries(fields).map(([field, label]) => (
                <option key={field} value={field}>
                  {label}
                </option>
              ))}
            </select>
            <select
              aria-label={"Оператор " + number}
              value={item.op}
              onChange={(e) => update({ op: e.target.value as Condition["op"] })}
            >
              {operators(item.field).map((op) => (
                <option key={op} value={op}>
                  {ops[op]}
                </option>
              ))}
            </select>
            {choices ? (
              <select
                aria-label={"Значение " + number}
                value={item.value}
                onChange={(e) => update({ value: e.target.value })}
              >
                {Object.entries(choices).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            ) : (
              <input
                required
                placeholder="Значение"
                aria-label={"Значение " + number}
                type={isNumeric(item.field) ? "number" : "text"}
                step={item.field === "totalResults" ? 1 : "any"}
                min="0"
                value={item.value}
                onChange={(e) => update({ value: e.target.value })}
              />
            )}
            <button
              className="runs-square"
              type="button"
              aria-label={"Удалить условие " + number}
              onClick={() => onChange(value.filter((x) => x.id !== item.id))}
            >
              <Trash2 size={16} />
            </button>
          </div>
        );
      })}
      <div>
        <button type="button" onClick={() => onChange([...value, newCondition(next.current++)])}>
          <Plus size={16} />
          Добавить условие
        </button>
      </div>
    </>
  );
}

export function RunBuilder({
  projectId,
  initial,
  plans = [],
  writable,
  onClose,
  onFilter,
  onPlanSaved
}: Props) {
  const [pickedPlan, setPickedPlan] = useState("");
  const activePlans = plans.filter((item) => item.status === "active");
  const [kind, setKind] = useState(initial.kind);
  const plan =
    initial.plan ??
    (kind === "run" ? activePlans.find((item) => item.id === pickedPlan) : undefined);
  const fromPlan = Boolean(plan && kind === "run");
  const [name, setName] = useState(initial.initialName ?? plan?.name ?? "");
  const [milestone, setMilestone] = useState(initial.milestoneId ?? "");
  const [milestones, setMilestones] = useState<Milestone[]>([]);
  const [milestoneError, setMilestoneError] = useState(false);
  const [dynamic, setDynamic] = useState(!plan || isDynamic(plan.selector));
  const [base, setBase] = useState(initial.initialQuery ?? plan?.selector.thql ?? "");
  const [limitToIds, setLimitToIds] = useState(
    Boolean(initial.ids?.length || plan?.selector.testCaseIds?.length)
  );
  const [conditions, setConditions] = useState<Condition[]>([]);
  const [match, setMatch] = useState<"and" | "or">("and");
  const [preview, setPreview] = useState<{ key: string; data?: Preview; error?: string }>();
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const [find, setFind] = useState("");
  const [size, setSize] = useState(50);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const query = buildQuery(base, conditions, match);
  const ids = initial.ids ?? plan?.selector.testCaseIds;
  const tags = plan?.selector.tags;
  const scopedQuery =
    initial.caseView || initial.folder !== undefined
      ? asThql(query, initial.caseView, initial.folder)
      : query;
  const selector: Selector =
    fromPlan && plan
      ? { ...plan.selector }
      : {
          ...(limitToIds && ids?.length ? { testCaseIds: ids } : {}),
          ...(tags?.length ? { tags } : {}),
          ...(scopedQuery ? { thql: scopedQuery } : {})
        };
  if (!Object.keys(selector).length) selector.thql = 'view = "current"';
  const key = JSON.stringify(selector);
  const valid = fromPlan || (conditions.every((x) => x.value.trim()) && scopedQuery.length <= 4000);
  const current = valid && preview?.key === key ? preview : undefined;
  const items = current?.data?.items ?? [];
  const fixed = (kind === "plan" && !dynamic) || (kind === "run" && !fromPlan);
  const renameOnly =
    kind === "plan" &&
    !dynamic &&
    plan &&
    !isDynamic(plan.selector) &&
    limitToIds &&
    !query &&
    !excluded.size;
  const selected = fixed ? items.filter((x) => !excluded.has(x.id)) : items;
  const visible = items.filter((x) =>
    (x.name + " " + x.id).toLowerCase().includes(find.trim().toLowerCase())
  );
  useEffect(() => {
    if (kind !== "run") return;
    let active = true;
    void loadMilestones(projectId)
      .then(({ items }) => {
        if (active) setMilestones(items.filter((x) => x.status === "open"));
      })
      .catch(() => {
        if (active) setMilestoneError(true);
      });
    return () => {
      active = false;
    };
  }, [projectId, kind]);
  useEffect(() => {
    if (!valid) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void previewCases(projectId, JSON.parse(key) as Selector, controller.signal)
        .then((data) => {
          if (!controller.signal.aborted) setPreview({ key, data });
        })
        .catch((e) => {
          if (!controller.signal.aborted)
            setPreview({
              key,
              error: toUserErrorMessage(e, "Не удалось проверить условия. Проверьте THQL.")
            });
        });
    }, 260);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [projectId, key, valid]);

  const submit = async () => {
    if (!current?.data) return;
    if (kind === "filter") {
      onFilter?.(query);
      onClose();
      return;
    }
    const title = name.trim();
    if (!title) return setError("Введите название.");
    const fixedSelector = { testCaseIds: selected.map((item) => item.id) };
    setBusy(true);
    setError(undefined);
    try {
      if (kind === "plan") {
        const body = { name: title, selector: dynamic ? selector : fixedSelector };
        const saved = plan
          ? await updateTestPlan(projectId, plan.id, renameOnly ? { name: title } : body)
          : await createTestPlan(projectId, body);
        if (onPlanSaved) onPlanSaved(saved);
        else window.location.hash = "#runs/plans";
      } else {
        const run = await createRun(projectId, {
          name: title,
          ...(milestone ? { milestoneId: milestone } : {}),
          ...(plan ? { testPlanId: plan.id } : { selector: fixedSelector })
        });
        window.location.hash = "#runs/" + encodeURIComponent(run.id);
      }
      onClose();
    } catch (e) {
      setError(toUserErrorMessage(e, "Не удалось сохранить. Проверьте состав и права проекта."));
      setBusy(false);
    }
  };
  const submitLabel =
    kind === "filter" ? "Применить" : kind === "plan" ? "Сохранить план" : "Создать прогон";
  const requiredItems = kind === "run" || (kind === "plan" && !dynamic && !renameOnly);
  const canSubmit =
    Boolean(current?.data) && (!requiredItems || (selected.length > 0 && selected.length <= 10000));
  return (
    <RunDialog
      withPreview
      title={
        kind === "filter"
          ? "Фильтр тест-кейсов"
          : kind === "plan"
            ? plan
              ? "Изменить тест-план"
              : "Новый тест-план"
            : "Новый прогон"
      }
      onSubmit={() => void submit()}
      onClose={onClose}
      busy={busy}
      error={error}
      actions={
        <button type="submit" className="runs-primary" disabled={busy || !canSubmit}>
          {busy ? "Сохраняем…" : submitLabel}
        </button>
      }
    >
      {onFilter && writable && (
        <div className="runs-switch">
          {(["filter", "plan", "run"] as const).map((item) => (
            <button
              key={item}
              type="button"
              aria-pressed={kind === item}
              onClick={() => {
                setKind(item);
                setError(undefined);
              }}
            >
              {kindLabels[item]}
            </button>
          ))}
        </div>
      )}
      {activePlans.length > 0 && kind === "run" && !initial.plan && !initial.ids && (
        <label>
          Источник кейсов
          <select
            aria-label="Источник кейсов"
            value={pickedPlan}
            onChange={(e) => {
              const id = e.target.value;
              const previous = activePlans.find((p) => p.id === pickedPlan);
              const next = activePlans.find((p) => p.id === id);
              if (!name || name === previous?.name) setName(next?.name ?? "");
              setPickedPlan(id);
            }}
          >
            <option value="">Подобрать по условиям</option>
            {activePlans.map((p) => (
              <option key={p.id} value={p.id}>
                {planLabel(p)}
              </option>
            ))}
          </select>
        </label>
      )}
      {kind !== "filter" && (
        <div className="runs-pair">
          <label>
            Название
            <input
              required
              maxLength={200}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Регресс перед релизом"
            />
          </label>
          {kind === "run" ? (
            <label>
              Майлстоун
              <select
                aria-label="Майлстоун"
                value={milestone}
                onChange={(e) => setMilestone(e.target.value)}
              >
                <option value="">Без майлстоуна</option>
                {milestones.map((m) => (
                  <option key={m.id} value={m.id}>
                    {milestoneLabel(m)}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <label>
              Состав плана
              <select
                aria-label="Состав плана"
                value={dynamic ? "dynamic" : "fixed"}
                onChange={(e) => {
                  setDynamic(e.target.value === "dynamic");
                  if (e.target.value === "dynamic" && plan && !isDynamic(plan.selector))
                    setLimitToIds(false);
                }}
              >
                <option value="dynamic">Динамический</option>
                <option value="fixed">Фиксированный</option>
              </select>
            </label>
          )}
        </div>
      )}
      {kind === "run" && milestoneError && (
        <span className="runs-error">Не удалось загрузить майлстоуны.</span>
      )}
      {kind === "plan" && (
        <p>
          {dynamic
            ? "При создании каждого прогона условия применятся к актуальному каталогу."
            : "Сохранятся ID отмеченных кейсов. Новые совпадения автоматически не добавятся."}
        </p>
      )}
      {fromPlan && plan ? (
        <div className="runs-note">
          <strong>{planLabel(plan)}</strong>
          <p>{selectorLabel(plan.selector)}</p>
        </div>
      ) : (
        <div className="runs-conditions">
          {initial.folder !== undefined && (
            <p>
              {initial.folder ? "Папка и подпапки · " + initial.folder : "Только кейсы без папки"}
            </p>
          )}
          <div className="runs-between">
            <h3>Условия отбора</h3>
            {conditions.length > 1 && (
              <select
                aria-label="Связь условий"
                value={match}
                onChange={(e) => setMatch(e.target.value === "and" ? "and" : "or")}
              >
                <option value="and">Все условия · И</option>
                <option value="or">Любое условие · ИЛИ</option>
              </select>
            )}
          </div>
          {ids && (
            <label className="runs-check">
              <input
                type="checkbox"
                checked={limitToIds}
                onChange={(e) => setLimitToIds(e.target.checked)}
              />
              Только исходные кейсы ({ids.length})
            </label>
          )}
          {tags?.length ? <span>Теги плана · {tags.join(", ")}</span> : null}
          <div className="runs-actions">
            {presets.map(([label, expr]) => (
              <button
                key={label}
                type="button"
                aria-pressed={base === expr}
                onClick={() => setBase(base === expr ? "" : expr)}
              >
                {label}
              </button>
            ))}
          </div>
          <label>
            Базовый фильтр THQL
            <input
              placeholder="Все кейсы вне архива"
              maxLength={4000}
              value={base}
              onChange={(e) => setBase(e.target.value)}
            />
          </label>
          <Conditions value={conditions} onChange={setConditions} />
          {conditions.length > 0 && valid && <code>{query}</code>}
        </div>
      )}
      <div className="runs-preview-tools">
        <h3 aria-live="polite">
          {!valid
            ? scopedQuery.length > 4000
              ? "Лимит THQL — 4 000 символов"
              : "Заполните условия"
            : current?.data
              ? fixed
                ? "Выбрано " + selected.length + " из " + items.length
                : "Найдено кейсов (" + items.length + ")"
              : current?.error
                ? "Ошибка фильтра"
                : "Подбираем кейсы…"}
        </h3>
        <input
          type="search"
          aria-label="Поиск внутри выборки"
          placeholder="Поиск"
          value={find}
          onChange={(e) => setFind(e.target.value)}
        />
        {fixed && (
          <button
            type="button"
            disabled={!items.length}
            onClick={() =>
              setExcluded(
                selected.length === items.length ? new Set(items.map((x) => x.id)) : new Set()
              )
            }
          >
            {items.length && selected.length === items.length ? "Снять выбор" : "Выбрать все"}
          </button>
        )}
      </div>
      <div className="runs-preview-region" aria-busy={valid && !current}>
        {current?.error && (
          <p role="alert" className="runs-error">
            {current.error}
          </p>
        )}
        {requiredItems && selected.length > 10000 && (
          <p className="runs-error">Уточните фильтр до 10 000 кейсов.</p>
        )}
        {current?.data && !items.length && (
          <p>Нет совпадений. Проверьте условия и состав проекта.</p>
        )}
        {current?.data &&
          ids &&
          limitToIds &&
          ids.length > items.length &&
          !query &&
          !tags?.length && (
            <p>
              Недоступно или в архиве · {ids.length - items.length}.{" "}
              {renameOnly
                ? "При переименовании состав плана сохранится."
                : "Для прогона доступны только действующие кейсы."}
            </p>
          )}
        {items.length > 0 && (
          <div className="runs-preview">
            {visible.slice(0, size).map((item) => (
              <label key={item.id} className="runs-check">
                {fixed ? (
                  <input
                    type="checkbox"
                    checked={!excluded.has(item.id)}
                    onChange={() =>
                      setExcluded((prev) => {
                        const next = new Set(prev);
                        if (next.has(item.id)) next.delete(item.id);
                        else next.add(item.id);
                        return next;
                      })
                    }
                  />
                ) : (
                  <Check size={16} />
                )}
                <span>
                  {item.name}
                  <small>{item.id}</small>
                </span>
              </label>
            ))}
            {!visible.length && <p>В выборке нет такого кейса.</p>}
            {visible.length > size && (
              <button type="button" onClick={() => setSize((s) => s + 50)}>
                Показать ещё
              </button>
            )}
          </div>
        )}
      </div>
    </RunDialog>
  );
}
