import {
  CalendarDays,
  CircleAlert,
  ChevronRight,
  ClipboardList,
  Flag,
  Layers,
  Pencil,
  Play,
  Plus,
  RotateCw
} from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { updateTestPlan, type TestPlanReadModel } from "../../automationApi.js";
import { toUserErrorMessage } from "../../userFacingErrors.js";
import { RunBuilder, type BuilderInput } from "./RunBuilder.js";
import { RunDialog } from "./RunDialog.js";
import { RunExecution } from "./RunExecution.js";
import { Progress, RunOverview } from "./RunOverview.js";
import { isDynamic, needsRepeat, runProgress, selectorLabel } from "./runFilters.js";
import {
  loadMilestones,
  loadPlans,
  loadRuns,
  milestoneLabel,
  planLabel,
  runSourceLabel,
  saveMilestone,
  type Milestone,
  type TestRun
} from "./runApi.js";

type Workspace = {
  plans: TestPlanReadModel[];
  milestones: Milestone[];
  runs: TestRun[];
  writable: boolean;
};
function MilestoneDialog({
  projectId,
  value,
  onSaved,
  onClose
}: {
  projectId: string;
  value: Milestone | null;
  onSaved: (m: Milestone) => void;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const save = async (form: FormData) => {
    const name = String(form.get("name")).trim();
    if (!name) return setError("Введите название майлстоуна.");
    const date = String(form.get("date"));
    setBusy(true);
    try {
      const changed = await saveMilestone(
        projectId,
        {
          name,
          description: String(form.get("description")).trim(),
          ...(date ? { dueDate: date } : value?.dueDate ? { dueDate: null } : {}),
          ...(value ? { status: form.get("status") === "closed" ? "closed" : "open" } : {})
        },
        value?.id
      );
      onSaved(changed);
      onClose();
    } catch (e) {
      setError(toUserErrorMessage(e, "Не удалось сохранить майлстоун."));
      setBusy(false);
    }
  };
  return (
    <RunDialog
      busy={busy}
      title={value ? "Изменить майлстоун" : "Новый майлстоун"}
      error={error}
      onClose={onClose}
      onSubmit={(e) => void save(new FormData(e.currentTarget))}
      actions={
        <button type="submit" className="runs-primary" disabled={busy}>
          Сохранить
        </button>
      }
    >
      <label>
        Название
        <input
          name="name"
          required
          maxLength={200}
          defaultValue={value?.name ?? ""}
          placeholder="Релиз 2.4"
        />
      </label>
      <div className="runs-pair">
        <label>
          Срок
          <input type="date" name="date" defaultValue={value?.dueDate ?? ""} />
        </label>
        {value && (
          <label>
            Статус
            <select name="status" defaultValue={value.status}>
              <option value="open">В работе</option>
              <option value="closed">Завершён</option>
            </select>
          </label>
        )}
      </div>
      <label>
        Описание
        <textarea
          name="description"
          rows={4}
          maxLength={10000}
          defaultValue={value?.description ?? ""}
        />
      </label>
      {value && <p>Для завершённого майлстоуна нельзя создавать новые прогоны.</p>}
    </RunDialog>
  );
}

const tabs = [
  { id: "", title: "Прогоны", icon: ClipboardList },
  { id: "plans", title: "Тест-планы", icon: Layers },
  { id: "milestones", title: "Майлстоуны", icon: Flag }
];
const date = (text: string) =>
  new Date(text).toLocaleDateString("ru-RU", text.length === 10 ? { timeZone: "UTC" } : {});
const replace = <T extends { id: string }>(items: T[], value: T) =>
  items.some((x) => x.id === value.id)
    ? items.map((x) => (x.id === value.id ? value : x))
    : [value, ...items];

export function RunsScreen({
  projectId,
  route = ""
}: {
  projectId: string;
  route?: string | undefined;
}) {
  const [data, setData] = useState<Workspace>();
  const [error, setError] = useState<string>();
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [builder, setBuilder] = useState<BuilderInput>();
  const [edit, setEdit] = useState<Milestone | null>();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const [milestone, setMilestone] = useState("");
  const [planId, setPlanId] = useState("");
  const [hasIssues, setHasIssues] = useState(false);
  const tab = route === "plans" || route === "milestones" ? route : "";
  const detail = route !== tab;
  const page = useRef<HTMLElement>(null);
  const previousRoute = useRef(route);
  useLayoutEffect(() => {
    const previous = previousRoute.current;
    previousRoute.current = route;
    const section = page.current;
    if (!section || previous === route) return;
    // Narrow layouts scroll the surrounding workspace instead of this section.
    section.scrollTop = 0;
    section.scrollIntoView?.({ block: "start" });
    if (!route && previous) {
      section
        .querySelector('.runs-row[href="#runs/' + encodeURIComponent(previous) + '"]')
        ?.scrollIntoView?.({ block: "nearest" });
    }
  }, [route]);
  useEffect(() => {
    if (!projectId) return;
    let active = true;
    setError(undefined);
    setBusy(true);
    void Promise.all([loadRuns(projectId), loadMilestones(projectId), loadPlans(projectId)])
      .then(([runs, milestones, plans]) => {
        if (active)
          setData({
            runs: runs.items,
            milestones: milestones.items,
            plans,
            writable: runs.canWrite
          });
      })
      .catch((e) => {
        if (active) setError(toUserErrorMessage(e, "Не удалось загрузить тест-раны."));
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
    };
  }, [projectId, revision, route]);
  useEffect(() => {
    setBuilder(undefined);
    setEdit(undefined);
  }, [route]);
  useEffect(() => {
    setQuery("");
    setStatus("all");
  }, [tab]);
  const run = data?.runs.find((r) => r.id === route);
  const { plans = [], runs = [], milestones = [], writable = false } = data ?? {};
  const milestoneLabels = new Map(milestones.map((m) => [m.id, milestoneLabel(m)]));
  const planDetails = (plan: TestPlanReadModel) =>
    [
      plan.testRail?.createdByName && "Автор · " + plan.testRail.createdByName,
      plan.testRail?.localMilestoneId && milestoneLabels.get(plan.testRail.localMilestoneId)
    ]
      .filter(Boolean)
      .join(" · ");
  const matches = (name: string) => name.toLowerCase().includes(query.trim().toLowerCase());
  const byStatus = (closed: boolean) => status === "all" || (status === "closed") === closed;
  const filteredRuns = runs.filter(
    (r) =>
      matches([r.name, runSourceLabel(r)].join(" ")) &&
      byStatus(r.status === "closed") &&
      (!milestone || r.milestoneId === milestone) &&
      (!planId || r.testPlanId === planId) &&
      (!hasIssues || r.cases.some(needsRepeat))
  );
  const planStatus = status === "open" ? "active" : status === "closed" ? "disabled" : status;
  const filteredPlans = plans.filter(
    (p) =>
      matches([planLabel(p), selectorLabel(p.selector), planDetails(p)].join(" ")) &&
      (planStatus === "all" || p.status === planStatus)
  );
  const filteredMilestones = milestones.filter(
    (m) => matches(milestoneLabel(m)) && byStatus(m.status === "closed")
  );
  const updatePlan = (p: TestPlanReadModel) =>
    setData((prev) => (prev ? { ...prev, plans: replace(prev.plans, p) } : prev));
  const togglePlan = async (plan: TestPlanReadModel) => {
    setBusy(true);
    setError(undefined);
    try {
      updatePlan(
        await updateTestPlan(projectId, plan.id, {
          status: plan.status === "active" ? "disabled" : "active"
        })
      );
    } catch (e) {
      setError(toUserErrorMessage(e, "Не удалось изменить статус плана."));
    } finally {
      setBusy(false);
    }
  };
  const nothing =
    tab === "plans"
      ? !filteredPlans.length
      : tab === "milestones"
        ? !filteredMilestones.length
        : !filteredRuns.length;
  const showRuns = (milestoneId = "", testPlanId = "") => {
    setMilestone(milestoneId);
    setPlanId(testPlanId);
    setHasIssues(false);
    window.location.hash = "#runs";
  };
  return (
    <section ref={page} className="runs-ui runs-page" aria-label="Тест-раны">
      {error && (
        <div className="runs-actions" role="alert">
          <span className="runs-error">{error}</span>
          <button type="button" onClick={() => setRevision((n) => n + 1)}>
            Повторить
          </button>
        </div>
      )}
      {detail ? (
        run ? (
          <RunExecution
            key={run.id}
            projectId={projectId}
            run={run}
            planName={plans.find((p) => p.id === run.testPlanId)?.name}
            milestones={milestones}
            writable={writable}
            onChange={(changed) =>
              setData((prev) => (prev ? { ...prev, runs: replace(prev.runs, changed) } : prev))
            }
            onRepeat={setBuilder}
          />
        ) : (
          <>
            <a href="#runs">К списку прогонов</a>
            <h1>{busy || !data ? "Загружаем прогон…" : "Прогон не найден"}</h1>
          </>
        )
      ) : (
        <>
          <div className="runs-summary">
            <header className="runs-between runs-index-header">
              <h1>Тест-раны</h1>
              <div className="runs-actions">
                <button
                  type="button"
                  className="runs-square"
                  disabled={busy}
                  title="Обновить"
                  aria-label="Обновить прогоны"
                  onClick={() => setRevision((n) => n + 1)}
                >
                  <RotateCw size={17} />
                </button>
                {writable && (
                  <button
                    type="button"
                    className="runs-primary"
                    onClick={() =>
                      tab === "milestones"
                        ? setEdit(null)
                        : setBuilder({
                            kind: tab === "plans" ? "plan" : "run",
                            ...(milestones.some((m) => m.id === milestone && m.status === "open")
                              ? { milestoneId: milestone }
                              : {})
                          })
                    }
                  >
                    <Plus size={17} />
                    {tab === "milestones" ? "Майлстоун" : tab === "plans" ? "Тест-план" : "Прогон"}
                  </button>
                )}
              </div>
              <nav className="runs-tabs" aria-label="Разделы тест-ранов">
                {tabs.map(({ id, title, icon: Icon }) => (
                  <a
                    aria-current={tab === id ? "page" : undefined}
                    key={id}
                    href={id ? "#runs/" + id : "#runs"}
                  >
                    <Icon size={16} />
                    {title}
                    <span>
                      {id === "plans"
                        ? plans.length
                        : id === "milestones"
                          ? milestones.length
                          : runs.length}
                    </span>
                  </a>
                ))}
              </nav>
            </header>
            {!tab && runs.length > 0 && <RunOverview stats={runProgress(filteredRuns)} />}
          </div>
          <div className="runs-data">
            <div className="runs-toolbar runs-index-tools">
              <input
                aria-label="Поиск по названию"
                type="search"
                placeholder="Найти по названию"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <select
                aria-label="Статус"
                value={status}
                onChange={(e) => setStatus(e.target.value)}
              >
                <option value="all">Все статусы</option>
                <option value="open">{tab === "plans" ? "Активные" : "В работе"}</option>
                <option value="closed">{tab === "plans" ? "Выключенные" : "Завершённые"}</option>
                {tab === "plans" && plans.some((p) => p.status === "archived") && (
                  <option value="archived">В архиве</option>
                )}
              </select>
              {!tab && (
                <>
                  <select
                    aria-label="Фильтр по майлстоуну"
                    value={milestone}
                    onChange={(e) => setMilestone(e.target.value)}
                  >
                    <option value="">Все майлстоуны</option>
                    {milestones.map((m) => (
                      <option key={m.id} value={m.id}>
                        {milestoneLabel(m)}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Фильтр по плану"
                    value={planId}
                    onChange={(e) => setPlanId(e.target.value)}
                  >
                    <option value="">Все планы</option>
                    {plans.map((p) => (
                      <option key={p.id} value={p.id}>
                        {planLabel(p)}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    aria-pressed={hasIssues}
                    onClick={() => setHasIssues((v) => !v)}
                  >
                    <CircleAlert size={16} aria-hidden="true" />С проблемами
                  </button>
                </>
              )}
            </div>
            {!data && busy ? (
              <p role="status">Загружаем…</p>
            ) : data && nothing ? (
              <div className="runs-empty">
                <ClipboardList size={34} />
                <h3>
                  {tab === "plans"
                    ? "Нет подходящих планов"
                    : tab === "milestones"
                      ? "Нет подходящих майлстоунов"
                      : "Нет подходящих прогонов"}
                </h3>
                {query || status !== "all" || (!tab && (milestone || planId || hasIssues)) ? (
                  <button
                    type="button"
                    onClick={() => {
                      setStatus("all");
                      setQuery("");
                      setMilestone("");
                      setPlanId("");
                      setHasIssues(false);
                    }}
                  >
                    Сбросить фильтры
                  </button>
                ) : (
                  <p>
                    {tab === "plans"
                      ? "Сохраните условия для повторных прогонов или выберите конкретные кейсы."
                      : tab === "milestones"
                        ? "Объедините прогоны по релизу и задайте срок."
                        : "Создайте прогон из каталога или выберите готовый тест-план."}
                  </p>
                )}
              </div>
            ) : (
              <ul className="runs-list">
                {!tab &&
                  filteredRuns.map((item) => {
                    const plan = plans.find((p) => p.id === item.testPlanId);
                    const stats = runProgress([item]);
                    return (
                      <li key={item.id}>
                        <a className="runs-row" href={"#runs/" + encodeURIComponent(item.id)}>
                          <div className="runs-copy">
                            <strong>{item.name}</strong>
                            <small>
                              {[
                                date(item.createdAt),
                                item.milestoneId && milestoneLabels.get(item.milestoneId),
                                plan?.name,
                                runSourceLabel(item)
                              ]
                                .filter(Boolean)
                                .join(" · ")}
                            </small>
                          </div>
                          <span className={"runs-badge " + item.status}>
                            {item.status === "open" ? "В работе" : "Завершён"}
                          </span>
                          <div className="runs-rest">
                            <span>
                              Без проверки <strong>{stats.counts.untested}</strong>
                            </span>
                            <span className={stats.issues ? "has-issues" : undefined}>
                              Проблемных <strong>{stats.issues}</strong>
                            </span>
                          </div>
                          <Progress stats={stats} />
                          <ChevronRight size={18} />
                        </a>
                      </li>
                    );
                  })}
                {tab === "plans" &&
                  filteredPlans.map((p) => (
                    <li key={p.id}>
                      <div className="runs-between">
                        <div className="runs-copy">
                          <strong>{planLabel(p)}</strong>
                          <small>
                            {isDynamic(p.selector) ? "Динамический" : "Фиксированный"} ·{" "}
                            {selectorLabel(p.selector)}
                          </small>
                          {planDetails(p) && <small>{planDetails(p)}</small>}
                        </div>
                        <div className="runs-actions">
                          {p.status === "archived" && <span className="runs-badge">В архиве</span>}
                          <button type="button" onClick={() => showRuns("", p.id)}>
                            Прогоны ({runs.filter((r) => r.testPlanId === p.id).length})
                          </button>
                          {writable && p.status !== "archived" && (
                            <>
                              <button
                                type="button"
                                className="runs-square"
                                aria-label={"Изменить план " + p.name}
                                onClick={() => setBuilder({ kind: "plan", plan: p })}
                              >
                                <Pencil size={15} />
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void togglePlan(p)}
                              >
                                {p.status === "active" ? "Выключить" : "Включить"}
                              </button>
                              {p.status === "active" && (
                                <button
                                  type="button"
                                  onClick={() => setBuilder({ kind: "run", plan: p })}
                                  className="runs-primary"
                                >
                                  <Play size={15} />
                                  Создать прогон
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </div>
                    </li>
                  ))}
                {tab === "milestones" &&
                  filteredMilestones.map((m) => {
                    const group = runs.filter((r) => r.milestoneId === m.id);
                    const parent = m.parentId && milestoneLabels.get(m.parentId);
                    return (
                      <li key={m.id}>
                        <div className="runs-between">
                          <div className="runs-copy">
                            <strong>{milestoneLabel(m)}</strong>
                            {parent && <small>Родительский майлстоун · {parent}</small>}
                            <div className="runs-actions">
                              <span className={"runs-badge " + m.status}>
                                {m.status === "open" ? "В работе" : "Завершён"}
                              </span>
                              {m.dueDate && (
                                <small>
                                  <CalendarDays size={14} /> {date(m.dueDate)}
                                </small>
                              )}
                            </div>
                            {m.description && <p>{m.description}</p>}
                          </div>
                          <Progress stats={runProgress(group)} />
                          <div className="runs-actions">
                            <button type="button" onClick={() => showRuns(m.id)}>
                              Прогоны ({group.length})
                            </button>
                            {writable && (
                              <button
                                type="button"
                                className="runs-square"
                                aria-label={"Изменить майлстоун " + m.name}
                                onClick={() => setEdit(m)}
                              >
                                <Pencil size={15} />
                              </button>
                            )}
                            {writable && m.status === "open" && (
                              <button
                                type="button"
                                onClick={() => setBuilder({ kind: "run", milestoneId: m.id })}
                              >
                                <Plus size={16} />
                                Прогон
                              </button>
                            )}
                          </div>
                        </div>
                      </li>
                    );
                  })}
              </ul>
            )}
          </div>
        </>
      )}
      {edit !== undefined && (
        <MilestoneDialog
          projectId={projectId}
          value={edit}
          onClose={() => setEdit(undefined)}
          onSaved={(changed) =>
            setData((prev) =>
              prev ? { ...prev, milestones: replace(prev.milestones, changed) } : prev
            )
          }
        />
      )}
      {builder && (
        <RunBuilder
          projectId={projectId}
          initial={builder}
          plans={plans}
          writable={writable}
          onClose={() => setBuilder(undefined)}
          onPlanSaved={updatePlan}
        />
      )}
    </section>
  );
}
