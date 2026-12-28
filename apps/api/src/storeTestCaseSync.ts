import {
  createEmptyCounters,
  getTestCaseIdentity,
  type PersistentTestCaseHistoryVersion,
  type TestHistoryRepositories
} from "@testhistory/domain";
import type {
  AppStore,
  Launch,
  TestCaseRecord,
  UploadSession,
  UploadFieldName,
  UploadPolicySource
} from "./store.js";
import {
  hydrateCaseHistory,
  hydrateTestCase,
  toPersistentLaunch,
  toPersistentTestCase,
  toPersistentTestCaseHistory,
  toPersistentUploadSession
} from "./storeMappers.js";

// Other API processes can edit a case while a report is in flight. Sync
// against the locked records, reusing history only for an unchanged version.
export async function readLaunchCases(
  repositories: TestHistoryRepositories,
  store: AppStore,
  launch: Launch,
  forUpdate: boolean
) {
  const { testCases, testCaseHistory } = repositories;
  if (!testCases.listForLaunch || !testCaseHistory.listByTestCases) return;
  const cases = new Map<string, TestCaseRecord>();
  const ids = [...new Set(launch.results.map(getTestCaseIdentity))];
  if (!ids.length) return { cases, unavailable: new Set<string>() };
  const { records, unavailable } = await testCases.listForLaunch(launch.projectId, ids, forUpdate);
  const stale: string[] = [];
  for (const record of records) {
    const cached = store.testCases.get(record.id);
    const current = hydrateTestCase(record, []);
    cases.set(record.id, current);
    if (record.manual) continue;
    if (cached?.projectId === record.projectId && cached.updatedAt === record.updatedAt)
      current.historyVersions = cached.historyVersions;
    else stale.push(record.id);
  }
  if (stale.length) {
    const history = await testCaseHistory.listByTestCases(launch.projectId, stale);
    for (const version of history) {
      cases.get(version.testCaseId)!.historyVersions.push(hydrateCaseHistory(version));
    }
  }
  return { cases, unavailable: new Set(unavailable) };
}

export async function persistClosedLaunch(
  repositories: TestHistoryRepositories,
  launch: Launch,
  cases: Map<string, TestCaseRecord>,
  session?: UploadSession,
  locked?: ReadonlyMap<string, TestCaseRecord>
) {
  if (session) await repositories.uploadSessions.save(toPersistentUploadSession(session));
  await repositories.launches.save(toPersistentLaunch(launch));
  // Save just the staged cases, in a consistent order across concurrent launches.
  const records = [...cases.keys()].sort().map((id) => cases.get(id)!);
  if (locked && repositories.testCases.saveForLaunch) {
    const saved = await repositories.testCases.saveForLaunch(
      records.map(toPersistentTestCase),
      new Set(locked.keys())
    );
    if (!saved) return false;
  } else {
    for (const record of records) await repositories.testCases.save(toPersistentTestCase(record));
  }
  const attempts: PersistentTestCaseHistoryVersion[] = [];
  for (const record of records) {
    for (const history of record.historyVersions) {
      if (history.launchId === launch.id)
        attempts.push(toPersistentTestCaseHistory(record.id, record.projectId, history));
    }
  }
  if (attempts.length) await repositories.testCaseHistory.saveMany(attempts);
  return true;
}

export function defaultUploadFieldPolicy(): Record<UploadFieldName, UploadPolicySource> {
  return {
    name: "from_result",
    layer: "from_result",
    description: "from_result",
    expected_result: "from_result",
    link: "from_result",
    tag: "from_result",
    issue: "from_result",
    member: "from_result",
    custom_field: "from_result"
  };
}

export function summarizeStoredLaunch(launch: Launch) {
  const counters = createEmptyCounters();

  for (const result of launch.results) {
    counters[result.status] = (counters[result.status] ?? 0) + 1;
  }

  return {
    id: launch.id,
    projectId: launch.projectId,
    name: launch.name,
    status: launch.status,
    counters
  };
}

export function newTestCaseRecord(
  projectId: string,
  id: string,
  source: { name: string; fullName?: string },
  now = new Date().toISOString()
): TestCaseRecord {
  return {
    id,
    projectId,
    name: source.name,
    ...(source.fullName !== undefined ? { fullName: source.fullName } : {}),
    workflowStatus: "active",
    tags: [],
    customFields: {},
    members: [],
    links: [],
    issues: [],
    testKeys: [],
    relations: [],
    historyVersions: [],
    createdAt: now,
    updatedAt: now
  };
}

export function syncTestCasesFromLaunch(
  store: AppStore,
  launch: Launch,
  fieldPolicy: Record<UploadFieldName, UploadPolicySource> = defaultUploadFieldPolicy(),
  unavailable?: ReadonlySet<string>
): number {
  let changed = 0;
  const updates = new Map<string, { record: TestCaseRecord; seen: Set<string> }>();

  for (const result of launch.results) {
    const id = getTestCaseIdentity(result);
    if (unavailable?.has(id)) continue;
    let update = updates.get(id);
    if (!update) {
      const existing = store.testCases.get(id);
      if (existing && (existing.projectId !== launch.projectId || existing.manual)) continue;
      // An earlier PATCH may still be serializing its response. Don't mutate its
      // returned revision or share its history array with this import.
      const record = existing
        ? {
            ...existing,
            historyVersions: [...existing.historyVersions],
            updatedAt: new Date(
              Math.max(Date.now(), Date.parse(existing.updatedAt) + 1)
            ).toISOString()
          }
        : newTestCaseRecord(launch.projectId, id, result);
      const seen = new Set<string>();
      for (const version of record.historyVersions) {
        if (version.launchId === launch.id) seen.add(version.resultUuid);
      }
      update = { record, seen };
      updates.set(id, update);
    }
    const { record, seen } = update;

    const labels = result.labels;
    const editable = (field: keyof TestCaseRecord) => !record.editedFields?.includes(field);
    if (fieldPolicy.name === "from_result") {
      if (editable("name")) record.name = result.name;
      if (result.fullName !== undefined) {
        record.fullName = result.fullName;
      }
    }
    if (fieldPolicy.layer === "from_result" && editable("layer")) {
      assignOptional(record, "layer", firstLabel(labels, "layer"));
    }
    if (fieldPolicy.description === "from_result") {
      if (editable("description")) assignOptional(record, "description", result.raw.description);
      if (editable("scenario")) assignOptional(record, "scenario", firstLabel(labels, "scenario"));
    }
    if (fieldPolicy.expected_result === "from_result" && editable("expectedResult")) {
      assignOptional(
        record,
        "expectedResult",
        firstLabel(labels, "expected_result") ?? firstLabel(labels, "expectedResult")
      );
    }
    if (fieldPolicy.tag === "from_result" && editable("tags")) {
      record.tags = unique(labels.tag ?? []);
    }
    if (fieldPolicy.member === "from_result" && editable("members")) {
      record.members = unique([...(labels.member ?? []), ...(labels.owner ?? [])]);
    }
    if (fieldPolicy.issue === "from_result") {
      if (editable("issues")) record.issues = unique(labels.issue ?? []);
      if (editable("testKeys")) {
        record.testKeys = unique([...(labels.tms ?? []), ...(labels.testKey ?? [])]);
      }
    }
    if (fieldPolicy.link === "from_result" && editable("links")) {
      record.links = (result.raw.links ?? []).filter((link) => link.url);
    }
    if (fieldPolicy.custom_field === "from_result" && editable("customFields")) {
      record.customFields = Object.fromEntries(
        Object.entries(labels)
          .filter(([name]) => name.startsWith("custom_field:"))
          .map(([name, values]) => [
            name.slice("custom_field:".length),
            values[values.length - 1] ?? ""
          ])
      );
    }

    if (!seen.has(result.uuid)) {
      seen.add(result.uuid);
      record.historyVersions.push({
        launchId: launch.id,
        resultUuid: result.uuid,
        status: result.status,
        seenAt: launch.closedAt ?? launch.createdAt,
        ...(result.historyId !== undefined ? { historyId: result.historyId } : {})
      });
    }
    changed += 1;
  }

  for (const [id, { record }] of updates) store.testCases.set(id, record);
  return changed;
}

function firstLabel(labels: Record<string, string[]>, name: string): string | undefined {
  return labels[name]?.[0];
}

function unique(values: string[]): string[] {
  return Array.from(new Set(values.filter((value) => value.length > 0))).sort((left, right) =>
    left.localeCompare(right)
  );
}

function assignOptional<T extends object, K extends keyof T>(
  target: T,
  key: K,
  value: T[K] | undefined
) {
  if (value !== undefined) {
    target[key] = value;
  }
}
