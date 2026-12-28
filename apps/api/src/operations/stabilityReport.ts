import type { StabilityPage } from "@testhistory/contracts";
import { projectStability, type Launch as DomainLaunch, type Project } from "@testhistory/domain";
import type { AppStore, Launch, TestCaseRecord } from "../store.js";

export type StabilityFilter = {
  kind?: "flaky" | "slow" | "recovered";
  query?: string;
  limit?: number;
  offset?: number;
};
function projectReport(
  store: AppStore,
  projectId: string,
  closing?: Launch,
  cases?: Map<string, TestCaseRecord>
) {
  function* launches() {
    if (closing) yield closing as DomainLaunch;
    for (const launch of store.launches.values()) if (launch.id !== closing?.id) yield launch;
  }
  return projectStability(launches(), projectId, (id) => {
    const record = cases?.get(id) ?? store.testCases.get(id);
    // Synced members belong to the last imported variant. Only people explicitly
    // assigned to a case are shared across its branches and parameter sets.
    return record?.projectId === projectId &&
      (record.manual || record.editedFields?.includes("members"))
      ? record.members
      : [];
  });
}
export function stabilityReport(
  store: AppStore,
  projectId: string,
  filter: StabilityFilter
): StabilityPage {
  const { signals, ...summary } = projectReport(store, projectId);
  const search = filter.query?.trim().toLowerCase();
  const limit = filter.limit ?? 25,
    offset = filter.offset ?? 0;
  const filtered = signals.filter((signal) => {
    if (
      (filter.kind === "slow" && !signal.slow) ||
      (filter.kind === "flaky" && !signal.flaky) ||
      (filter.kind === "recovered" && !signal.recoveries)
    )
      return false;
    return (
      !search ||
      [signal.caseId, signal.name, signal.branch ?? "", ...signal.owners].some((s) =>
        s.toLowerCase().includes(search)
      )
    );
  });
  return {
    ...summary,
    total: filtered.length,
    items: filtered.slice(offset, offset + limit),
    offset,
    limit
  };
}

export function stabilityNotifications(
  store: AppStore,
  project: Project,
  launch: Launch,
  cases: Map<string, TestCaseRecord>
) {
  const integrations = project.accessSettings?.notificationIntegrations?.filter(
    (item) =>
      item.enabled &&
      item.events.includes("test-stability.regression") &&
      item.stabilityOwner?.trim()
  );
  if (!integrations?.length) return [];
  const current = projectReport(store, project.id, launch, cases).signals.filter(
    (item) => item.launchId === launch.id
  );
  return integrations.flatMap((integration) => {
    const owner = integration.stabilityOwner!.trim().toLowerCase();
    const matches = current.filter((item) =>
      item.owners.some((label) => label.toLowerCase() === owner)
    );
    if (!matches.length) return [];
    return [
      {
        integrationId: integration.id,
        summary: {
          affected: matches.length,
          flaky: matches.filter((item) => item.flaky).length,
          slow: matches.filter((item) => item.slow).length,
          results: matches.slice(0, 20).map((item) => item.resultId)
        }
      }
    ];
  });
}
