// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { demoM1Workspace } from "../testSupport/m1WorkspaceMock.js";
import { type TestCaseHistoryPoint, type TestResult } from "../m1Workspace.js";
import { writeCase } from "../workspaceMutations.js";
import { CaseActions, useCaseManagement, changedCaseFields } from "./CaseManagement.js";
import { HistoryRail, HistoryTab, RunSummary } from "./CaseRunHistory.js";
import { collapseHistoryToFinalRunResults } from "../resultHistory.js";
import { CaseLinks } from "./CaseSpecification.js";

vi.mock("../workspaceMutations.js", () => ({ writeCase: vi.fn() }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const saved = vi.fn();
const base: TestResult = {
  ...demoM1Workspace.results[0]!,
  id: "manual-1",
  name: "Перевод",
  caseType: "manual",
  workflow: "Draft"
};

function Catalog({ result = base, canWrite = true }: { result?: TestResult; canWrite?: boolean }) {
  const management = useCaseManagement("p1", canWrite ? saved : undefined);
  return (
    <>
      {management.create}
      {management.quick}
      {management.open && <CaseActions result={result} open={management.open} />}
      {management.dialog}
    </>
  );
}

beforeEach(() => {
  vi.mocked(writeCase).mockResolvedValue({ id: "created" });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.resetAllMocks();
});

async function click(selector: string) {
  const node = document.querySelector<HTMLElement>(selector);
  expect(node, selector).toBeTruthy();
  await act(async () => node!.click());
}

it("does not offer writes to a viewer or edits to an ambiguous imported ID", async () => {
  await act(async () => root.render(<Catalog canWrite={false} />));
  expect(host.querySelector("button")).toBeNull();
  await act(async () => root.render(<Catalog result={{ ...base, canEdit: false }} />));
  expect(
    Array.from(host.querySelectorAll("button.tc-detail-reference-action")).map((b) => b.textContent)
  ).toEqual(["Создать копию"]);
});

it("keeps the quick entry focused across Shift+Enter and opens the last draft", async () => {
  await act(async () => root.render(<Catalog />));
  await click('[aria-label="Быстро добавить по названию"]');
  const input = host.querySelector("input")!;
  input.value = "  Первый  ";
  await act(async () => {
    input.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        shiftKey: true,
        bubbles: true,
        cancelable: true
      })
    );
  });
  expect(writeCase).toHaveBeenCalledWith("p1", { name: "Первый", workflowStatus: "draft" });
  expect(saved).toHaveBeenCalledWith("created", "quick");
  expect(document.activeElement).toBe(input);
  expect(input.value).toBe("");
  input.value = "Второй";
  await act(async () => input.form!.requestSubmit());
  expect(saved).toHaveBeenLastCalledWith("created", "create");
  expect(host.querySelector("input")).toBeNull();
});

it("keeps the archive confirmation open on failure and restores a draft with its original status", async () => {
  const caseUpdatedAt = "2026-12-16T18:00:00.000Z";
  await act(async () => root.render(<Catalog result={{ ...base, caseUpdatedAt }} />));
  await click("button.danger");
  expect(writeCase).not.toHaveBeenCalled();
  await click(".case-archive .confirm-delete-secondary");
  expect(document.querySelector(".case-archive")).toBeNull();
  await click("button.danger");
  vi.mocked(writeCase).mockRejectedValueOnce(new Error("network"));
  await click(".case-archive .confirm-delete-danger");
  expect(document.querySelector(".case-archive [role=alert]")).toBeTruthy();
  expect(saved).not.toHaveBeenCalled();
  await click(".case-archive .confirm-delete-danger");
  expect(writeCase).toHaveBeenLastCalledWith(
    "p1",
    { workflowStatus: "archived", expectedUpdatedAt: caseUpdatedAt },
    base.id
  );
  expect(saved).toHaveBeenCalledWith(base.id, "archive");
  const archivedAt = "2026-12-16T18:02:00.000Z";
  await act(async () =>
    root.render(
      <Catalog
        result={{
          ...base,
          caseUpdatedAt: archivedAt,
          workflow: "Deprecated",
          previousWorkflowStatus: "draft"
        }}
      />
    )
  );
  await click(".tc-detail-reference-action");
  await click(".case-archive .case-restore");
  expect(writeCase).toHaveBeenLastCalledWith(
    "p1",
    { workflowStatus: "draft", expectedUpdatedAt: archivedAt },
    base.id
  );
  expect(saved).toHaveBeenLastCalledWith(base.id, "restore");
});

it("copies only named steps from the latest execution when the automated case has no specification", async () => {
  await act(async () =>
    root.render(
      <Catalog
        result={{
          ...base,
          caseType: "automated",
          manualSteps: [],
          scenario: "",
          steps: [{ name: "Ввод", status: "failed", duration: "1s" }]
        }}
      />
    )
  );
  await click(".tc-detail-reference-action:nth-child(2)");
  await act(async () => {
    await import("./CaseEditor.js");
  });
  expect(document.querySelector<HTMLTextAreaElement>("[name=stepAction]")?.value).toBe("Ввод");
  expect(document.querySelector<HTMLInputElement>("[name=automationId]")?.value || "").toBe("");
});

it("patches only intentional changes, including explicit unlinking and clearing a field", () => {
  const data = {
    name: "Кейс",
    description: "Текст",
    precondition: "",
    workflowStatus: "draft" as const,
    manualSteps: [{ action: "Ввод", expected: "" }],
    scenario: "Ввод",
    expectedResult: "",
    members: [],
    tags: ["smoke"],
    automationId: "at-1"
  };
  expect(
    changedCaseFields(data, {
      ...data,
      manualSteps: [...data.manualSteps],
      tags: ["smoke"],
      description: "",
      automationId: ""
    })
  ).toEqual({ description: "", automationId: "" });
});

it("routes archived links to their catalog and marks an unavailable automation target", async () => {
  const open = vi.fn();
  const target = { id: "at-1", name: "Проверка", workflowStatus: "archived" };
  await act(async () =>
    root.render(
      <CaseLinks
        result={{ ...base, automationId: target.id, automation: target }}
        onOpenCase={open}
        onEdit={undefined}
      />
    )
  );
  await click(".case-links button");
  expect(open).toHaveBeenCalledWith(target.id, "archived");
  await act(async () =>
    root.render(
      <CaseLinks
        result={{ ...base, automationId: target.id }}
        onOpenCase={open}
        onEdit={undefined}
      />
    )
  );
  expect(host.querySelector(".case-links button")).toBeNull();
  expect(host.textContent).toContain("недоступен");
});

it("filters one launch by its linked tests and opens the actual automation for a result", async () => {
  const open = vi.fn();
  const automations = ["pay", "login"].map((id) => ({
    id,
    name: "AT " + id,
    workflowStatus: id === "login" ? "archived" : "active",
    totalResults: 1,
    lastStatus: "failed" as const,
    passRate: 0
  }));
  const result = {
    ...base,
    automationId: "pay",
    automationIds: ["pay", "login"],
    automations,
    historyPoints: automations.map(({ id }) => ({
      testCaseId: id,
      attempt: 1,
      attemptKey: "launch::" + id,
      launchId: "launch",
      launchName: "Сборка",
      variant: "browser=Chrome",
      startedAt: "2026-02-01T10:00:00Z",
      duration: "1s",
      status: "failed" as const,
      resultUuid: id + "-result",
      retry: false,
      flaky: false
    }))
  };
  await act(async () =>
    root.render(<CaseLinks result={result} onOpenCase={open} onEdit={undefined} />)
  );
  expect(host.querySelectorAll(".case-linked-automations button")).toHaveLength(2);
  await click(".case-linked-automations button:last-child");
  expect(open).toHaveBeenCalledWith("login", "archived");
  await act(async () =>
    root.render(<HistoryRail result={result} onOpenResult={open} onHistory={vi.fn()} />)
  );
  const rail = host.querySelectorAll(".tc-detail-reference-history-item");
  expect(rail).toHaveLength(2);
  for (const id of ["login", "pay"]) {
    const row = Array.from(rail).find((item) =>
      item.getAttribute("aria-label")?.includes("AT " + id)
    );
    expect(row?.querySelector("strong")?.textContent).toBe("Сборка");
    expect(row?.querySelector(".case-run-context")?.textContent).toBe(id + " · browser=Chrome");
    expect(row?.getAttribute("title")).toContain("Сборка · AT " + id + " · browser=Chrome");
  }
  await act(async () => root.render(<HistoryTab result={result} onOpenResult={open} />));
  const rows = () => host.querySelectorAll(".tc-detail-reference-history-table button");
  expect(rows()).toHaveLength(2);
  const filter = host.querySelector("select")!;
  await act(async () => {
    filter.value = "login";
    filter.dispatchEvent(new Event("change", { bubbles: true }));
  });
  expect(rows()).toHaveLength(1);
  await click(".tc-detail-reference-history-table button");
  expect(open).toHaveBeenCalledWith("login-result", "launch", "login");
});

it("separates final results, errors and attempts and opens a specific historical result", async () => {
  const open = vi.fn();
  const first: TestCaseHistoryPoint = {
    attempt: 1,
    launchId: "l1",
    launchName: "Сборка 1",
    startedAt: "2026-02-01T10:00:00Z",
    duration: "1s",
    status: "failed",
    resultUuid: "fail",
    retry: false,
    flaky: false,
    variant: "device=Android"
  };
  const result = {
    ...base,
    automationId: "at-1",
    historyPoints: [
      { ...first, resultUuid: "ok", attempt: 2, status: "passed" as const, retry: true },
      first,
      { ...first, launchId: "l0", resultUuid: "earlier", status: "broken" as const }
    ]
  };
  await act(async () =>
    root.render(<RunSummary points={collapseHistoryToFinalRunResults(result.historyPoints)} />)
  );
  expect(host.textContent).toContain("50%");
  expect(host.textContent).toContain("Успешно 1 из 2");
  expect(host.querySelectorAll(".case-run-sequence > span")).toHaveLength(2);
  await act(async () => root.render(<HistoryTab result={result} onOpenResult={open} />));
  const rows = () => host.querySelectorAll(".tc-detail-reference-history-table button");
  expect(rows()).toHaveLength(2);
  expect(host.textContent).toContain("device=Android");
  await click(".case-history-controls label:first-of-type input");
  expect(rows()).toHaveLength(1);
  await click(".case-history-controls label:last-of-type input");
  expect(rows()).toHaveLength(2);
  await click(".tc-detail-reference-history-table button");
  expect(open).toHaveBeenCalledWith("fail", "l1", "at-1");
  await act(async () =>
    root.render(<HistoryTab result={{ ...base, historyPoints: [] }} onOpenResult={open} />)
  );
  expect(rows()).toHaveLength(0);
  expect(host.textContent).toContain("ещё нет запусков АТ");
});
