import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  Circle,
  CircleCheck,
  Info,
  RotateCcw,
  Save,
  XCircle
} from "lucide-react";
import { useMemo, useState } from "react";
import { toUserErrorMessage } from "../../userFacingErrors.js";
import {
  changeRun,
  verdicts,
  type Milestone,
  type RunCase,
  type RunChange,
  type TestRun,
  type Verdict
} from "./runApi.js";
import { runProgress } from "./runFilters.js";
import { RunDialog } from "./RunDialog.js";
import type { BuilderInput } from "./RunBuilder.js";

type RunProps = {
  projectId: string;
  run: TestRun;
  milestones: Milestone[];
  writable: boolean;
  onChange: (value: TestRun) => void;
  onRepeat: (value: BuilderInput) => void;
};

export function Progress({ runs }: { runs: TestRun[] }) {
  const stats = runProgress(runs);
  return (
    <div className="runs-progress">
      <div>
        <strong>{stats.percent}%</strong>{" "}
        <span>
          Проверено {stats.done} из {stats.total}
        </span>
      </div>
      <div className="runs-track" aria-hidden="true">
        <i style={{ width: (100 * stats.passed) / (stats.total || 1) + "%" }} />
        <i style={{ width: (100 * stats.issues) / (stats.total || 1) + "%" }} />
        <i
          style={{
            width: (100 * (stats.done - stats.passed - stats.issues)) / (stats.total || 1) + "%"
          }}
        />
      </div>
    </div>
  );
}

const resultIcons = {
  untested: Circle,
  passed: CircleCheck,
  failed: XCircle,
  blocked: Info,
  skipped: ArrowUpRight
};
const results = Object.keys(verdicts) as Verdict[];

function ExecutionRow({
  item,
  run,
  editable,
  busy,
  draft,
  setDraft,
  save
}: {
  item: RunCase;
  run: TestRun;
  editable: boolean;
  busy: boolean;
  draft: string | undefined;
  setDraft: (value: string | undefined) => void;
  save: (data: RunChange) => Promise<boolean>;
}) {
  const [note, setNote] = useState(draft !== undefined);
  const [showTargets, setShowTargets] = useState(false);
  const targets = item.automationIds ?? (item.automationId ? [item.automationId] : []);
  const comment = draft ?? item.comment ?? "";
  const changed = draft !== undefined && draft.trim() !== (item.comment ?? "");
  const Icon = resultIcons[item.result];
  const caseLink = (id: string, tab = "overview") =>
    "#case/" + encodeURIComponent(id) + "/" + tab + "?run=" + encodeURIComponent(run.id);
  return (
    <li>
      <div className="runs-case">
        <div className="runs-copy">
          <a href={caseLink(item.id)}>
            {item.name} <ArrowUpRight size={14} />
          </a>
          <div className="runs-actions">
            <span className={"runs-verdict " + item.result}>
              <Icon size={15} />
              {verdicts[item.result]}
            </span>
            {targets.length > 1 ? (
              <button
                type="button"
                className="runs-link"
                aria-expanded={showTargets}
                onClick={() => setShowTargets(!showTargets)}
              >
                Запуски АТ · {targets.length}
              </button>
            ) : targets[0] ? (
              <a href={caseLink(targets[0], "history")}>Запуски АТ</a>
            ) : null}
            {(editable || item.comment) && (
              <button
                type="button"
                className="runs-link"
                onClick={() => setNote(!note)}
                aria-expanded={note}
              >
                {note ? "Свернуть" : item.comment ? "Комментарий" : "+ Комментарий"}
              </button>
            )}
          </div>
          {showTargets && targets.length > 1 && (
            <div className="runs-targets">
              {targets.map((id) => (
                <a key={id} href={caseLink(id, "history")} title={id}>
                  <ArrowUpRight size={14} aria-hidden="true" />
                  <bdi>{id}</bdi>
                </a>
              ))}
            </div>
          )}
        </div>
        {editable && (
          <div className="runs-actions runs-marks" role="group" aria-label={"Итог · " + item.name}>
            {results
              .filter((key) => key !== "untested" || item.result !== "untested")
              .map((key) => (
                <button
                  type="button"
                  className={key}
                  key={key}
                  aria-pressed={key === item.result}
                  title={key === "untested" ? "Снять отметку" : verdicts[key]}
                  aria-label={key === "untested" ? "Снять отметку" : verdicts[key]}
                  disabled={busy || key === item.result}
                  onClick={async () => {
                    const saved = await save({
                      caseId: item.id,
                      result: key,
                      ...(note && changed ? { comment: comment.trim() } : {})
                    });
                    if (saved && note) setDraft(undefined);
                  }}
                >
                  {key === "untested" ? <RotateCcw size={15} /> : verdicts[key]}
                </button>
              ))}
          </div>
        )}
      </div>
      {note &&
        (editable ? (
          <div className="runs-note">
            <textarea
              aria-label="Комментарий к проверке"
              maxLength={10000}
              placeholder="Фактический результат, окружение, номер дефекта"
              value={comment}
              disabled={busy}
              onChange={(e) => setDraft(e.target.value)}
            />
            <div className="runs-actions">
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  if (!changed || (await save({ caseId: item.id, comment: comment.trim() }))) {
                    setDraft(undefined);
                    setNote(false);
                  }
                }}
              >
                <Save size={15} />
                Сохранить
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setDraft(undefined);
                  setNote(false);
                }}
              >
                Отмена
              </button>
            </div>
          </div>
        ) : (
          <p className="runs-note">{item.comment}</p>
        ))}
    </li>
  );
}

export function RunExecution({
  projectId,
  run,
  milestones,
  writable,
  onChange,
  onRepeat
}: RunProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const [limit, setLimit] = useState(40);
  const [confirm, setConfirm] = useState(false);
  // Filtering and pagination unmount rows. Keep unsaved notes with the run.
  const [drafts, setDrafts] = useState(() => new Map<string, string>());
  function updateDraft(item: RunCase, value: string | undefined) {
    setDrafts((current) => {
      const next = new Map(current);
      if (value === undefined || value === (item.comment ?? "")) next.delete(item.id);
      else next.set(item.id, value);
      return next;
    });
  }
  const open = run.status === "open";
  const milestone = milestones.find((m) => m.id === run.milestoneId);
  const unresolved = run.cases.filter((c) => c.result === "failed" || c.result === "blocked");
  const stats = runProgress([run]);
  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    return run.cases.filter(
      (c) =>
        (status === "all" || status === c.result) &&
        (!term || [c.name, c.id, c.comment].join(" ").toLowerCase().includes(term))
    );
  }, [run.cases, query, status]);
  const save = async (change: RunChange) => {
    setBusy(true);
    setError(undefined);
    try {
      const updated = await changeRun(projectId, run.id, change);
      onChange(updated);
      setConfirm(false);
      return true;
    } catch (e) {
      setError(toUserErrorMessage(e, "Не удалось обновить прогон."));
      return false;
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <div className="runs-between">
        <a href="#runs" className="runs-back">
          <ArrowLeft size={17} /> Все прогоны
        </a>
        {writable && (
          <div className="runs-actions">
            {unresolved.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  onRepeat({
                    kind: "run",
                    initialName: ("Повтор · " + run.name).slice(0, 200),
                    ids: unresolved.map((c) => c.id),
                    ...(milestone?.status === "open" ? { milestoneId: milestone.id } : {})
                  })
                }
              >
                <RotateCcw size={16} />
                Повторить проблемные ({unresolved.length})
              </button>
            )}
            <button
              className="runs-primary"
              type="button"
              disabled={busy}
              onClick={() => (open ? setConfirm(true) : void save({ status: "open" }))}
            >
              <Check size={16} />
              {open ? "Завершить прогон" : "Возобновить прогон"}
            </button>
          </div>
        )}
      </div>
      <div className="runs-between">
        <div className="runs-copy">
          <h1>{run.name}</h1>
          <div className="runs-actions">
            <span className={"runs-badge " + run.status}>{open ? "В работе" : "Завершён"}</span>
            <span>Пройдено {stats.passed}</span>
            <span>Проблемных {stats.issues}</span>
          </div>
        </div>
        <Progress runs={[run]} />
      </div>
      <div className="runs-toolbar">
        <input
          type="search"
          aria-label="Поиск по прогону"
          placeholder="Кейс, ID или комментарий"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <select
          aria-label="Результат проверки"
          value={status}
          onChange={(e) => setStatus(e.target.value)}
        >
          <option value="all">Все результаты</option>
          {results.map((key) => (
            <option key={key} value={key}>
              {verdicts[key]} · {run.cases.filter((c) => c.result === key).length}
            </option>
          ))}
        </select>
        <select
          aria-label="Майлстоун прогона"
          disabled={busy || !writable || !open}
          value={run.milestoneId ?? ""}
          onChange={(e) => void save({ milestoneId: e.target.value || null })}
        >
          <option value="">Без майлстоуна</option>
          {milestones
            .filter((m) => m.status === "open" || m.id === run.milestoneId)
            .map((m) => (
              <option value={m.id} key={m.id}>
                {m.name}
              </option>
            ))}
        </select>
      </div>
      {error && !confirm && (
        <span className="runs-error" role="alert">
          {error}
        </span>
      )}
      {!filtered.length ? (
        <p>Нет кейсов с такими условиями.</p>
      ) : (
        <ul className="runs-list">
          {filtered.slice(0, limit).map((item) => (
            <ExecutionRow
              key={item.id}
              run={run}
              item={item}
              editable={writable && open}
              busy={busy}
              draft={drafts.get(item.id)}
              setDraft={(value) => updateDraft(item, value)}
              save={save}
            />
          ))}
        </ul>
      )}
      {limit < filtered.length && (
        <button type="button" onClick={() => setLimit((n) => n + 40)}>
          Показать ещё · {filtered.length - limit}
        </button>
      )}
      {confirm && (
        <RunDialog
          title="Завершить прогон?"
          error={error}
          busy={busy}
          onClose={() => setConfirm(false)}
          onSubmit={() => void save({ status: "closed" })}
          actions={
            <button type="submit" disabled={busy} className="runs-primary">
              Завершить
            </button>
          }
        >
          <strong>{run.name}</strong>
          {drafts.size > 0 && (
            <p>Несохранённых комментариев — {drafts.size}. Они не войдут в результаты прогона.</p>
          )}
          <p>
            Осталось без проверки · {stats.total - stats.done}. Для изменения результатов можно
            будет возобновить прогон.
          </p>
        </RunDialog>
      )}
    </>
  );
}
