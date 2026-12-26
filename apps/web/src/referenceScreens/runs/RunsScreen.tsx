import { commonText } from "../../i18n/commonText.js";
import { runsText } from "../../i18n/runsText.js";
import { CircleAlert, ClipboardList, Flag, Layers, Plus, RotateCw } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { TestPlanReadModel } from "../../automationApi.js";
import { ScreenTabs } from "../../ScreenTabs.js";
import { RunBuilder, type BuilderInput } from "./RunBuilder.js";
import { MilestoneDialog } from "./MilestoneDialog.js";
import { RunExecution } from "./RunExecution.js";
import { RunOverview } from "./RunOverview.js";
import { MilestonesList, PlansList, RunsList } from "./RunsLists.js";
import { needsRepeat, runProgress, selectorLabel } from "./runFilters.js";
import { milestoneLabel, planLabel, runSourceLabel, type Milestone } from "./runApi.js";
import { useRunsWorkspace } from "./useRunsWorkspace.js";

export function RunsScreen({
  projectId,
  route = ""
}: {
  projectId: string;
  route?: string | undefined;
}) {
  const { data, busy, error, refresh, updateRun, updateMilestone, updatePlan, togglePlan } =
    useRunsWorkspace(projectId, route);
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
      plan.testRail?.createdByName && runsText.author + " " + plan.testRail.createdByName,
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
    <section ref={page} className="runs-ui runs-page" aria-label={commonText.testRuns}>
      {error && (
        <div className="runs-actions" role="alert">
          <span className="runs-error">{error}</span>
          <button type="button" onClick={refresh}>
            {commonText.retry}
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
            onChange={updateRun}
            onRepeat={setBuilder}
          />
        ) : (
          <>
            <a href="#runs">{runsText.backToTestRuns}</a>
            <h1>{busy || !data ? runsText.loadingTestRun : runsText.testRunNotFound}</h1>
          </>
        )
      ) : (
        <>
          <div className="runs-summary runs-index-summary">
            <header className="runs-between runs-index-header">
              <h1>{commonText.testRuns}</h1>
              <div className="runs-actions">
                <button
                  type="button"
                  className="runs-square"
                  disabled={busy}
                  title={commonText.refresh}
                  aria-label={runsText.refreshTestRuns}
                  onClick={refresh}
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
                    {tab === "milestones"
                      ? commonText.milestone
                      : tab === "plans"
                        ? commonText.testPlan
                        : commonText.testRun}
                  </button>
                )}
              </div>
            </header>
            <ScreenTabs
              className="runs-tabs"
              wrapperClassName="runs-tab-bar"
              label={runsText.testRunSections}
              activeId={tab}
              items={[
                {
                  id: "",
                  href: "#runs",
                  label: commonText.runs,
                  icon: ClipboardList,
                  count: runs.length
                },
                {
                  id: "plans",
                  href: "#runs/plans",
                  label: commonText.testPlans,
                  icon: Layers,
                  count: plans.length
                },
                {
                  id: "milestones",
                  href: "#runs/milestones",
                  label: commonText.milestones,
                  icon: Flag,
                  count: milestones.length
                }
              ]}
            />
            {!tab && runs.length > 0 && <RunOverview stats={runProgress(filteredRuns)} />}
          </div>
          <div className="runs-data">
            <div className="runs-toolbar runs-index-tools">
              <input
                aria-label={runsText.searchByName}
                type="search"
                placeholder={runsText.findByName}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <select
                aria-label={commonText.status}
                value={status}
                onChange={(e) => setStatus(e.target.value)}
              >
                <option value="all">{commonText.allStatuses}</option>
                <option value="open">
                  {tab === "plans" ? commonText.activeFilter : commonText.inProgress}
                </option>
                <option value="closed">
                  {tab === "plans" ? runsText.disabled : commonText.completedFilter}
                </option>
                {tab === "plans" && plans.some((p) => p.status === "archived") && (
                  <option value="archived">{commonText.archived}</option>
                )}
              </select>
              {!tab && (
                <>
                  <select
                    aria-label={runsText.filterByMilestone}
                    value={milestone}
                    onChange={(e) => setMilestone(e.target.value)}
                  >
                    <option value="">{runsText.allMilestones}</option>
                    {milestones.map((m) => (
                      <option key={m.id} value={m.id}>
                        {milestoneLabel(m)}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label={runsText.filterByPlan}
                    value={planId}
                    onChange={(e) => setPlanId(e.target.value)}
                  >
                    <option value="">{runsText.allPlans}</option>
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
                    <CircleAlert size={16} aria-hidden="true" />
                    {runsText.withProblems}
                  </button>
                </>
              )}
            </div>
            {!data && busy ? (
              <p role="status">{commonText.loadingProgress}</p>
            ) : data && nothing ? (
              <div className="runs-empty">
                <ClipboardList size={34} />
                <h3>
                  {tab === "plans"
                    ? runsText.noMatchingPlans
                    : tab === "milestones"
                      ? runsText.noMatchingMilestones
                      : runsText.noMatchingTestRuns}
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
                    {commonText.resetFilters}
                  </button>
                ) : (
                  <p>
                    {tab === "plans"
                      ? runsText.saveConditionsFutureTestRuns
                      : tab === "milestones"
                        ? runsText.groupTestRunsByRelease
                        : runsText.createTestRunFromCatalog}
                  </p>
                )}
              </div>
            ) : tab === "plans" ? (
              <PlansList
                plans={filteredPlans}
                runs={runs}
                planDetails={planDetails}
                writable={writable}
                busy={busy}
                onShowRuns={(id) => showRuns("", id)}
                onBuild={setBuilder}
                onToggle={togglePlan}
              />
            ) : tab === "milestones" ? (
              <MilestonesList
                milestones={filteredMilestones}
                runs={runs}
                milestoneLabels={milestoneLabels}
                writable={writable}
                onShowRuns={showRuns}
                onEdit={setEdit}
                onBuild={setBuilder}
              />
            ) : (
              <RunsList runs={filteredRuns} plans={plans} milestoneLabels={milestoneLabels} />
            )}
          </div>
        </>
      )}
      {edit !== undefined && (
        <MilestoneDialog
          projectId={projectId}
          value={edit}
          onClose={() => setEdit(undefined)}
          onSaved={updateMilestone}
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
