import type { TestRailIssue, TestRailProject, TestRailReport } from "@testhistory/contracts";
import { numeric, object, RailError, type Row, type TestRailReader } from "./client.js";
import { maxRunCases } from "../routes/testPlanningSchemas.js";

export function projectOf(reader: TestRailReader, row: Row): TestRailProject {
  const suiteMode = numeric(row.suite_mode);
  if (suiteMode > 3) throw new RailError("invalid-response");
  return {
    id: numeric(row.id),
    name: reader.label(row.name),
    suiteMode,
    completed: flag(row.is_completed)
  };
}

export async function listRailProjects(reader: TestRailReader) {
  const projects = new Map<number, TestRailProject>();
  for await (const row of reader.list("get_projects", "projects")) {
    const project = projectOf(reader, row);
    projects.set(project.id, project);
    if (projects.size > 10000) throw new RailError("row-limit");
  }
  return [...projects.values()];
}

function array(value: unknown) {
  if (!Array.isArray(value)) throw new RailError("invalid-response");
  return value.map(object);
}
function flag(value: unknown) {
  return value === true || value === 1;
}

function appliesToProject(row: Row, id: number) {
  if (row.configs == null) return true;
  const configs = array(row.configs);
  return (
    !configs.length ||
    configs.some((config) => {
      const context = object(config.context);
      if (flag(context.is_global)) return true;
      if (!Array.isArray(context.project_ids)) throw new RailError("invalid-response");
      return context.project_ids.includes(id);
    })
  );
}

export async function analyzeRail(
  reader: TestRailReader,
  id: number,
  detailed: boolean
): Promise<TestRailReport> {
  const project = projectOf(reader, await reader.single("get_project", id));
  const counts: Record<string, number> = {};
  const findings: Record<string, number> = {};
  const issues = new Map<string, TestRailIssue>();
  const statuses = new Map<number, TestRailReport["statuses"][number]>();
  const fields: TestRailReport["fields"] = [];
  const bump = (key: string, value = 1) => {
    counts[key] = (counts[key] ?? 0) + value;
  };
  const warn = (key: string) => {
    findings[key] = (findings[key] ?? 0) + 1;
  };
  const seen = new Map<string, Set<number>>();
  const files = new Set<string>();
  const runs = new Set<number>();
  const planEntries: { plan: number; entry: string }[] = [];
  const unsupported = new Set<string>();
  let stopped = false;
  function issue(endpoint: string, reason: string) {
    const key = endpoint + ":" + reason;
    const value = issues.get(key) ?? { endpoint, reason, count: 0 };
    value.count++;
    issues.set(key, value);
  }
  async function check(path: string, fn: () => Promise<void>) {
    const endpoint = path.split("/")[0]!;
    if (stopped || unsupported.has(endpoint)) return;
    try {
      await fn();
    } catch (error) {
      if (!(error instanceof RailError)) throw error;
      issue(endpoint, error.reason);
      if (
        [
          "request-limit",
          "deadline",
          "row-limit",
          "http-401",
          "http-429",
          "connection",
          "timeout"
        ].includes(error.reason)
      )
        stopped = true;
      if (error.reason === "http-405") unsupported.add(endpoint);
    }
  }
  async function scan(
    path: string,
    key: string,
    visit?: (row: Row, id: number) => void | false,
    metric = key
  ) {
    await check(path, async () => {
      const ids = seen.get(metric) ?? new Set<number>();
      seen.set(metric, ids);
      for await (const row of reader.list(path, key)) {
        const n = numeric(row.id);
        if (ids.has(n)) {
          issue(path.split("/")[0]!, "duplicate-id");
          continue;
        }
        try {
          if (visit?.(row, n) === false) continue;
          ids.add(n);
          bump(metric);
        } catch (error) {
          if (!(error instanceof RailError)) throw error;
          issue(path.split("/")[0]!, error.reason);
        }
      }
      bump(metric, 0);
    });
  }
  const own = (row: Row) => {
    if (row.project_id !== undefined && row.project_id !== id)
      throw new RailError("invalid-response");
  };
  function run(row: Row) {
    const number = numeric(row.id);
    own(row);
    if (!runs.has(number)) {
      runs.add(number);
      bump("runs");
      if (flag(row.is_completed)) bump("closedRuns");
    }
  }
  async function attachments(path: string) {
    await check(path, async () => {
      for await (const row of reader.list(path, "attachments")) {
        own(row);
        const fid =
          typeof row.id === "string" && /^[\w-]{1,128}$/.test(row.id)
            ? row.id
            : String(numeric(row.id));
        if (files.has(fid)) continue;
        files.add(fid);
        bump("attachments");
        if (typeof row.size !== "number" || !Number.isSafeInteger(row.size) || row.size < 0) {
          issue(path.split("/")[0]!, "unknown-size");
          continue;
        }
        bump("attachmentBytes", row.size);
        if (path.startsWith("get_attachments_for_test/") && row.size > 2097152)
          warn("largeResultFiles");
        if (path.startsWith("get_attachments_for_case/") && row.size > 5242880)
          warn("largeCaseFiles");
      }
      bump("attachments", 0);
      bump("attachmentBytes", 0);
    });
  }

  await scan("get_suites/" + id, "suites", (row) => {
    own(row);
    if (flag(row.is_baseline)) bump("baselines");
  });
  const suiteIds = seen.get("suites");
  if (project.suiteMode === 1 || suiteIds?.size) {
    for (const n of project.suiteMode === 1 ? [undefined] : suiteIds!) {
      if (stopped) break;
      const suffix = String(id) + (n ? "&suite_id=" + n : "");
      await scan("get_sections/" + suffix, "sections", own);
      await scan("get_cases/" + suffix, "cases", (row) => {
        own(row);
        if (row.suite_id !== undefined && n && row.suite_id !== n)
          throw new RailError("invalid-response");
        const steps = row.custom_steps_separated ?? row.custom_case_steps_separated;
        if (Array.isArray(steps)) {
          if (steps.length > 500) warn("longScenarios");
          if (steps.some((s) => s?.shared_step_id)) warn("linkedSteps");
        }
        if (flag(row.is_deleted)) bump("deletedCases");
        if (Object.keys(row).filter((k) => k.startsWith("custom_")).length > 100)
          warn("manyFields");
      });
    }
  } else if (counts.suites === 0) {
    bump("cases", 0);
    bump("sections", 0);
  }
  await scan("get_milestones/" + id, "milestones", (row) => {
    if (row.parent_id) warn("nestedMilestones");
  });
  await scan(
    "get_configs/" + id,
    "configs",
    (row) => {
      const values = array(row.configs);
      bump("configurations", values.length);
      if (values.length > 200) warn("largeGroups");
    },
    "configurationGroups"
  );
  await scan("get_shared_steps/" + id, "shared_steps");
  await scan("get_users/" + id, "users");
  await scan("get_templates/" + id, "templates");
  await scan("get_case_types", "case_types");
  await scan("get_priorities", "priorities");
  await scan("get_statuses", "statuses", (row, n) => {
    statuses.set(n, { id: n, name: reader.label(row.label ?? row.name), results: 0 });
    if (n > 5) warn("customStatuses");
  });
  for (const scope of ["case", "result"] as const) {
    const key = scope + "_fields";
    await scan(
      "get_" + key,
      key,
      (row) => {
        if (!appliesToProject(row, id)) return false;
        fields.push({
          scope,
          name: reader.label(row.label ?? row.name),
          typeId: numeric(row.type_id)
        });
        if (row.type_id !== 1 && row.type_id !== 3) warn("typedFields");
      },
      scope + "FieldDefinitions"
    );
  }
  await scan("get_runs/" + id, "runs", run, "standaloneRuns");
  await scan("get_plans/" + id, "plans", own);
  for (const plan of seen.get("plans") ?? []) {
    if (stopped) break;
    await check("get_plan", async () => {
      const data = await reader.single("get_plan", plan);
      own(data);
      for (const entry of array(data.entries)) {
        bump("planEntries");
        if (detailed) {
          if (typeof entry.id === "string" && /^[\w-]{1,128}$/.test(entry.id))
            planEntries.push({ plan, entry: entry.id });
          else issue("get_plan", "missing-entry-id");
        }
        for (const row of array(entry.runs)) run(row);
      }
    });
  }
  if (counts.plans !== undefined && counts.standaloneRuns !== undefined && !stopped)
    bump("runs", 0);
  for (const n of runs) {
    if (stopped) break;
    const tests = new Set<number>();
    const graded = new Set<number>();
    await scan("get_tests/" + n, "tests", (row, num) => {
      if (row.run_id !== undefined && row.run_id !== n) throw new RailError("invalid-response");
      const caseId = numeric(row.case_id);
      tests.add(num);
      if (!seen.get("cases")?.has(caseId)) warn("missingCases");
    });
    if (tests.size > maxRunCases) warn("largeRuns");
    await scan("get_results_for_run/" + n, "results", (row) => {
      const test = numeric(row.test_id);
      if (!tests.has(test)) warn("orphanResults");
      if (row.status_id == null) {
        bump("notes");
        return;
      }
      if (graded.has(test)) bump("repeatResults");
      graded.add(test);
      const status = statuses.get(numeric(row.status_id));
      if (status) status.results++;
      else warn("unknownStatuses");
    });
  }
  if (counts.runs === 0) {
    bump("tests", 0);
    bump("results", 0);
  }
  if (detailed) {
    for (const n of seen.get("cases") ?? []) {
      if (stopped) break;
      await scan("get_history_for_case/" + n, "history", undefined, "changes");
    }
    for (const [type, ids] of [
      ["case", seen.get("cases")],
      ["test", seen.get("tests")],
      ["plan", seen.get("plans")],
      ["run", runs],
      ["section", seen.get("sections")]
    ] as const) {
      for (const n of ids ?? []) {
        if (stopped) break;
        await attachments("get_attachments_for_" + type + "/" + n);
      }
    }
    for (const { plan, entry } of planEntries) {
      if (stopped) break;
      await attachments("get_attachments_for_plan_entry/" + plan + "/" + entry);
    }
  }
  return {
    project,
    deployment: reader.connection.deployment,
    detailed,
    status: issues.size ? "partial" : "complete",
    counts,
    findings,
    skipped: detailed ? [] : ["changes", "attachments", "attachmentBytes"],
    requests: reader.requests,
    issues: [...issues.values()],
    statuses: [...statuses.values()],
    fields
  };
}
