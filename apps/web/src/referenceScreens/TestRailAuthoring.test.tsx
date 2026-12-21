// @vitest-environment jsdom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { getJson, requestJson } from "../apiHttp.js";
import { mapApiTestCaseSummary } from "../m1WorkspaceMappers.js";
import { CaseCustomFields, readCustomFields } from "./CaseCustomFields.js";
import { CaseLibrary } from "./CaseLibrary.js";
import { applyLibraryTemplate, type CaseDraft } from "./caseDraft.js";
import { CaseSpecification } from "./CaseSpecification.js";
import { TestCaseMetadataSections } from "./TestCaseMetadataSections.js";

vi.mock("../apiHttp.js", () => ({ getJson: vi.fn(), requestJson: vi.fn() }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.resetAllMocks();
});

function steps(count: number) {
  return Array.from({ length: count }, (_, index) => ({
    action: "Шаг " + (index + 1),
    expected: "Результат " + (index + 1)
  }));
}

function group(count: number) {
  return {
    id: "group1",
    kind: "step",
    name: "Вход",
    archived: false,
    content: { manualSteps: steps(count) },
    testRail: { sourceProjectId: 4, sourceId: 17, digest: "source" }
  };
}

it("preserves source IDs and the start and length of each shared group in a case", async () => {
  const result = mapApiTestCaseSummary({
    id: "c",
    name: "Вход",
    totalResults: 0,
    lastStatus: "unknown",
    testCase: {
      id: "c",
      projectId: "demo",
      name: "Вход",
      manual: true,
      manualSteps: steps(6),
      customFields: { Платформа: "Android", Версия: "1.2" },
      testRailAuthoring: {
        template: { id: "t", templateId: 8, name: "Проверка" },
        fields: [{ id: "f", fieldId: 5, key: "Платформа" }],
        sharedSteps: [1, 4].map((stepIndex) => ({
          id: "g",
          sharedStepId: 17,
          name: "Вход",
          stepIndex,
          count: 2
        }))
      }
    }
  });
  await act(async () =>
    root.render(
      <>
        <CaseSpecification projectId="demo" result={result} />
        <TestCaseMetadataSections
          result={result}
          integrationProviders={[]}
          onFilterByTag={vi.fn()}
        />
      </>
    )
  );
  expect(host.textContent).toContain("Шаблон TestRail #8 · Проверка");
  const rows = host.querySelectorAll(".case-specification > li");
  expect(rows).toHaveLength(6);
  expect(rows[1]?.textContent).toContain("Общий шаг TestRail #17 · Вход · Шаги 2–3");
  expect(rows[4]?.textContent).toContain("Общий шаг TestRail #17 · Вход · Шаги 5–6");
  expect(rows[2]?.textContent).not.toContain("TestRail");
  expect(
    Array.from(host.querySelectorAll(".rail-section--fields dt"), (dt) => dt.textContent)
  ).toEqual(["Платформа · TestRail #5", "Версия"]);
  expect(result.customFields[0]?.label).toBe("Платформа");
});

it("loads on demand, skips scenario fields and reuses an existing key without replacing edits", async () => {
  const item = {
    id: "f",
    key: "Платформа #2",
    label: "Платформа",
    fieldId: 2,
    defaultValue: "Android",
    sourceProjectId: 4,
    typeId: 6,
    systemName: "custom_platform"
  };
  vi.mocked(getJson).mockResolvedValue({
    items: [item, { ...item, id: "s", key: undefined, systemName: "custom_steps" }]
  });
  await act(async () =>
    root.render(
      <form>
        <CaseCustomFields
          projectId="a/b"
          initial={{ Платформа: "Linux" }}
          error={undefined}
          onChange={vi.fn()}
        />
      </form>
    )
  );
  expect(getJson).not.toHaveBeenCalled();
  const details = host.querySelector("details")!;
  await act(async () => {
    details.open = true;
    details.dispatchEvent(new Event("toggle"));
  });
  expect(getJson).toHaveBeenCalledWith(
    "/api/v1/projects/a%2Fb/integrations/testrail/fields",
    expect.anything()
  );
  expect(host.querySelectorAll("li")).toHaveLength(1);
  const add = host.querySelector<HTMLButtonElement>(".rail-fields li button")!;
  await act(async () => add.click());
  const value = host.querySelectorAll("textarea")[1]!;
  expect(value.value).toBe("Android");
  value.value = "iOS";
  await act(async () => add.click());
  expect(document.activeElement).toBe(value);
  expect(readCustomFields(new FormData(host.querySelector("form")!))).toEqual({
    customFields: { Платформа: "Linux", "Платформа #2": "iOS" }
  });
});

it("preserves grouped steps when applying from the main library and observes the 500-step limit", () => {
  const draft: CaseDraft = {
    savedAt: 0,
    reference: "",
    files: [],
    rows: [],
    data: {
      name: "Вход",
      workflowStatus: "draft",
      description: "",
      scenario: "",
      expectedResult: "",
      members: [],
      tags: [],
      caseProperties: { template: "text" }
    }
  };
  const content = group(2).content;
  expect(applyLibraryTemplate(draft, content)).toMatchObject({
    data: { caseProperties: { template: "steps" }, manualSteps: content.manualSteps }
  });
  draft.data.manualSteps = steps(1);
  expect(typeof applyLibraryTemplate(draft, content)).toBe("string");
  draft.data.caseProperties = { template: "checklist" };
  for (const n of [0, 1, 497, 498, 499, 500]) {
    draft.data.manualSteps = steps(n);
    const result = applyLibraryTemplate(draft, content);
    if (n > 498) expect(typeof result).toBe("string");
    else
      expect(result).toMatchObject({
        data: {
          caseProperties: { template: "checklist" },
          manualSteps: [...steps(n), ...content.manualSteps]
        }
      });
    expect(draft.data.manualSteps).toHaveLength(n);
  }
});

it("never inserts a partial group at any generated remaining capacity", async () => {
  const counts = [1, 2, 3, 7, 23, 99, 100];
  const items = counts.map((count) => ({ ...group(count), id: "group-" + count }));
  vi.mocked(getJson).mockResolvedValue({ items, canWrite: false });
  for (const remaining of [0, 1, 2, 3, 6, 7, 22, 23, 98, 99, 100]) {
    const insert = vi.fn();
    const close = vi.fn();
    await act(async () =>
      root.render(
        <CaseLibrary
          request={{ kind: "step", remaining, onInsert: insert }}
          projectId="demo"
          onClose={close}
          apply={vi.fn()}
          readTemplate={vi.fn()}
        />
      )
    );
    const buttons = host.querySelectorAll<HTMLButtonElement>(".case-library__insert");
    expect(buttons).toHaveLength(items.length);
    let allowed = 0;
    for (const [index, count] of counts.entries()) {
      const button = buttons[index]!;
      expect(button.disabled).toBe(count > remaining);
      await act(async () => button.click());
      if (count <= remaining) {
        allowed++;
        expect(insert).toHaveBeenLastCalledWith(steps(count));
      }
      expect(insert).toHaveBeenCalledTimes(allowed);
      expect(close).toHaveBeenCalledTimes(allowed);
    }
  }
});

it("renames a group without sending replacement content or dropping steps", async () => {
  const item = group(3);
  vi.mocked(getJson).mockResolvedValue({ items: [item], canWrite: true });
  vi.mocked(requestJson).mockResolvedValue({ ...item, name: "Выход" });
  await act(async () =>
    root.render(
      <CaseLibrary
        request={{ kind: "step" }}
        projectId="demo"
        onClose={vi.fn()}
        apply={vi.fn()}
        readTemplate={vi.fn()}
      />
    )
  );
  await act(async () =>
    host.querySelector<HTMLButtonElement>('[aria-label="Изменить «Вход»"]')!.click()
  );
  expect(host.querySelector("textarea")).toBeNull();
  expect(host.querySelectorAll("ol li")).toHaveLength(3);
  const input = host.querySelector("input")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "Выход");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () =>
    host.querySelector<HTMLButtonElement>(".case-library__edit .case-library__primary")!.click()
  );
  expect(requestJson).toHaveBeenCalledWith(
    "/api/v1/projects/demo/case-library/group1",
    expect.objectContaining({ method: "PATCH", body: JSON.stringify({ name: "Выход" }) })
  );
  expect(host.querySelectorAll("article ol li")).toHaveLength(3);
});
