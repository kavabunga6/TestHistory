// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import type {
  TestRailAuthoringImportReport as AuthoringReport,
  TestRailCaseImportReport as ImportReport,
  TestRailDetailsImportReport as DetailsReport,
  TestRailExtrasReport,
  TestRailJobIssue,
  TestRailRunImportReport as RunReport
} from "@testhistory/contracts";
import {
  ProjectSummary,
  jobStages,
  previewEstimates,
  projectUnits,
  projectStatus,
  type ProjectProgress
} from "./TestRailProjectImport.js";
import { stageNames } from "./TestRailAnalyzerImport.js";
import { stageIssueGroups, stageIssues } from "./TestRailStageIssues.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function batch(changes: Partial<ImportReport> = {}): ImportReport {
  return {
    mode: "preview",
    status: "complete",
    processed: 0,
    created: 0,
    updated: 0,
    unchanged: 0,
    conflicts: 0,
    failed: 0,
    skipped: 0,
    files: 0,
    issues: [],
    ...changes
  };
}

function runBatch(changes: Partial<RunReport> = {}): RunReport {
  const counts = () => ({ created: 0, updated: 0, unchanged: 0 });
  return {
    mode: "preview",
    status: "complete",
    processed: 0,
    plans: counts(),
    runs: counts(),
    results: counts(),
    conflicts: 0,
    failed: 0,
    skipped: 0,
    missingCases: 0,
    issues: [],
    ...changes
  };
}

function detailsBatch(changes: Partial<DetailsReport> = {}): DetailsReport {
  const counts = () => ({ created: 0, updated: 0, unchanged: 0 });
  return {
    mode: "preview",
    status: "complete",
    processed: 0,
    milestones: counts(),
    users: counts(),
    files: counts(),
    linkedPlans: 0,
    linkedRuns: 0,
    unlinked: 0,
    conflicts: 0,
    failed: 0,
    skipped: 0,
    issues: [],
    ...changes
  };
}

function authoringBatch(changes: Partial<AuthoringReport> = {}): AuthoringReport {
  const counts = () => ({ created: 0, updated: 0, unchanged: 0 });
  return {
    mode: "preview",
    status: "complete",
    processed: 0,
    fields: counts(),
    templates: counts(),
    sharedSteps: counts(),
    cases: counts(),
    conflicts: 0,
    failed: 0,
    skipped: 0,
    missingCases: 0,
    issues: [],
    ...changes
  };
}

function extrasBatch(): TestRailExtrasReport {
  const count = { created: 0, updated: 0, unchanged: 0 };
  return {
    mode: "preview",
    status: "complete",
    processed: 0,
    skipped: 0,
    conflicts: 0,
    failed: 0,
    issues: [],
    suites: count,
    baselines: count,
    sections: count,
    configurations: count,
    caseTypes: count,
    priorities: count,
    statuses: count,
    resultFields: count,
    changes: count,
    planEntries: count,
    files: count,
    caseMetadata: count,
    resultValues: count,
    runMetadata: count
  };
}

describe("whole TestRail project", () => {
  it("counts catalog work without cases or runs, and uses preview totals only while meaningful", () => {
    for (let seed = 0; seed <= 100; seed += 5) {
      const users = { created: seed, updated: 1, unchanged: 2 };
      const catalogs = detailsBatch({
        processed: 0,
        users,
        milestones: { created: seed, updated: 0, unchanged: 0 }
      });
      const authoring = authoringBatch({
        processed: 0,
        fields: users,
        templates: users,
        sharedSteps: users
      });
      expect(projectUnits(catalogs)).toBe(seed * 2 + 3);
      expect(projectUnits(authoring)).toBe((seed + 3) * 3);
      const estimates = previewEstimates({
        mode: "preview",
        stage: "details",
        stages: ["authoring", "details"],
        reports: { details: catalogs, authoring }
      })!;
      const progress: ProjectProgress = {
        mode: "apply",
        stages: ["details"],
        stage: "details",
        reports: {},
        estimates
      };
      expect(projectStatus(progress)).toContain("0 из " + (seed * 2 + 3));
      progress.reports.details = detailsBatch({ processed: 1, nextOffset: 1 });
      expect(projectStatus(progress)).toContain("1 из " + (seed * 2 + 3));
      progress.reports.details = detailsBatch({ processed: seed * 2 + 4 });
      expect(projectStatus(progress)).toContain("Обработано (" + (seed * 2 + 4) + ")");
      expect(projectStatus(progress)).not.toContain("из " + (seed * 2 + 3));
      expect(previewEstimates(progress)).toBe(estimates);
    }
  });

  it("renders server totals and retries the right stages for every selection in each mode", async () => {
    const host = document.createElement("div");
    const root = createRoot(host);
    const retry = vi.fn();
    const apply = vi.fn();
    try {
      for (const mode of ["preview", "apply"] as const) {
        for (let mask = 1; mask < 1 << jobStages.length; mask++) {
          const stages = jobStages.filter((_, i) => mask & (1 << i));
          const stage = stages.at(-1)!;
          const all = {
            cases: batch(),
            authoring: authoringBatch(),
            runs: runBatch(),
            details: detailsBatch(),
            extras: extrasBatch()
          };
          const reports: ProjectProgress["reports"] = {};
          for (const [index, key] of stages.entries()) {
            const report = all[key];
            report.mode = mode;
            report.processed = index;
            report.status = "partial";
            report.failed = 1;
            Object.assign(reports, { [key]: report });
          }
          const progress: ProjectProgress = { mode, stages, stage, reports };
          const journal = stages.flatMap((stage, i) => [
            { stage, batch: i + 1, reason: "save_failed", caseId: 100 + i },
            { stage, batch: i + 1, reason: "local_changes", caseId: 200 + i },
            { stage, batch: i + 1, reason: "recovered" }
          ]);
          await act(async () =>
            root.render(
              <ProjectSummary
                progress={progress}
                journal={journal}
                interrupted={false}
                loading={false}
                onApply={apply}
                onRetry={retry}
              />
            )
          );
          const rows = Array.from(host.querySelectorAll(".rail-progress > li"));
          expect(rows).toHaveLength(stages.length);
          const totals = Array.from(host.querySelectorAll("tbody th"), (th) => th.textContent);
          expect(totals.includes("Наборы")).toBe(stages.includes("extras"));
          expect(new Set(totals).size).toBe(totals.length);
          for (const [index, key] of stages.entries()) {
            const row = rows[index]!;
            expect(row.textContent).toContain(stageNames[key]);
            expect(row.querySelector(".rail-progress-count")?.textContent).toBe(
              "Обработано (" + index + ")"
            );
            const toggle = row.querySelector<HTMLButtonElement>(".rail-errors-toggle")!;
            expect(toggle.textContent).toBe("Ошибки (1)");
            expect(toggle.getAttribute("aria-expanded")).toBe("false");
            expect(toggle.getAttribute("aria-describedby")).toBe(row.firstElementChild?.id);
            const list = row.querySelector<HTMLElement>(".rail-stage-errors")!;
            expect(toggle.getAttribute("aria-controls")).toBe(list.id);
            expect(list.hidden).toBe(true);
            await act(async () => toggle.click());
            expect(toggle.getAttribute("aria-expanded")).toBe("true");
            expect(list.hidden).toBe(false);
            expect(list.querySelectorAll("li")).toHaveLength(1);
            expect(list.textContent).toContain("C" + (100 + index));
            expect(list.textContent).toContain("Пакет " + (index + 1));
            expect(host.querySelectorAll(".rail-stage-errors li")).toHaveLength(index + 1);
            const notices = row.querySelector<HTMLButtonElement>(".rail-notices-toggle")!;
            const panel = row.querySelector<HTMLElement>(".rail-stage-notices")!;
            expect(notices.textContent).toBe("Замечания (1)");
            expect(notices.getAttribute("aria-expanded")).toBe("false");
            expect(notices.getAttribute("aria-describedby")).toBe(row.firstElementChild?.id);
            expect(notices.getAttribute("aria-controls")).toBe(panel.id);
            expect(panel.id).not.toBe(list.id);
            expect(panel.hidden).toBe(true);
            await act(async () => notices.click());
            expect(notices.getAttribute("aria-expanded")).toBe("true");
            expect(panel.hidden).toBe(false);
            expect(panel.querySelectorAll("li")).toHaveLength(1);
            expect(panel.textContent).toContain("C" + (200 + index));
            expect(panel.textContent).toContain("Пакет " + (index + 1));
            expect(list.hidden).toBe(false);
            expect(host.querySelectorAll(".rail-stage-notices li")).toHaveLength(index + 1);
            expect(retry).not.toHaveBeenCalled();
            const button = row.querySelector<HTMLButtonElement>(".project-settings__button");
            if (mode === "preview") {
              expect(button).toBeNull();
              continue;
            }
            expect(button?.textContent).toBe("Повторить импорт");
            button!.click();
            expect(retry).toHaveBeenCalledExactlyOnceWith(stages.slice(index));
            retry.mockClear();
          }
          const checks = Array.from(host.querySelectorAll("button")).filter(
            (button) => button.textContent === "Повторить проверку"
          );
          expect(checks).toHaveLength(mode === "preview" ? 1 : 0);
          if (mode === "preview") {
            expect(checks[0]!.closest(".rail-progress")).toBeNull();
            checks[0]!.click();
            expect(retry).toHaveBeenCalledExactlyOnceWith(stages);
            retry.mockClear();
          }
          expect(apply).not.toHaveBeenCalled();
          for (const key of stages) {
            Object.assign(reports[key]!, { nextOffset: 1 });
          }
          expect(previewEstimates({ ...progress, mode: "preview" })).toEqual({});
          await act(async () =>
            root.render(
              <ProjectSummary
                progress={progress}
                journal={journal}
                interrupted
                loading={false}
                onApply={apply}
                onRetry={retry}
              />
            )
          );
          expect(host.querySelector(".project-settings__button")).toBeNull();
          for (const row of rows) {
            const toggle = row.querySelector<HTMLButtonElement>(".rail-errors-toggle")!;
            expect(toggle.getAttribute("aria-expanded")).toBe("true");
            await act(async () => toggle.click());
            expect(toggle.getAttribute("aria-expanded")).toBe("false");
            const notices = row.querySelector<HTMLButtonElement>(".rail-notices-toggle")!;
            expect(notices.getAttribute("aria-expanded")).toBe("true");
            expect(row.querySelectorAll(".rail-stage-notices li")).toHaveLength(1);
            await act(async () => notices.click());
            expect(notices.getAttribute("aria-expanded")).toBe("false");
            expect(row.querySelector(".rail-issues")).toBeNull();
          }
          expect(retry).not.toHaveBeenCalled();
          expect(host.textContent).toContain("Остановлен");
        }
      }
    } finally {
      await act(async () => root.unmount());
    }
  });

  it("offers one recheck only for a finished preview with issues, even without any changes", async () => {
    const rootNode = document.createElement("div");
    const root = createRoot(rootNode);
    const retry = vi.fn();
    const apply = vi.fn();
    const stages = ["cases", "runs", "extras"] as const;
    try {
      for (const state of ["pending", "loading", "paused", "clean", "errors", "notices"] as const) {
        const reports = {
          cases: batch(),
          runs: runBatch(
            state === "clean" ? {} : state === "errors" ? { failed: 1 } : { skipped: 1 }
          ),
          extras: extrasBatch()
        };
        if (state === "pending") reports.extras.nextOffset = 1;
        await act(async () =>
          root.render(
            <ProjectSummary
              progress={{ mode: "preview", stage: "extras", stages, reports }}
              interrupted={state === "paused"}
              loading={state === "loading"}
              onApply={apply}
              onRetry={retry}
            />
          )
        );
        const buttons = rootNode.querySelectorAll<HTMLButtonElement>(".project-settings__button");
        const offered = state === "errors" || state === "notices";
        expect(buttons).toHaveLength(offered ? 1 : 0);
        if (offered) {
          expect(buttons[0]!.textContent).toBe("Повторить проверку");
          buttons[0]!.click();
          expect(retry).toHaveBeenCalledExactlyOnceWith(stages);
          retry.mockClear();
        }
        expect(apply).not.toHaveBeenCalled();
      }
    } finally {
      await act(async () => root.unmount());
    }
  });

  it("uses the recorded outcome for each stage and handles older mixed logs", () => {
    const sameCode: TestRailJobIssue[] = jobStages.flatMap((stage, i) =>
      (["notice", "error", "event"] as const).map((kind, j) => ({
        stage,
        batch: i + 1,
        kind,
        reason: "http-403",
        caseId: 10 * i + j
      }))
    );
    for (const [i, stage] of jobStages.entries()) {
      const { errors, notices } = stageIssues(stage, batch({ failed: 1 }), sameCode);
      expect(errors.map((item) => item.caseId)).toEqual([10 * i + 1]);
      expect(notices.map((item) => item.caseId)).toEqual([10 * i]);
    }
    const report = batch({ failed: 1, status: "partial" });
    const old = [
      { reason: "http-403" },
      { reason: "recovered" },
      { reason: "http-403", sharedStepId: 31 },
      { reason: "missing_case" }
    ].map((issue) => ({ ...issue, batch: 1, stage: "authoring" as const }));
    expect(stageIssues("authoring", report, old)).toEqual({
      stage: "authoring",
      errors: [old[2]],
      notices: [old[0], old[3]]
    });
    const cases = batch({
      failed: 1,
      issues: [
        { caseId: 12, reason: "deleted" },
        { caseId: 16, reason: "invalid-step" }
      ]
    });
    expect(stageIssues("cases", cases, sameCode)).toEqual({
      stage: "cases",
      errors: [cases.issues[1]],
      notices: [cases.issues[0]]
    });
    const failure: TestRailJobIssue = {
      stage: "cases",
      batch: 1,
      caseId: 17,
      reason: "invalid-step"
    };
    for (const reason of ["http-401", "http-429", "deadline", "request-limit", "connection"]) {
      const event: TestRailJobIssue = { stage: "cases", batch: 2, reason };
      expect(stageIssues("cases", report, [failure, event], 1).errors).toEqual([failure]);
      expect(stageIssues("cases", report, [failure, event], 2).errors).toEqual([failure]);
    }
    const current: TestRailJobIssue = {
      stage: "cases",
      batch: 2,
      kind: "error",
      reason: "save_failed"
    };
    expect(
      stageIssues("cases", report, [{ stage: "cases", reason: "connection", batch: 1 }, current], 2)
        .errors
    ).toEqual([current]);
  });

  it("keeps lists independent across polling, paging, pauses and job changes", async () => {
    const host = document.createElement("div");
    const root = createRoot(host);
    const submit = vi.fn();
    const render = (id: string, count: number, stored: number, paused = false) => {
      const cases = batch({ failed: count, nextOffset: 1, conflicts: 1 });
      const journal: TestRailJobIssue[] = [
        { stage: "cases", batch: 1, caseId: 9, reason: "local_changes" },
        { stage: "cases", batch: 2, reason: "paused" },
        { stage: "details", batch: 3, testId: 50, reason: "attachment-size" },
        ...Array.from({ length: stored }, (_, i) => ({
          stage: "cases" as const,
          batch: i + 4,
          caseId: 100 + i,
          reason: "invalid-step"
        }))
      ];
      return act(async () =>
        root.render(
          <ProjectSummary
            key={id}
            progress={{ mode: "apply", stage: "cases", stages: ["cases"], reports: { cases } }}
            journal={journal}
            interrupted={paused}
            loading={!paused}
            onApply={submit}
            onRetry={submit}
          />
        )
      );
    };
    const button = () => host.querySelector<HTMLButtonElement>(".rail-errors-toggle");
    const list = () => host.querySelector<HTMLElement>(".rail-stage-errors")!;
    try {
      await render("job", 0, 0);
      expect(button()).toBeNull();
      const notices = host.querySelector<HTMLButtonElement>(".rail-notices-toggle")!;
      expect(notices.textContent).toBe("Замечания (1)");
      expect(host.textContent).not.toContain("C9");
      await act(async () => notices.click());
      expect(host.querySelector(".rail-stage-notices")?.textContent).toContain("C9");
      expect(host.querySelector(".rail-stage-notices")?.textContent).toContain("Конфликты (1)");
      await render("job", 1, 0);
      await act(async () => button()!.click());
      expect(list().textContent).toContain("нет подробностей");
      for (const n of [1, 24, 25, 26, 50, 51, 2000]) {
        await render("job", n + 2, n, n === 51);
        expect(button()?.getAttribute("aria-expanded")).toBe("true");
        expect(button()?.textContent).toBe("Ошибки (" + (n + 2).toLocaleString("ru-RU") + ")");
        expect(host.textContent).toContain(n === 51 ? "Остановлен" : "В работе");
        expect(list().textContent).toContain(
          n.toLocaleString("ru-RU") + " из " + (n + 2).toLocaleString("ru-RU")
        );
        expect(list().querySelectorAll("li")).toHaveLength(Math.min(25, n));
        expect(list().querySelector("li")?.textContent).toContain("C100");
        expect(list().textContent).not.toMatch(/C9|T50|paused/);
        expect(!!list().querySelector("button")).toBe(n > 25);
        expect(host.querySelectorAll(".rail-stage-notices li")).toHaveLength(1);
        expect(host.querySelectorAll("details .rail-issues")).toHaveLength(0);
      }
      await act(async () => list().querySelector("button")!.click());
      expect(list().querySelectorAll("li")).toHaveLength(50);
      expect(list().querySelector("ul")?.tabIndex).toBe(0);
      await render("next", 26, 26);
      expect(list().hidden).toBe(true);
      expect(host.querySelector<HTMLElement>(".rail-stage-notices")?.hidden).toBe(true);
      await act(async () => button()!.click());
      expect(list().querySelectorAll("li")).toHaveLength(25);
      await act(async () => list().querySelector("button")!.click());
      expect(list().querySelectorAll("li")).toHaveLength(26);
      expect(list().querySelector("button")).toBeNull();
      expect(submit).not.toHaveBeenCalled();
    } finally {
      await act(async () => root.unmount());
    }
  });

  it("counts notice records independently of overlapping or missing object counters", () => {
    for (const n of [1, 2, 25, 100, 2001]) {
      const notices: TestRailJobIssue[] = Array.from({ length: Math.min(n, 100) }, (_, i) => ({
        stage: "authoring",
        kind: "notice",
        reason: "missing_case",
        caseId: i + 1,
        batch: 1
      }));
      const report = authoringBatch({ status: "partial", missingCases: n, skipped: n });
      for (const stored of [0, notices.length]) {
        const groups = stageIssueGroups(
          "authoring",
          { ...report, noticeCount: n },
          notices.slice(0, stored)
        );
        expect(groups).toHaveLength(1);
        expect(groups[0]).toMatchObject({ kind: "notices", total: n });
        expect(groups[0]!.items).toHaveLength(stored);
      }
      expect(stageIssueGroups("authoring", report, [])[0]?.total).toBe(n);
      const mixed = { ...report, omitted: n - notices.length + 2, failed: 2 };
      expect(stageIssueGroups("authoring", mixed, notices).map((group) => group.total)).toEqual([
        2,
        n
      ]);
    }
    const report = detailsBatch({
      skipped: 5,
      unlinked: 5,
      issues: [{ reason: "missing_result", testId: 61 }]
    });
    expect(stageIssueGroups("details", report, [])[0]?.total).toBe(1);
    expect(
      stageIssueGroups("runs", runBatch({ issues: [{ reason: "custom_status" }] }), [])[0]?.total
    ).toBe(1);
    expect(
      stageIssueGroups("cases", batch(), [
        { stage: "cases", batch: 1, reason: "recovered", kind: "event" }
      ])
    ).toEqual([]);
    for (const reason of ["connection", "save_failed", "http-403"]) {
      const event: TestRailJobIssue = { stage: "cases", batch: 1, reason };
      expect(stageIssueGroups("cases", batch(), [event], 1)).toEqual([]);
      const issue: TestRailJobIssue = { stage: "cases", batch: 1, reason: "invalid-folder" };
      expect(
        stageIssueGroups("cases", batch({ status: "partial" }), [event, issue], 1)[0]?.items
      ).toEqual([issue]);
      const failure: TestRailJobIssue = {
        stage: "cases",
        batch: 1,
        caseId: 5,
        reason: "invalid-step"
      };
      expect(
        stageIssueGroups(
          "cases",
          batch({ status: "partial", failed: 1 }),
          [event, issue, failure],
          1
        ).map((group) => group.items)
      ).toEqual([[failure], [issue]]);
    }
  });

  it("pages only the selected notices and shows missing detail counts on partial logs", async () => {
    const host = document.createElement("div");
    const root = createRoot(host);
    const submit = vi.fn();
    const journal: TestRailJobIssue[] = Array.from({ length: 26 }, (_, i) => ({
      stage: "runs",
      batch: 1,
      runId: i + 1,
      kind: "notice",
      reason: "custom_status"
    }));
    try {
      const runs = { ...runBatch({ status: "partial" }), noticeCount: 31 };
      await act(async () =>
        root.render(
          <ProjectSummary
            progress={{ mode: "preview", stage: "runs", stages: ["runs"], reports: { runs } }}
            journal={journal}
            interrupted={false}
            loading={false}
            onApply={submit}
            onRetry={submit}
          />
        )
      );
      const toggle = host.querySelector<HTMLButtonElement>(".rail-notices-toggle")!;
      expect(toggle.textContent).toBe("Замечания (31)");
      expect(host.querySelector(".rail-errors-toggle")).toBeNull();
      await act(async () => toggle.click());
      const list = host.querySelector<HTMLElement>(".rail-stage-notices")!;
      expect(list.textContent).toContain("(26 из 31)");
      expect(list.querySelectorAll("li")).toHaveLength(25);
      await act(async () => list.querySelector("button")!.click());
      expect(list.querySelectorAll("li")).toHaveLength(26);
      expect(list.querySelector("button")).toBeNull();
      expect(list.textContent).toContain("Прогон #26");
      expect(submit).not.toHaveBeenCalled();
    } finally {
      await act(async () => root.unmount());
    }
  });
});
