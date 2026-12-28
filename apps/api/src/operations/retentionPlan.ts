import type { ArtifactDescriptor } from "@testhistory/artifacts";
import { normalizeArtifactSourcePath } from "@testhistory/artifacts";
import type { AllureAttachment, AllureStep, NormalizedTestResult } from "@testhistory/contracts";
import { createHmac } from "node:crypto";
import {
  explicitlyFlaky,
  replayDefectMuteAuditEvents,
  stabilityVariant,
  type DefectMuteAuditEvent,
  type Project
} from "@testhistory/domain";
import { defaultProjectArtifactRetentionSettings } from "../routes/projectSettings.js";
import { readProjectSettings } from "../routes/projectSettingsWrite.js";
import type { AppStore } from "../store.js";

import type { AttachmentType, RetentionFilter, RetentionPreview } from "@testhistory/contracts";
export {
  attachmentTypes,
  type RetentionFilter,
  type RetentionConfirmation
} from "@testhistory/contracts";
const maxFiles = 500;

function attachmentType(item: ArtifactDescriptor): AttachmentType {
  const type = item.contentType?.toLowerCase() ?? "";
  if (type.startsWith("image/") || /\.(png|jpe?g|gif|webp)$/i.test(item.path)) return "image";
  if (type.startsWith("video/") || /\.(mov|mp4|webm|mkv)$/i.test(item.path)) return "video";
  if (type.startsWith("text/") || /\.(log|txt|xml|json|html|csv)$/i.test(item.path)) return "text";
  if (/\.(zip|gz|bz2|7z|xz|tar)$/i.test(item.path)) return "archive";
  return "other";
}

type Association = { uses: number; protected: boolean };
function attachmentOwners(results: NormalizedTestResult[], quarantined?: ReadonlySet<string>) {
  const refs = new Map<string, Association>();
  function visit(attachments: AllureAttachment[] | undefined, protect: boolean) {
    for (const attachment of attachments ?? []) {
      let path;
      try {
        path = normalizeArtifactSourcePath(attachment.source);
      } catch {
        continue;
      }
      const ref = refs.get(path) ?? { uses: 0, protected: false };
      ref.uses++;
      ref.protected ||= protect;
      refs.set(path, ref);
    }
  }
  const diagnostics = new Set<string>();
  for (const result of results) {
    if (
      result.status !== "passed" ||
      explicitlyFlaky(result) ||
      result.raw?.statusDetails?.muted === true ||
      quarantined?.has(result.testCaseId ?? result.fullName ?? result.historyId ?? result.name)
    )
      diagnostics.add(stabilityVariant(result).key);
  }
  for (const result of results) {
    const protect = diagnostics.size > 0 && diagnostics.has(stabilityVariant(result).key);
    visit(result.attachments, protect);
    const queue: Array<{ step: AllureStep; protect: boolean }> = [];
    for (const step of result.steps ?? []) queue.push({ step, protect });
    while (queue.length) {
      const entry = queue.pop()!;
      const { step } = entry;
      const keep =
        entry.protect ||
        !!(step.status && step.status !== "passed") ||
        step.statusDetails?.muted === true ||
        step.statusDetails?.flaky === true;
      visit(step.attachments, keep);
      for (const child of step.steps ?? []) queue.push({ step: child, protect: keep });
    }
  }
  return refs;
}

function totals(projectId: string, kind: AttachmentType) {
  return {
    projectId,
    kind,
    files: 0,
    storedBytes: 0,
    eligible: 0,
    reclaimableBytes: 0,
    selected: 0,
    selectedBytes: 0,
    excluded: { active: 0, unlinked: 0, shared: 0, diagnostic: 0, retained: 0 }
  };
}

type Counts = ReturnType<typeof totals>;
export type PlanningData = Pick<
  AppStore,
  "launches" | "artifacts" | "projects" | "defectMuteAuditEvents"
> & {
  jobs: Iterable<{ launchId: string; status: string }>;
  sessions: Iterable<{ launchId: string; status: string }>;
};

function cleanupWindow(project: Project) {
  const defaults = defaultProjectArtifactRetentionSettings(project.createdAt);
  const policy = project.artifactRetention ?? defaults;
  const minimum = new Map<string, number>();
  for (const rule of policy.retentionPolicies ?? defaults.retentionPolicies ?? []) {
    minimum.set(rule.id, Math.max(minimum.get(rule.id) ?? 0, rule.passedDays));
  }
  return (kind: AttachmentType, path: string) => {
    if (!policy.deleteBinaryArtifactsAfterRetention && kind !== "text") return Infinity;
    const type =
      kind === "image"
        ? "screenshots"
        : kind === "text"
          ? "logs-json"
          : kind === "video" || /\.trace(?:\.zip)?$/i.test(path)
            ? "video-trace"
            : "";
    return (
      Math.max(policy.attachmentRetentionDays, minimum.get(type) ?? 0) + policy.cleanupGraceDays
    );
  };
}

// PostgreSQL instances can receive project edits and quarantine events on a
// different API process. Read them for preview, then re-read under lock at commit.
export async function refreshRetentionPolicies(store: AppStore, projectId?: string) {
  if (store.driver !== "postgres") return;
  const ids = projectId ? [projectId] : [...store.projects.keys()];
  const events: DefectMuteAuditEvent[] = [];
  for (const id of ids) {
    await readProjectSettings(store, id);
    for (const event of (await store.repositories.defectMuteAudit.listByProject(id)).items)
      events.push(event);
  }
  store.defectMuteAuditEvents = projectId
    ? store.defectMuteAuditEvents.filter((event) => event.projectId !== projectId).concat(events)
    : events;
}

function quarantineByProject(events: DefectMuteAuditEvent[], filter?: string) {
  const groups = new Map<string, DefectMuteAuditEvent[]>();
  for (const event of events) {
    if (!event.projectId || (filter && event.projectId !== filter)) continue;
    const group = groups.get(event.projectId) ?? [];
    group.push(event);
    groups.set(event.projectId, group);
  }
  const quarantines = new Map<string, Set<string>>();
  for (const [projectId, group] of groups) {
    const { activeRecords } = replayDefectMuteAuditEvents(group, { projectId });
    quarantines.set(projectId, new Set(activeRecords.flatMap((record) => record.affectedTestIds)));
  }
  return quarantines;
}

export function dataForRetention(store: AppStore): PlanningData {
  return {
    projects: store.projects,
    defectMuteAuditEvents: store.defectMuteAuditEvents,
    launches: store.launches,
    artifacts: store.artifacts,
    jobs: store.uploadJobs.values(),
    sessions: store.uploadSessions.values()
  };
}

const byId = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
export function planRetention(
  data: PlanningData,
  filter: RetentionFilter,
  asOf: string,
  actor: string,
  secret: Buffer
): { selected: ArtifactDescriptor[]; preview: RetentionPreview } {
  const now = Date.parse(asOf);
  const busy = new Set<string>();
  for (const job of data.jobs)
    if (job.status === "queued" || job.status === "processing") busy.add(job.launchId);
  for (const session of data.sessions)
    if (session.status === "open" || session.status === "completing") busy.add(session.launchId);
  const keys = new Map<string, number>(),
    paths = new Map<string, number>();
  const pathId = (item: ArtifactDescriptor) => JSON.stringify([item.launchId, item.path]);
  for (const file of data.artifacts.values()) {
    keys.set(file.storageKey, (keys.get(file.storageKey) ?? 0) + 1);
    paths.set(pathId(file), (paths.get(pathId(file)) ?? 0) + 1);
  }
  const groups = new Map<string, Counts>();
  const eligible: Array<{ file: ArtifactDescriptor; group: Counts }> = [];
  const owners = new Map<string, ReturnType<typeof attachmentOwners>>();
  const windows = new Map<string, ReturnType<typeof cleanupWindow>>();
  const quarantines = quarantineByProject(data.defectMuteAuditEvents, filter.projectId);
  for (const file of data.artifacts.values()) {
    if (file.kind !== "attachment" && file.kind !== "unknown") continue;
    const launch = data.launches.get(file.launchId);
    if (!launch || (file.projectId && file.projectId !== launch.projectId)) continue;
    const kind = attachmentType(file);
    if (
      (filter.projectId && filter.projectId !== launch.projectId) ||
      (filter.kind && filter.kind !== kind)
    )
      continue;
    const key = JSON.stringify([launch.projectId, kind]);
    const group = groups.get(key) ?? totals(launch.projectId, kind);
    groups.set(key, group);
    group.files++;
    group.storedBytes += file.storedBytes;
    const skip = group.excluded;
    if (launch.status !== "closed" || busy.has(launch.id)) {
      skip.active++;
      continue;
    }
    if (!owners.has(launch.id))
      owners.set(launch.id, attachmentOwners(launch.results, quarantines.get(launch.projectId)));
    const ref = owners.get(launch.id)!.get(file.path);
    if (!ref || file.storage.key !== file.storageKey) {
      skip.unlinked++;
      continue;
    }
    if (ref.uses > 1 || keys.get(file.storageKey)! > 1 || paths.get(pathId(file))! > 1) {
      skip.shared++;
      continue;
    }
    if (
      ref.protected ||
      file.upload.resultStatus === "failed" ||
      file.upload.resultStatus === "broken"
    ) {
      skip.diagnostic++;
      continue;
    }
    const project = data.projects.get(launch.projectId);
    if (!project) {
      skip.retained++;
      continue;
    }
    const window = windows.get(launch.projectId) ?? cleanupWindow(project);
    windows.set(launch.projectId, window);
    const days = window(kind, file.path);
    const earliest = Math.max(
      Date.parse(file.expiresAt),
      Date.parse(file.retention.cleanupEligibleAt),
      Date.parse(file.createdAt) + Math.max(filter.minimumDays ?? 0, days) * 86400000
    );
    if (!Number.isFinite(earliest) || earliest > now) {
      skip.retained++;
      continue;
    }
    group.eligible++;
    group.reclaimableBytes += file.storedBytes;
    eligible.push({ file, group });
  }
  eligible.sort((a, b) => byId(a.file.createdAt, b.file.createdAt) || byId(a.file.id, b.file.id));
  const selected = eligible.slice(0, maxFiles).map(({ file, group }) => {
    group.selected++;
    group.selectedBytes += file.storedBytes;
    return file;
  });
  const confirmation = createHmac("sha256", secret)
    .update(
      JSON.stringify([
        actor,
        asOf,
        filter.projectId,
        filter.kind,
        filter.minimumDays ?? 0,
        selected.map((file) => [
          file.id,
          file.projectId,
          file.launchId,
          file.path,
          file.storageKey,
          file.sha256,
          file.originalBytes,
          file.storedBytes,
          file.expiresAt,
          file.retention.cleanupEligibleAt
        ])
      ])
    )
    .digest("hex");
  const items = [...groups.values()].sort(
    (a, b) => byId(a.projectId, b.projectId) || byId(a.kind, b.kind)
  );
  return {
    selected,
    preview: {
      asOf,
      confirmation,
      items,
      limit: maxFiles,
      eligible: eligible.length,
      selected: selected.length,
      reclaimableBytes: items.reduce((sum, item) => sum + item.reclaimableBytes, 0),
      selectedBytes: items.reduce((sum, item) => sum + item.selectedBytes, 0)
    }
  };
}
