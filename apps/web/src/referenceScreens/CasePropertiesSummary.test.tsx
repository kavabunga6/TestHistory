// @vitest-environment jsdom

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { demoM1Workspace } from "../testSupport/m1WorkspaceMock.js";
import type { CaseProperties } from "../m1WorkspaceTypes.js";
import { CasePropertiesSummary } from "./CasePropertiesSummary.js";
import { casePropertyLabels } from "./casePropertyOptions.js";
import { TestCaseDetailReferenceScreen } from "./TestCaseDetailReferenceScreen.js";

const properties: CaseProperties = {
  section: "Переводы по номеру телефона",
  template: "checklist",
  type: "Регрессионный",
  priority: "critical",
  assignee: "Анна Смирнова",
  estimate: "15 минут",
  references: ["QA-42", "https://example.test/task/2"],
  automationType: "Android · UI",
  automationStatus: "in_progress"
};

function render(properties?: CaseProperties) {
  const view = document.createElement("div");
  view.innerHTML = renderToStaticMarkup(<CasePropertiesSummary properties={properties} />);
  return view;
}

describe("saved case properties", () => {
  it("omits a missing or blank block", () => {
    expect(render().innerHTML).toBe("");
    expect(render({}).innerHTML).toBe("");
    expect(render({ section: "  ", estimate: "", references: ["", " "] }).innerHTML).toBe("");
  });

  it("shows only populated values and does not hide a small set behind a disclosure", () => {
    const view = render({ section: "   Переводы   ", type: "Дымовой", priority: "low" });
    expect(view.querySelector("details")).toBeNull();
    expect(view.querySelectorAll("dt")).toHaveLength(3);
    expect(view.querySelector('[data-property="section"] dd')?.textContent).toBe("Переводы");
    expect(view.querySelector('[data-property="type"] dd')?.textContent).toBe("Дымовой");
    expect(view.querySelector('[data-property="priority"] dd')?.textContent).toBe("Низкий");
  });

  it("keeps all properties in quick fields, with a shorter summary below the AT history", () => {
    const result = {
      ...demoM1Workspace.results[0]!,
      caseProperties: properties,
      tags: ["payments"]
    };
    const view = document.createElement("div");
    view.innerHTML = renderToStaticMarkup(
      <TestCaseDetailReferenceScreen results={[result]} selectedId={result.id} />
    );
    const rail = view.querySelector(".tc-detail-reference-side-rail")!;
    expect(rail.firstElementChild?.textContent).toContain("Запуски АТ");
    const summary = rail.querySelector(".case-properties-summary")!;
    const quick = view.querySelector(
      ".tc-detail-reference-quick-fields-grid .case-properties-summary"
    )!;
    expect(summary.querySelectorAll("section > dl > div")).toHaveLength(3);
    expect(summary.querySelector("details")?.open).toBe(false);
    expect(summary.querySelector("summary")?.textContent).toContain("Ещё 6 свойств");
    expect(quick.querySelector("details")).toBeNull();
    for (const block of [summary, quick]) {
      expect(block.querySelector("h3")?.textContent).toBe("Свойства кейса");
      expect(block.nextElementSibling?.textContent).toContain("payments");
      const labels = Array.from(block.querySelectorAll("dt"), (dt) => dt.textContent);
      expect(labels.sort()).toEqual(Object.values(casePropertyLabels).sort());
      for (const value of [
        "Чек-лист",
        "Регрессионный",
        "Критический",
        "Android · UI",
        "В работе",
        "15 минут",
        "Анна Смирнова",
        "QA-42"
      ])
        expect(block.textContent).toContain(value);
    }
  });

  it("deduplicates keys and links and accepts only HTTP(S) URLs without credentials", () => {
    const invalid = [
      "javascript:alert(1)",
      "https://",
      "https://bad host/path",
      "data:text/html,test",
      "//example.test",
      "https://user:pass@example.test",
      "<svg/>"
    ];
    const view = render({
      references: [
        " QA-42 ",
        "QA-42",
        "",
        " https://example.test ",
        "https://EXAMPLE.test:443/",
        "http://example.test/ok?a=1&b=2",
        ...invalid
      ]
    });
    const links = Array.from(view.querySelectorAll("a"));
    expect(links.map((anchor) => anchor.href)).toEqual([
      "https://example.test/",
      "http://example.test/ok?a=1&b=2"
    ]);
    for (const link of links) {
      expect(link.tabIndex).toBe(0);
      expect(link.target).toBe("_blank");
      expect(link.relList.contains("noopener")).toBe(true);
      expect(link.relList.contains("noreferrer")).toBe(true);
    }
    const keys = Array.from(
      view.querySelectorAll(".case-properties-summary__references > bdi"),
      (item) => item.textContent
    );
    expect(keys).toEqual(["QA-42", ...invalid]);
  });
});
