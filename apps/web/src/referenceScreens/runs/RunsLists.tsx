import { commonText } from "../../i18n/commonText.js";
import { locale } from "../../i18n/language.js";
import { runsText } from "../../i18n/runsText.js";
import { CalendarDays, ChevronRight, Pencil, Play, Plus } from "lucide-react";
import type { TestPlanReadModel } from "../../automationApi.js";
import type { BuilderInput } from "./RunBuilder.js";
import { Progress } from "./RunOverview.js";
import { isDynamic, runProgress, selectorLabel } from "./runFilters.js";
import {
  milestoneLabel,
  planLabel,
  runSourceLabel,
  type Milestone,
  type TestRun
} from "./runApi.js";

const date = (text: string) =>
  new Date(text).toLocaleDateString(locale, text.length === 10 ? { timeZone: "UTC" } : {});

export function RunsList({
  runs,
  plans,
  milestoneLabels
}: {
  runs: TestRun[];
  plans: TestPlanReadModel[];
  milestoneLabels: ReadonlyMap<string, string>;
}) {
  return (
    <ul className="runs-list">
      {runs.map((item) => {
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
                {item.status === "open" ? commonText.inProgress : commonText.completed}
              </span>
              <div className="runs-rest">
                <span>
                  {runsText.untested} <strong>{stats.counts.untested}</strong>
                </span>
                <span className={stats.issues ? "has-issues" : undefined}>
                  {runsText.problems} <strong>{stats.issues}</strong>
                </span>
              </div>
              <Progress stats={stats} />
              <ChevronRight size={18} />
            </a>
          </li>
        );
      })}
    </ul>
  );
}

export function PlansList({
  plans,
  runs,
  planDetails,
  writable,
  busy,
  onShowRuns,
  onBuild,
  onToggle
}: {
  plans: TestPlanReadModel[];
  runs: TestRun[];
  planDetails: (plan: TestPlanReadModel) => string;
  writable: boolean;
  busy: boolean;
  onShowRuns: (id: string) => void;
  onBuild: (input: BuilderInput) => void;
  onToggle: (plan: TestPlanReadModel) => Promise<void>;
}) {
  return (
    <ul className="runs-list">
      {plans.map((p) => (
        <li key={p.id}>
          <div className="runs-between">
            <div className="runs-copy">
              <strong>{planLabel(p)}</strong>
              <small>
                {isDynamic(p.selector) ? runsText.dynamic : runsText.fixed} ·{" "}
                {selectorLabel(p.selector)}
              </small>
              {planDetails(p) && <small>{planDetails(p)}</small>}
            </div>
            <div className="runs-actions">
              {p.status === "archived" && <span className="runs-badge">{commonText.archived}</span>}
              <button type="button" onClick={() => onShowRuns(p.id)}>
                {runsText.testRuns}
                {runs.filter((r) => r.testPlanId === p.id).length})
              </button>
              {writable && p.status !== "archived" && (
                <>
                  <button
                    type="button"
                    className="runs-square"
                    aria-label={runsText.editPlan + " " + p.name}
                    onClick={() => onBuild({ kind: "plan", plan: p })}
                  >
                    <Pencil size={15} />
                  </button>
                  <button type="button" disabled={busy} onClick={() => void onToggle(p)}>
                    {p.status === "active" ? commonText.disable : commonText.enable}
                  </button>
                  {p.status === "active" && (
                    <button
                      type="button"
                      onClick={() => onBuild({ kind: "run", plan: p })}
                      className="runs-primary"
                    >
                      <Play size={15} />
                      {commonText.createTestRun}
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}

export function MilestonesList({
  milestones,
  runs,
  milestoneLabels,
  writable,
  onShowRuns,
  onEdit,
  onBuild
}: {
  milestones: Milestone[];
  runs: TestRun[];
  milestoneLabels: ReadonlyMap<string, string>;
  writable: boolean;
  onShowRuns: (id: string) => void;
  onEdit: (milestone: Milestone) => void;
  onBuild: (input: BuilderInput) => void;
}) {
  return (
    <ul className="runs-list">
      {milestones.map((m) => {
        const group = runs.filter((r) => r.milestoneId === m.id);
        const parent = m.parentId && milestoneLabels.get(m.parentId);
        return (
          <li key={m.id}>
            <div className="runs-between">
              <div className="runs-copy">
                <strong>{milestoneLabel(m)}</strong>
                {parent && (
                  <small>
                    {runsText.parentMilestone} {parent}
                  </small>
                )}
                <div className="runs-actions">
                  <span className={"runs-badge " + m.status}>
                    {m.status === "open" ? commonText.inProgress : commonText.completed}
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
                <button type="button" onClick={() => onShowRuns(m.id)}>
                  {runsText.testRuns}
                  {group.length})
                </button>
                {writable && (
                  <button
                    type="button"
                    className="runs-square"
                    aria-label={runsText.editMilestone + " " + m.name}
                    onClick={() => onEdit(m)}
                  >
                    <Pencil size={15} />
                  </button>
                )}
                {writable && m.status === "open" && (
                  <button type="button" onClick={() => onBuild({ kind: "run", milestoneId: m.id })}>
                    <Plus size={16} />
                    {commonText.testRun}
                  </button>
                )}
              </div>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
