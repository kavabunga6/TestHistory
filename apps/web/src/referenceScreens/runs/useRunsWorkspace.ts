import { runsText } from "../../i18n/runsText.js";
import { useEffect, useState } from "react";
import { updateTestPlan, type TestPlanReadModel } from "../../automationApi.js";
import { toUserErrorMessage } from "../../userFacingErrors.js";
import { loadMilestones, loadPlans, loadRuns, type Milestone, type TestRun } from "./runApi.js";

type Workspace = {
  plans: TestPlanReadModel[];
  milestones: Milestone[];
  runs: TestRun[];
  writable: boolean;
};

const replace = <T extends { id: string }>(items: T[], value: T) =>
  items.some((x) => x.id === value.id)
    ? items.map((x) => (x.id === value.id ? value : x))
    : [value, ...items];

export function useRunsWorkspace(projectId: string, route: string) {
  const [data, setData] = useState<Workspace>();
  const [error, setError] = useState<string>();
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);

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
        if (active) setError(toUserErrorMessage(e, runsText.cannotLoadTestRuns));
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
    };
  }, [projectId, revision, route]);

  const refresh = () => setRevision((n) => n + 1);
  const updateRun = (changed: TestRun) =>
    setData((prev) => (prev ? { ...prev, runs: replace(prev.runs, changed) } : prev));
  const updateMilestone = (changed: Milestone) =>
    setData((prev) => (prev ? { ...prev, milestones: replace(prev.milestones, changed) } : prev));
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
      setError(toUserErrorMessage(e, runsText.cannotChangePlanStatus));
    } finally {
      setBusy(false);
    }
  };
  return { data, busy, error, refresh, updateRun, updateMilestone, updatePlan, togglePlan };
}
