import type { AllureStatus, NormalizedTestResult } from "@testhistory/contracts";
import { describe, expect, it } from "vitest";
import type { Launch } from "./launchAnalytics.js";
import { projectStability } from "./stability.js";

function result(
  n: number,
  status: AllureStatus = "passed",
  durationMs = 100
): NormalizedTestResult {
  return {
    name: "Check",
    uuid: "r" + n,
    testCaseId: "one",
    status,
    labels: { owner: ["Dev"] },
    durationMs,
    attachments: [],
    steps: [],
    parameters: [
      { name: "mode", value: "fast" },
      { name: "elapsedRealtimeNanos", value: String(n) }
    ],
    raw: { uuid: "r" + n, name: "Check", start: n * 1000 }
  };
}
function run(n: number, ...results: NormalizedTestResult[]): Launch {
  return {
    id: "l" + n,
    projectId: "p",
    branch: "main",
    name: "Run",
    status: "closed",
    createdAt: new Date(1000 * n).toISOString(),
    results
  };
}

describe("project stability", () => {
  it("keeps variant owners and case assignments separate across every order of labelled results", () => {
    for (const key of ["owner", "member"]) {
      for (const reverse of [false, true]) {
        for (const assignees of [[], ["Assigned", " Alice "]]) {
          const a = result(1);
          a.labels = { [key]: ["Alice"] };
          a.raw.statusDetails = { flaky: true };
          const b = result(2);
          b.labels = { owner: ["Bob"] };
          b.parameters[0]!.value = "slow";
          const report = projectStability(
            [run(1, ...(reverse ? [b, a] : [a, b]))],
            "p",
            () => assignees
          );
          expect(report.variants).toBe(2);
          expect(report.signals.map((entry) => entry.owners)).toEqual([
            assignees.length ? ["Alice", "Assigned"] : ["Alice"]
          ]);
        }
      }
    }
  });

  it("matches the full sort at every prefix of unordered histories, including timestamp ties", () => {
    let seed = 7241;
    const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0);
    for (let trial = 0; trial < 8; trial++) {
      const history: Launch[] = [];
      for (let n = 0; n < 64; n++) {
        const flagged = result(n);
        flagged.testCaseId = "case-" + n;
        flagged.raw.statusDetails = { flaky: true };
        const launch = run(n, flagged, result(n + 100));
        launch.createdAt = new Date((random() % (trial + 1)) * 1000).toISOString();
        if (random() % 5 === 0) launch.status = "open";
        if (random() % 7 === 0) launch.projectId = "other";
        history.splice(random() % (history.length + 1), 0, launch);

        const expected = history
          .filter((item) => item.status === "closed" && item.projectId === "p")
          .map(({ createdAt, id }) => createdAt + "/" + id)
          .sort()
          .slice(-20)
          .map((key) => key.split("/")[1])
          .sort();
        const ownersRead: string[] = [];
        const report = projectStability(history.values(), "p", (id) => {
          ownersRead.push(id);
          return [" QA ", "QA"];
        });
        expect(report.signals.map((entry) => entry.launchId).sort()).toEqual(expected);
        expect(report.launches).toBe(expected.length);
        expect(ownersRead.sort()).toEqual(report.signals.map((entry) => entry.caseId).sort());
        expect(report.signals.every((entry) => entry.owners.join() === "Dev,QA")).toBe(true);
      }
    }
  });

  it("recognizes both Allure flaky flags only when explicitly true", () => {
    for (const top of [true, false, undefined, "true", 1])
      for (const nested of [true, false, undefined]) {
        const item = result(1);
        Object.assign(item.raw, { flaky: top, statusDetails: { flaky: nested } });
        expect(projectStability([run(1, item)], "p").flaky).toBe(
          Number(top === true || nested === true)
        );
      }
  });

  it("compares only independent successful launch measurements in a single branch and parameter set", () => {
    for (const baseline of [1, 100, 200, 401, 10000]) {
      for (const size of [0, 1, 2, 3, 4, 19, 20, 25]) {
        for (const ms of [
          0,
          baseline,
          baseline + 99,
          baseline + 100,
          baseline * 1.5 - 1,
          baseline * 1.5,
          baseline * 3,
          Number.NaN,
          Infinity
        ]) {
          const history = Array.from({ length: size }, (_, i) =>
            run(i, result(i, "passed", baseline))
          );
          const current = result(size, "passed", ms);
          current.parameters.reverse();
          const suite = [...history, run(size, current)];
          const report = projectStability(suite, "p");
          const slower =
            Number.isFinite(ms) && size >= 3 && ms - baseline >= 100 && ms >= baseline * 1.5;
          expect(report.slow).toBe(Number(slower));
          expect(report.launches).toBe(Math.min(20, size + 1));
          if (slower)
            expect(report.signals[0]).toMatchObject({
              medianMs: baseline,
              samples: Math.min(size, 19)
            });
          expect(projectStability([...suite].reverse(), "p")).toEqual(report);
        }
      }
    }
  });

  it("reduces attempt sequences by launch, distinguishes failure transitions and ignores duplicate and skipped results", () => {
    for (let i = 0; i < 256; i++) {
      const expected = Array.from({ length: 8 }, (_, n) => !!(i & (1 << n)));
      const suite = expected.map((failed, n) => {
        const attempt = result(n, failed ? (n % 2 ? "failed" : "broken") : "passed");
        return run(
          n,
          attempt,
          { ...attempt },
          result(n + 100, "skipped"),
          result(n + 200, "unknown")
        );
      });
      const changes = expected.slice(1).filter((value, n) => value !== expected[n]).length;
      const report = projectStability(suite, "p");
      expect(report.flaky).toBe(Number(changes >= 2));
      if (changes >= 2)
        expect(report.signals[0]).toMatchObject({
          retries: 0,
          observations: 8,
          transitions: changes,
          failures: expected.filter(Boolean).length
        });
    }
    const a = run(0, result(3), result(1, "failed"), result(2, "broken"));
    expect(projectStability([a], "p").signals[0]).toMatchObject({
      resultId: "r3",
      observations: 1,
      retries: 2,
      recoveries: 1,
      flaky: true,
      slow: false
    });
  });

  it("does not mix tenants, open runs, branches or variants or expose raw parameters", () => {
    const initial = [run(1, result(1)), run(2, result(2)), run(3, result(3))];
    const different = result(4, "passed", 500);
    different.parameters[0]!.value = "hidden-value";
    different.raw.statusDetails = { flaky: true };
    const items = [
      ...initial,
      run(4, different),
      { ...run(5, result(5, "failed")), branch: "other" },
      { ...run(6, result(6, "failed")), projectId: "another" },
      { ...run(7, result(7, "failed")), status: "open" as const }
    ];
    const report = projectStability(items, "p", () => ["Team", "Dev"]);
    expect(report).toMatchObject({ launches: 5, variants: 3, flaky: 1, slow: 0 });
    expect(report.signals[0]).toMatchObject({
      markedFlaky: true,
      owners: ["Dev", "Team"],
      observations: 1
    });
    expect(JSON.stringify(report)).not.toContain("hidden-value");
  });
});
