import { commonText } from "../../i18n/commonText.js";
import { locale } from "../../i18n/language.js";
import { runsText } from "../../i18n/runsText.js";
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  Circle,
  CircleCheck,
  Flag,
  Info,
  RotateCcw,
  Save,
  XCircle
} from "lucide-react";
import { useMemo, useState } from "react";
import { toUserErrorMessage } from "../../userFacingErrors.js";
import {
  assignedToLabel,
  changeRun,
  customStatus,
  milestoneLabel,
  runSourceLabel,
  verdicts,
  type Milestone,
  type RailTest,
  type RunCase,
  type RunChange,
  type TestRun,
  type Verdict
} from "./runApi.js";
import { needsRepeat, runProgress } from "./runFilters.js";
import { RunOverview, type ResultFilter } from "./RunOverview.js";
import { RunDialog } from "./RunDialog.js";
import { ManualHistory } from "./ManualHistory.js";
import { useFrozenCases, FrozenScenario, type FrozenCase } from "./FrozenScenario.js";
import type { BuilderInput } from "./RunBuilder.js";

type RunProps = {
  projectId: string;
  run: TestRun;
  planName?: string | undefined;
  milestones: Milestone[];
  writable: boolean;
  onChange: (value: TestRun) => void;
  onRepeat: (value: BuilderInput) => void;
};

const resultIcons = {
  untested: Circle,
  passed: CircleCheck,
  failed: XCircle,
  blocked: Info,
  retest: RotateCcw,
  skipped: ArrowUpRight
};
const results = Object.keys(verdicts) as Verdict[];

function ExecutionRow({
  frozen,
  projectId,
  item,
  source,
  run,
  editable,
  busy,
  draft,
  setDraft,
  save
}: {
  projectId: string;
  frozen: FrozenCase | undefined;
  item: RunCase;
  source: RailTest | undefined;
  run: TestRun;
  editable: boolean;
  busy: boolean;
  draft: string | undefined;
  setDraft: (value: string | undefined) => void;
  save: (data: RunChange) => Promise<boolean>;
}) {
  const [note, setNote] = useState(draft !== undefined);
  const [history, setHistory] = useState(false);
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
          {source && (
            <small>
              {[
                "TestRail C" + source.caseId,
                "T" + source.testId,
                customStatus(source),
                assignedToLabel(source)
              ]
                .filter(Boolean)
                .join(" · ")}
            </small>
          )}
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
                {runsText.automatedLaunches}
                {targets.length})
              </button>
            ) : targets[0] ? (
              <a href={caseLink(targets[0], "history")}>{commonText.automatedLaunches}</a>
            ) : null}
            {(editable || item.comment) && (
              <button
                type="button"
                className="runs-link"
                onClick={() => setNote(!note)}
                aria-expanded={note}
              >
                {note
                  ? commonText.collapse
                  : item.comment
                    ? runsText.comment
                    : runsText.commentSuffix}
              </button>
            )}
            <button
              type="button"
              className="runs-link"
              aria-expanded={history}
              onClick={() => setHistory(!history)}
            >
              {runsText.checkHistory}
            </button>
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
          <div
            className="runs-actions runs-marks"
            role="group"
            aria-label={runsText.verdictPrefix + " " + item.name}
          >
            {results
              .filter((key) => key !== "untested" || item.result !== "untested")
              .map((key) => (
                <button
                  type="button"
                  className={key}
                  key={key}
                  aria-pressed={key === item.result}
                  title={key === "untested" ? runsText.clearVerdict : verdicts[key]}
                  aria-label={key === "untested" ? runsText.clearVerdict : verdicts[key]}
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
      {history && <ManualHistory projectId={projectId} runId={run.id} item={item} />}
      {frozen && <FrozenScenario item={frozen} />}
      {note &&
        (editable ? (
          <div className="runs-note">
            <textarea
              aria-label={runsText.testComment}
              maxLength={10000}
              placeholder={runsText.actualResultEnvironmentDefectId}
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
                {commonText.save}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setDraft(undefined);
                  setNote(false);
                }}
              >
                {commonText.cancel}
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
  planName,
  milestones,
  writable,
  onChange,
  onRepeat
}: RunProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<ResultFilter>("all");
  const [limit, setLimit] = useState(40);
  const [confirm, setConfirm] = useState(false);
  // Filtering and pagination unmount rows. Keep unsaved notes with the run.
  const [drafts, setDrafts] = useState(() => new Map<string, string>());
  const baseline = useFrozenCases(projectId, run.context?.baselineId);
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
  const stats = useMemo(() => runProgress([run]), [run]);
  const filtering = status !== "all" || Boolean(query.trim());
  // The importer emits tests and linked cases in the same order. Pair them before filtering.
  const rows = useMemo(
    () =>
      run.cases.map((item, index) => ({
        item,
        source: run.context?.testRail?.tests[index]
      })),
    [run.cases, run.context]
  );
  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    return rows.filter(
      ({ item, source }) =>
        (status === "all" || status === item.result) &&
        (!term ||
          [
            item.name,
            item.id,
            item.comment,
            source?.assignedToName,
            source && "T" + source.testId,
            source && customStatus(source)
          ]
            .join(" ")
            .toLowerCase()
            .includes(term))
    );
  }, [rows, query, status]);
  const save = async (change: RunChange) => {
    setBusy(true);
    setError(undefined);
    try {
      const updated = await changeRun(projectId, run.id, change);
      onChange(updated);
      setConfirm(false);
      return true;
    } catch (e) {
      setError(toUserErrorMessage(e, runsText.cannotUpdateTestRun));
      return false;
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <div className="runs-between runs-detail-bar">
        <a href="#runs" className="runs-back">
          <ArrowLeft size={17} /> {commonText.allTestRuns}
        </a>
        <label>
          <Flag size={16} aria-hidden="true" />
          <span>{commonText.milestone}</span>
          <select
            aria-label={runsText.testRunMilestone}
            title={
              runsText.testRunMilestoneLabel +
              " " +
              (milestone ? milestoneLabel(milestone) : runsText.noMilestone)
            }
            disabled={busy || !writable || !open}
            value={run.milestoneId ?? ""}
            onChange={(e) => void save({ milestoneId: e.target.value || null })}
          >
            <option value="">{runsText.noMilestone}</option>
            {milestones
              .filter((m) => m.status === "open" || m.id === run.milestoneId)
              .map((m) => (
                <option value={m.id} key={m.id}>
                  {milestoneLabel(m)}
                </option>
              ))}
          </select>
        </label>
      </div>
      <div className="runs-summary">
        <header className="runs-between">
          <div className="runs-copy">
            <h1>{run.name}</h1>
            {baseline.error && <p role="alert">{runsText.cannotLoadScenarioBaseline}</p>}
            <div className="runs-actions">
              <span className={"runs-badge " + run.status}>
                {open ? commonText.inProgress : commonText.completed}
              </span>
              <small>
                {[
                  new Date(run.createdAt).toLocaleDateString(locale),
                  planName,
                  runSourceLabel(run),
                  milestone?.testRail && milestoneLabel(milestone),
                  run.context?.baselineId && runsText.baseline,
                  ...(run.context?.configurations?.map((c) => c.group + " · " + c.name) ?? [])
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </small>
            </div>
          </div>
          {writable && (
            <div className="runs-actions runs-detail-actions">
              {stats.issues > 0 && (
                <button
                  type="button"
                  aria-label={runsText.retryProblems + stats.issues + ")"}
                  title={runsText.retryFailedBlockedTestCases}
                  disabled={busy}
                  onClick={() =>
                    onRepeat({
                      kind: "run",
                      initialName: (runsText.retry + " " + run.name).slice(0, 200),
                      ids: run.cases.filter(needsRepeat).map((c) => c.id),
                      ...(milestone?.status === "open" ? { milestoneId: milestone.id } : {})
                    })
                  }
                >
                  <RotateCcw size={16} />
                  <span>
                    {commonText.retry}
                    <span className="runs-extended"> {runsText.problemsLowercase}</span> (
                    {stats.issues})
                  </span>
                </button>
              )}
              <button
                className="runs-primary"
                type="button"
                aria-label={open ? runsText.completeTestRun : runsText.resumeTestRun}
                disabled={busy}
                onClick={() => (open ? setConfirm(true) : void save({ status: "open" }))}
              >
                <Check size={16} />
                <span>
                  {open ? commonText.finish : runsText.resume}
                  <span className="runs-extended"> {runsText.testRun}</span>
                </span>
              </button>
            </div>
          )}
        </header>
        <RunOverview
          stats={stats}
          filter={{
            value: status,
            onChange: (value) => {
              setLimit(40);
              setStatus(value);
            }
          }}
        />
      </div>
      <div className="runs-data">
        <div className="runs-toolbar runs-case-tools">
          <h2>
            {commonText.cases} <span>{filtered.length}</span>
          </h2>
          <input
            type="search"
            aria-label={runsText.searchTestRun}
            placeholder={runsText.testCaseIdComment}
            value={query}
            onChange={(e) => {
              setLimit(40);
              setQuery(e.target.value);
            }}
          />
          {filtering && (
            <button
              type="button"
              onClick={() => {
                setStatus("all");
                setQuery("");
                setLimit(40);
              }}
            >
              {commonText.resetFilters}
            </button>
          )}
        </div>
        {error && !confirm && (
          <span className="runs-error" role="alert">
            {error}
          </span>
        )}
        {!filtered.length ? (
          <p className="runs-empty" role="status">
            {runsText.noTestCasesMatchCriteria}
          </p>
        ) : (
          <ul className="runs-list">
            {filtered.slice(0, limit).map(({ item, source }) => (
              <ExecutionRow
                key={item.id}
                projectId={projectId}
                frozen={baseline.cases?.get(item.id)}
                run={run}
                item={item}
                source={source}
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
            {runsText.showMore} {filtered.length - limit}
          </button>
        )}
      </div>
      {confirm && (
        <RunDialog
          title={runsText.confirmCompleteRun}
          error={error}
          busy={busy}
          onClose={() => setConfirm(false)}
          onSubmit={() => void save({ status: "closed" })}
          actions={
            <button type="submit" disabled={busy} className="runs-primary">
              {commonText.finish}
            </button>
          }
        >
          <strong>{run.name}</strong>
          {drafts.size > 0 && (
            <p>
              {runsText.unsavedComments} {drafts.size}
              {runsText.theyWillBeExcludedFrom}
            </p>
          )}
          <p>
            {runsText.untestedCount} {stats.total - stats.done}
            {runsText.resumeTestRunChangeResults}
          </p>
        </RunDialog>
      )}
    </>
  );
}
