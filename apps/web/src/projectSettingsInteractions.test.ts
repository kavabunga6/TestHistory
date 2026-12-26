import { readFileSync } from "node:fs";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { demoProjectSettings } from "./projectSettings.js";
import { ProjectSettingsReferenceScreen } from "./referenceScreens/ProjectSettingsReferenceScreen.js";

const testGlobal = globalThis as typeof globalThis & { localStorage?: Storage };

describe("project settings interaction contracts", () => {
  beforeEach(() => {
    testGlobal.localStorage = fakeLocalStorage({
      "testhistory.actorId": "admin",
      "testhistory.userRole": "admin"
    });
  });

  afterEach(() => {
    Reflect.deleteProperty(testGlobal, "localStorage");
  });

  it.each([
    ["access", "Участники проекта"],
    ["tokens", "Личные токены"],
    ["visibility", "Видимость проекта"],
    ["integrations", "Провайдеры ссылок"],
    ["retention", "Хранение артефактов"],
    ["fields", "Маппинг кастомных полей"]
  ])("renders the %s settings route as a standalone tab URL target", (routeTab, expectedText) => {
    const html = renderToStaticMarkup(
      React.createElement(ProjectSettingsReferenceScreen, {
        routeTab,
        settings: demoProjectSettings
      })
    );

    expect(html).toContain(expectedText);
    expect(html).toContain('aria-pressed="true"');
  });

  it("renders integrations as table rows with switch controls instead of passive status badges", () => {
    const html = renderToStaticMarkup(
      React.createElement(ProjectSettingsReferenceScreen, {
        routeTab: "integrations",
        settings: demoProjectSettings
      })
    );

    const tabs = html.match(/<nav class="project-settings__tabs"[\s\S]*?<\/nav>/)?.[0];
    expect(tabs).toContain("<span>Интеграции</span>");
    expect(tabs).not.toContain("Провайдеры ссылок");
    expect(html).toContain("<h2>Провайдеры ссылок</h2>");
    expect(html).toContain('role="switch"');
    expect(html).toContain("Активна");
    expect(html).not.toContain("Проверить");
  });

  it("keeps the role matrix hidden behind the participants info button", () => {
    const html = renderToStaticMarkup(
      React.createElement(ProjectSettingsReferenceScreen, {
        routeTab: "access",
        settings: demoProjectSettings
      })
    );

    expect(html).toContain("Участники проекта");
    expect(html).toContain('title="Показать матрицу прав"');
    expect(html).not.toContain("Матрица прав</h2>");
  });

  it("keeps new integration providers as dialog drafts until save", () => {
    const source = readFileSync(
      new URL("./referenceScreens/ProjectSettingsIntegrationsTab.tsx", import.meta.url),
      "utf8"
    );
    const addProviderBody = extractFunctionBody(source, "const addProvider = () =>");

    expect(addProviderBody).toContain("setEditingProvider");
    expect(addProviderBody).not.toContain("setProviders");
    expect(source).toContain("const saveProvider = (provider: IntegrationLinkProvider)");
    expect(source).toContain("persistProviders(nextProviders)");
  });
});

describe("reference list layout contracts", () => {
  it.each([
    [
      "launch result defects",
      "./referenceScreens/LaunchesReferenceScreen.tsx",
      "./referenceScreens/LaunchesReferenceScreen.css",
      "launches-reference-defect-copy",
      ".launches-reference-defects article span"
    ],
    [
      "test case defects",
      "./referenceScreens/TestCaseDetailRelationsTabs.tsx",
      "./referenceScreens/TestCaseDetailReferenceScreen.css",
      "tc-detail-reference-defect-copy",
      ".tc-detail-reference-defects article span"
    ]
  ])(
    "keeps %s rendered as list rows with copy blocks and stable actions",
    (_name, sourcePath, stylePath, copyClass, forbiddenSelector) => {
      const source =
        sourcePath === "./referenceScreens/LaunchesReferenceScreen.tsx"
          ? readLaunchesReferenceSource()
          : readFileSync(new URL(sourcePath, import.meta.url), "utf8");
      const styles = readFileSync(new URL(stylePath, import.meta.url), "utf8");

      expect(source).toContain(copyClass);
      expect(styles).toContain("grid-template-columns: 20px minmax(0, 1fr) auto");
      expect(styles).not.toContain(forbiddenSelector);
    }
  );

  it("keeps launch result rail metadata as compact chips", () => {
    const source = readLaunchesReferenceSource();
    const styles = readFileSync(
      new URL("./referenceScreens/LaunchesReferenceScreen.css", import.meta.url),
      "utf8"
    );
    const railValuesBlock = extractExactCssBlock(
      styles,
      ".launches-reference-result-rail .launches-reference-value-list"
    );
    const railValueRowBlock = extractExactCssBlock(
      styles,
      ".launches-reference-result-rail .launches-reference-value-list span,\n.launches-reference-result-rail .launches-reference-value-list a"
    );
    const railLinkOverrideBlock = extractCssBlockContaining(
      styles,
      ".launches-reference-result-rail .launches-reference-value-list a",
      "background: #eef4ff"
    );

    expect(source).toContain('title="Данные результата"');
    expect(source).toContain('className="launches-reference-result-duration"');
    expect(source).toContain("formatResultDuration(result.duration)");
    expect(source).not.toContain("`Длительность: ${result.duration}`");
    expect(source).not.toContain('title="Ожидаемая длительность"');
    expect(source).toContain("testhistory:launch-detail-list-width-v3");
    expect(source).not.toContain("testhistory:launch-results-list-width");
    expect(source).not.toContain("testhistory:launch-errors-list-width");
    expect(source).toContain("writeStoredLaunchSplitListWidth");
    expect(railValuesBlock).toContain("display: flex");
    expect(railValuesBlock).toContain("flex-wrap: wrap");
    expect(railValuesBlock).toContain("gap: 7px");
    expect(railValueRowBlock).toContain("min-height: 30px");
    expect(railValueRowBlock).toContain("border-radius: 5px");
    expect(railValueRowBlock).toContain("background: #f1f5f9");
    expect(railValueRowBlock).toContain("font-weight: 600");
    expect(railLinkOverrideBlock).toContain("background: #eef4ff");
    expect(railLinkOverrideBlock).toContain("border-color: #d4e2ff");
  });
});

describe("settings table readability contracts", () => {
  it("keeps settings table column headers dark enough to read", () => {
    const styles = readFileSync(
      new URL("./referenceScreens/ProjectSettingsReferenceScreen.css", import.meta.url),
      "utf8"
    );

    for (const selector of [
      ".project-settings__table-head",
      ".project-settings__matrix-head",
      ".project-settings__integrations-table-head"
    ]) {
      const block = extractCssBlockContaining(styles, selector, "color:");
      expect(block).toContain("color: #34445b");
      expect(block).not.toContain("color: #657386");
    }
  });

  it("keeps settings tables scrollable with sticky readable headers", () => {
    const styles = readFileSync(
      new URL("./referenceScreens/ProjectSettingsReferenceScreen.css", import.meta.url),
      "utf8"
    );

    for (const selector of [".project-settings__table", ".project-settings__integrations-table"]) {
      const block = extractCssBlockContaining(styles, selector, "overflow:");
      expect(block).toContain("overflow: auto");
    }

    for (const selector of [
      ".project-settings__table-head",
      ".project-settings__integrations-table-head"
    ]) {
      const block = extractCssBlockContaining(styles, selector, "position:");
      expect(block).toContain("position: sticky");
      expect(block).toContain("top: 0");
    }
  });

  it("keeps the launch overview in aligned columns with a compact summary", () => {
    const overviewStyles = readFileSync(
      new URL("./referenceScreens/LaunchesReferenceOverview.css", import.meta.url),
      "utf8"
    );
    const overviewBlock = extractCssBlockContaining(
      overviewStyles,
      ".launches-reference-overview",
      "gap:"
    );
    expect(overviewBlock).toContain("grid-template-columns: minmax(0, 1fr)");
    expect(overviewBlock).toContain("gap: var(--run-space)");
    expect(overviewBlock).toContain("container-type: inline-size");
    expect(overviewBlock).toContain("overflow-y: auto");

    const contentBlock = extractExactCssBlock(overviewStyles, ".launches-reference-overview > *");
    expect(contentBlock).toContain("width: 100%");
    expect(contentBlock).not.toContain("max-width:");

    const detailColumnsBlock = extractExactCssBlock(
      overviewStyles,
      ".launches-reference-overview-content"
    );
    expect(detailColumnsBlock).toContain("display: grid");
    expect(detailColumnsBlock).toContain(
      "grid-template-columns: minmax(0, 1.65fr) minmax(320px, 1fr)"
    );
    expect(overviewStyles).toContain("@container (max-width: 860px)");
    const diagnostics = extractExactCssBlock(overviewStyles, ".launch-overview-diagnostics");
    expect(diagnostics).toContain("grid-template-columns: repeat(3, minmax(0, 1fr))");
    expect(overviewStyles).toContain("grid-template-rows: subgrid");
    expect(overviewStyles).toContain("border-radius: var(--run-radius)");
    expect(overviewStyles).toContain("border: 1px solid var(--overview-border)");
  });

  it("keeps selected test case detail as list sections instead of nested cards", () => {
    const styles = readFileSync(
      new URL("./referenceScreens/TestCaseDetailReferenceScreen.css", import.meta.url),
      "utf8"
    );

    const overviewMainBlock = extractCssBlockContaining(
      styles,
      ".tc-detail-reference-overview-main",
      "border-top:"
    );
    const baseSectionBlock = extractCssBlockContaining(
      styles,
      ".tc-detail-reference-overview-main section",
      "border-bottom:"
    );
    const sectionGridBlock = extractCssBlockContaining(
      styles,
      ".tc-detail-reference-overview-main section",
      "grid-template-columns:"
    );
    const sectionTitleBlock = extractExactCssBlock(
      styles,
      ".tc-detail-reference-overview-main section > h3"
    );
    const sectionBodyBlock = extractExactCssBlock(
      styles,
      ".tc-detail-reference-overview-main section > :not(h3)"
    );
    const sectionCopyBlock = extractExactCssBlock(
      styles,
      ".tc-detail-reference-overview-main section > p,\n.tc-detail-reference-tab-panel section > p"
    );
    const stepLineBlock = extractExactCssBlock(styles, ".tc-detail-reference-step-line");

    expect(overviewMainBlock).toContain("border-top: 0");
    expect(baseSectionBlock).toContain("border: 0");
    expect(baseSectionBlock).toContain("border-bottom: none");
    expect(baseSectionBlock).not.toContain("border: 1px solid #e2e8f0");
    expect(sectionGridBlock).toContain("padding: 10px 0 12px");
    expect(sectionGridBlock).toContain("grid-template-columns: minmax(0, 1fr)");
    expect(sectionTitleBlock).toContain("min-height: 22px");
    expect(sectionTitleBlock).toContain("border-bottom: 0");
    expect(sectionTitleBlock).toContain("background: transparent");
    expect(sectionTitleBlock).toContain("text-transform: none");
    expect(sectionBodyBlock).toContain("grid-column: 1");
    expect(sectionBodyBlock).toContain("padding: 0");
    expect(sectionCopyBlock).toContain("min-height: 24px");
    expect(sectionCopyBlock).toContain("border: 0");
    expect(sectionCopyBlock).not.toContain("border-top: 1px solid #edf0f5");
    expect(sectionCopyBlock).not.toContain("border-bottom: 1px solid #edf0f5");
    expect(stepLineBlock).toContain("min-height: 42px");
    expect(stepLineBlock).toContain("border-radius: 10px");
  });

  it("keeps defect detail as a readable table-like list", () => {
    const source = readFileSync(
      new URL("./referenceScreens/DefectsReferenceScreen.tsx", import.meta.url),
      "utf8"
    );
    const styles = readFileSync(
      new URL("./referenceScreens/DefectsReferenceScreen.css", import.meta.url),
      "utf8"
    );
    const resultHeadBlock = extractCssBlockContaining(
      styles,
      ".defects-reference-result-head",
      "grid-template-columns:"
    );
    const resultHeadOwnBlock = extractExactCssBlock(styles, ".defects-reference-result-head");
    const simpleListBlock = extractCssBlockContaining(
      styles,
      ".defects-reference-simple-list a",
      "grid-template-columns:"
    );
    const sectionCopyBlock = extractExactCssBlock(styles, ".defects-reference-section p");
    const screenBlock = extractExactCssBlock(styles, ".defects-reference-screen");
    const splitterBlock = extractExactCssBlock(styles, ".defects-reference-splitter");

    expect(source).toContain("defects-reference-result-head");
    expect(source).toContain("<span>Статус</span>");
    expect(source).toContain("<span>Результат</span>");
    expect(source).toContain("<span>Владелец / теги</span>");
    expect(source).toContain("<span>Длительность</span>");
    expect(resultHeadBlock).toContain("minmax(0, 1fr)");
    expect(resultHeadBlock).toMatch(/var\(\s*--defect-context,/);
    expect(resultHeadBlock).toMatch(/var\(\s*--defect-duration,/);
    expect(resultHeadBlock).toBe(
      extractCssBlockContaining(styles, ".defects-reference-result-row", "grid-template-columns:")
    );
    expect(resultHeadBlock).toContain("min-width: 0");
    expect(styles).toContain(".defects-reference-result-tags");
    expect(resultHeadOwnBlock).toContain("min-height: 38px");
    expect(resultHeadOwnBlock).toContain("font-size: 12px");
    expect(sectionCopyBlock).toContain("min-height: 56px");
    expect(sectionCopyBlock).toContain("padding: 16px");
    expect(sectionCopyBlock).toContain("line-height: 1.4");
    expect(simpleListBlock).toContain("minmax(0, 1fr) auto");
    expect(simpleListBlock).toContain("overflow-wrap: anywhere");
    expect(source).toContain("defects-reference-splitter");
    expect(styles).toContain("--defects-reference-list-width");
    expect(styles).toContain(".defects-reference-detail-grid");
    expect(source).toContain("defects-reference-result-row");
    expect(source).toContain("getHashFromRoute");
    expect(source).toContain("DEFECT_LIST_WIDTH_KEY");
    expect(source).toContain("useResizableListWidth");
    expect(source).toContain("onKeyDown={onSeparatorKeyDown}");
    expect(source).not.toContain("Создатель:");
    expect(source).not.toContain("Правила автоматизации");
    expect(source.indexOf('title="Результаты тестов"')).toBeLessThan(
      source.indexOf('title="Запуски"')
    );
    expect(screenBlock).toContain("height: 100%");
    expect(screenBlock).toContain("overflow: hidden");
    expect(splitterBlock).toContain("height: auto");
    expect(splitterBlock).toContain("min-height: 100%");
    expect(splitterBlock).toContain("align-self: stretch");
  });

  it("retains keyboard resizing and saved widths on screens that still use a splitter", () => {
    const resizeHook = readFileSync(
      new URL("./referenceScreens/useResizableListWidth.ts", import.meta.url),
      "utf8"
    );
    expect(resizeHook).toContain('event.key !== "ArrowLeft" && event.key !== "ArrowRight"');
    expect(resizeHook).toContain("window.localStorage.setItem(storageKey");
  });

  it("gives the case catalog and full case page a single column with Russian detail sections", () => {
    const source = readFileSync(
      new URL("./referenceScreens/TestCaseDetailReferenceScreen.tsx", import.meta.url),
      "utf8"
    );
    const metadataSource = readFileSync(
      new URL("./referenceScreens/TestCaseMetadataSections.tsx", import.meta.url),
      "utf8"
    );
    const styles = readFileSync(
      new URL("./referenceScreens/TestCaseDetailReferenceScreen.css", import.meta.url),
      "utf8"
    );
    const sectionBlock = extractCssBlockContaining(
      styles,
      ".tc-detail-reference-overview-main section",
      "border-bottom:"
    );
    const railBlock = extractCssBlockContaining(
      styles,
      ".tc-detail-reference-side-rail",
      "position: static"
    );
    const tabsBlock = extractExactCssBlock(styles, ".tc-detail-reference-tabs");
    const narrowTabsBlock = extractCssBlockContaining(
      styles,
      ".tc-detail-reference-tabs",
      "position: sticky"
    );
    const screenBlock = extractExactCssBlock(styles, ".tc-detail-reference-screen");
    const tabButtonBlock = extractCssBlockContaining(
      styles,
      ".tc-detail-reference-tabs button",
      "max-width:"
    );
    const railValuesBlock = extractExactCssBlock(
      styles,
      ".tc-detail-reference-side-rail .tc-detail-reference-value-list"
    );
    const railValueRowBlock = extractExactCssBlock(
      styles,
      ".tc-detail-reference-side-rail .tc-detail-reference-value-list span,\n.tc-detail-reference-side-rail .tc-detail-reference-value-list a,\n.tc-detail-reference-side-rail .tc-detail-reference-value-list button"
    );
    const railHeadingBlock = extractCssBlockContaining(
      styles,
      ".tc-detail-reference-side-rail h3",
      "text-transform:"
    );
    const railChipListBlock = extractExactCssBlock(
      styles,
      ".tc-detail-reference-side-rail .rail-section--chips .tc-detail-reference-value-list"
    );
    const railChipBlock = extractExactCssBlock(
      styles,
      ".tc-detail-reference-side-rail .rail-section--chips .tc-detail-reference-value-list span,\n.tc-detail-reference-side-rail .rail-section--chips .tc-detail-reference-value-list a,\n.tc-detail-reference-side-rail .rail-section--chips .tc-detail-reference-value-list button"
    );
    const narrowRailBlock = extractCssBlockContaining(
      styles,
      ".tc-detail-reference-side-rail",
      "position: static"
    );
    const attemptRowBlock = extractCssBlockContaining(
      styles,
      ".tc-detail-reference-attempt-list article",
      "grid-template-columns:"
    );

    expect(metadataSource).toContain('title="Ключи теста"');
    expect(source).toContain("<CaseFacts result={result}");
    expect(source).not.toContain("tc-detail-reference-duration-card");
    expect(source).not.toContain('title="Ожидаемая длительность"');
    expect(source).not.toContain("useResizableListWidth");
    expect(source).not.toContain("TEST_CASE_LIST_WIDTH_KEY");
    expect(source).not.toContain('role="separator"');
    expect(source).toContain("case-list-page");
    expect(source).toContain("case-detail-page");
    expect(source).toContain('aria-label="К списку тест-кейсов"');
    expect(metadataSource).toContain(
      "result.linkDetails?.length ? result.linkDetails : result.links"
    );
    expect(source).toContain("onFilterByTag");
    expect(metadataSource).toContain('aria-label="Теги"');
    expect(metadataSource).toContain('aria-label="Кастомные поля"');
    expect(metadataSource).toContain('aria-label="Ключи теста"');
    expect(metadataSource).toContain('aria-label="Ссылки"');
    expect(metadataSource).toContain('aria-label="Дефекты и задачи"');
    const historySource = readFileSync(
      new URL("./referenceScreens/CaseRunHistory.tsx", import.meta.url),
      "utf8"
    );
    expect(source).toContain("<HistoryRail");
    expect(historySource).toContain("tc-detail-reference-history-item ${point.status}");
    expect(historySource).not.toContain(
      "<span className={point.status}>{formatStatus(point.status)}</span>"
    );
    expect(source).not.toContain('empty="Нет ключей теста"');
    expect(source).not.toContain('title="Test keys"');
    expect(source).not.toContain("Нет test keys");
    expect(sectionBlock).toContain("border-bottom: none");
    expect(screenBlock).toContain("grid-template-columns: minmax(0, 1fr);");
    expect(screenBlock).toContain("height: 100%");
    expect(screenBlock).toContain("min-height: 0");
    expect(styles).not.toContain(".tc-detail-reference-splitter");
    expect(tabsBlock).toContain("padding: 6px");
    expect(tabsBlock).toContain("justify-content: space-between");
    expect(tabButtonBlock).toContain("min-width: max-content");
    expect(tabButtonBlock).toContain("white-space: nowrap");
    expect(narrowTabsBlock).toContain("position: sticky");
    expect(narrowTabsBlock).toMatch(/^\s*top:\s*0;/m);
    expect(styles).not.toContain("grid-template-rows: 420px auto");
    expect(tabButtonBlock).toContain("max-width: 220px");
    expect(railBlock).toContain("position: static");
    expect(railBlock).toContain("height: 100%");
    expect(railBlock).toContain("align-content: start");
    expect(railBlock).toContain("overflow-y: auto");
    expect(railBlock).toContain("overscroll-behavior: contain");
    expect(railBlock).not.toContain("max-height: calc(100vh - 154px)");
    expect(railBlock).toContain("background: transparent");
    expect(railHeadingBlock).toContain("text-transform: none");
    expect(historySource).toContain('"is-empty"');
    expect(railValuesBlock).toContain("display: grid");
    expect(railValuesBlock).toContain("gap: 0");
    expect(railValueRowBlock).toContain("min-height: 30px");
    expect(railValueRowBlock).toContain("border-bottom: 1px solid #edf0f5");
    expect(railValueRowBlock).toContain("border-radius: 0");
    expect(railValueRowBlock).toContain("background: transparent");
    expect(railValueRowBlock).toContain("color: #172033");
    expect(railValueRowBlock).toContain("font-size: 14px");
    expect(railValueRowBlock).toContain("font-weight: 600");
    expect(railValueRowBlock).toContain("text-overflow: ellipsis");
    expect(railChipListBlock).toContain("display: flex");
    expect(railChipListBlock).toContain("flex-wrap: wrap");
    expect(railChipBlock).toContain("border-radius: 6px");
    expect(railChipBlock).toContain("background: #eef2f7");
    expect(narrowRailBlock).toContain("position: static");
    expect(attemptRowBlock).toContain("border-bottom: 1px solid #edf0f5");
    expect(attemptRowBlock).toContain("background: transparent");
    expect(attemptRowBlock).not.toContain("border-radius: 7px");
  });

  it("keeps analytics and dashboard screens Russian with a clear metric hierarchy", () => {
    const analyticsSource = [
      readFileSync(
        new URL("./referenceScreens/AnalyticsReferenceScreen.tsx", import.meta.url),
        "utf8"
      ),
      readFileSync(
        new URL("./referenceScreens/AnalyticsReferenceContent.tsx", import.meta.url),
        "utf8"
      )
    ].join("\n");
    const analyticsStyles = readFileSync(
      new URL("./referenceScreens/AnalyticsReferenceScreen.css", import.meta.url),
      "utf8"
    );
    const dashboardSource = readFileSync(
      new URL("./referenceScreens/DashboardReferenceScreen.tsx", import.meta.url),
      "utf8"
    );
    const dashboardModelSource = readFileSync(
      new URL("./referenceScreens/DashboardReferenceModel.ts", import.meta.url),
      "utf8"
    );
    const dashboardSummarySource = readFileSync(
      new URL("./referenceScreens/DashboardLaunchSummary.tsx", import.meta.url),
      "utf8"
    );
    const dashboardContractSource = `${dashboardSource}\n${dashboardModelSource}\n${dashboardSummarySource}`;
    const dashboardStyles = readFileSync(
      new URL("./referenceScreens/DashboardReferenceWidgets.css", import.meta.url),
      "utf8"
    );
    const analyticsSummaryBlock = extractCssBlockContaining(
      analyticsStyles,
      ".analytics-reference-summary",
      "grid-template-columns:"
    );
    const analyticsPanelTitleBlock = extractExactCssBlock(
      analyticsStyles,
      ".analytics-reference-panel-title"
    );
    const analyticsSignalBlock = extractExactCssBlock(
      analyticsStyles,
      ".analytics-reference-signal-card"
    );
    const dashboardGridBlock = extractExactCssBlock(
      dashboardStyles,
      ".dashboard-reference-widget-grid"
    );
    const dashboardCardBlock = extractExactCssBlock(
      dashboardStyles,
      ".dashboard-reference-widget-card"
    );

    expect(analyticsSource).toContain('label="Успешность"');
    expect(analyticsSource).toContain('label="Неуспешные результаты"');
    expect(analyticsSource).toContain("пройдено");
    expect(analyticsSource).toContain("провалено");
    expect(analyticsSource).toContain("сломано");
    expect(analyticsSource).toContain("медленных сигналов");
    expect(analyticsSource).toContain(">Набор<");
    expect(analyticsSource).toContain(">Владелец<");
    expect(analyticsSource).not.toContain('label="Pass rate"');
    expect(analyticsSource).not.toContain(" slow signals");
    expect(analyticsSource).not.toContain(">Suite<");
    expect(analyticsSource).not.toContain(">Owner<");
    expect(dashboardContractSource).toContain('metric: "Успешность"');
    expect(dashboardSummarySource).toContain("filtered?.filteredCount : aggregate.totalResults");
    expect(dashboardSummarySource).toContain('total.toLocaleString("ru-RU")');
    expect(dashboardContractSource).not.toContain('metric: "Pass rate"');
    expect(dashboardContractSource).not.toContain("mute и истории");
    expect(analyticsSummaryBlock).toContain("grid-template-columns: repeat(4, minmax(0, 1fr))");
    expect(analyticsSummaryBlock).toContain("gap: 12px");
    const analyticsMetric = extractCssBlockContaining(
      analyticsStyles,
      ".analytics-reference-metric,",
      "border:"
    );
    expect(analyticsMetric).toContain("border: 1px solid var(--management-line)");
    expect(analyticsMetric).toContain("border-radius: 16px");
    expect(analyticsPanelTitleBlock).toContain("min-height: 50px");
    expect(analyticsPanelTitleBlock).toContain("border-bottom: 1px solid #e8edf3");
    expect(analyticsSignalBlock).toContain("border-bottom: 1px solid #e8edf3");
    expect(analyticsSignalBlock).toContain("padding: 10px 0");
    expect(dashboardGridBlock).toContain("grid-template-columns: repeat(3, minmax(0, 1fr))");
    expect(dashboardGridBlock).toContain("gap: 14px");
    expect(dashboardCardBlock).toContain("border: 1px solid #d7e1ee");
    expect(dashboardCardBlock).toContain("border-radius: 10px");
  });

  it("keeps legacy runtime panels free from visible English UI labels", () => {
    const mainSource = readFileSync(new URL("./main.tsx", import.meta.url), "utf8");
    const launchesSource = readLaunchesReferenceSource();

    expect(launchesSource).toContain("<small>Ветка</small>");
    expect(launchesSource).toContain('title="Ключи теста"');
    expect(launchesSource).not.toContain("Branch:");
    expect(launchesSource).not.toContain('title="Test keys"');
    expect(launchesSource).not.toContain("Нет test keys");

    for (const forbidden of [
      "Replay status",
      "Replay source",
      "Launch status",
      "Unsupported preview",
      "Content unavailable",
      "No raw failure payloads",
      "No projected mute records",
      "No retention candidates",
      "No quality gate projection",
      "No effective reason effects",
      "Loading retention preview",
      "Retention preview unavailable",
      "Dry-run schedule ready",
      "image metadata only",
      "no raw payload",
      "no signed URL",
      "affected tests",
      "raw failures",
      "project boundary held",
      "scope mismatch"
    ]) {
      expect(mainSource).not.toContain(forbidden);
    }

    for (const required of [
      "Статус replay",
      "Источник replay",
      "Статус запуска",
      "Превью не поддерживается",
      "Контент недоступен",
      "Исходные данные падений не отображаются",
      "Нет записей карантина в проекции",
      "Нет кандидатов хранения",
      "Нет проекции quality gate",
      "Нет effective reason effects",
      "Загрузка превью хранения",
      "Превью хранения недоступно",
      "Расписание dry-run готово",
      "Только метаданные изображения",
      "без исходных данных",
      "без подписанной ссылки",
      "затронуто тестов",
      "raw падений",
      "граница проекта соблюдена",
      "несовпадение scope"
    ]) {
      expect(mainSource).toContain(required);
    }
  });

  it("keeps browser evidence scripts on selected entity deep routes", () => {
    const captureScript = readFileSync(
      new URL("../../../scripts/capture-ui-screenshots.mjs", import.meta.url),
      "utf8"
    );
    const buttonGuardScript = readFileSync(
      new URL("../../../scripts/guard-button-overflow.mjs", import.meta.url),
      "utf8"
    );
    const screenDefinitions = readFileSync(
      new URL("../../../scripts/ui-screenshot-screens.mjs", import.meta.url),
      "utf8"
    );

    for (const source of [captureScript, buttonGuardScript]) {
      expect(source).toContain('from "./ui-screenshot-screens.mjs"');
    }
    expect(screenDefinitions).toContain("#case/PAY-1042");
    expect(screenDefinitions).toContain("#defects/PAY-337");
    expect(screenDefinitions).toContain('name: "defects-list", hash: "#defects"');
    expect(screenDefinitions).toContain("#launch/L-1289/result/PAY-1042/history");
    expect(screenDefinitions).toContain("#launch/L-1289/result/PAY-1042/defects");
    expect(screenDefinitions).toMatch(/name: "test-cases",\s*hash: "#case(?:\?list=1)?"/);
  });

  it("keeps settings dialogs visually aligned with global modal rules", () => {
    const settingsStyles = readFileSync(
      new URL("./referenceScreens/ProjectSettingsReferenceScreen.css", import.meta.url),
      "utf8"
    );
    const globalStyles = readFileSync(new URL("./styles.css", import.meta.url), "utf8");
    const settingsBackdrop = extractCssBlockContaining(
      settingsStyles,
      ".project-settings__dialog-backdrop",
      "z-index:"
    );
    const globalBackdrop = extractCssBlockContaining(
      globalStyles,
      ".confirm-delete-backdrop",
      "z-index:"
    );
    const settingsDialog = extractCssBlockContaining(
      settingsStyles,
      ".project-settings__dialog",
      "box-shadow:"
    );
    const globalDialog = extractCssBlockContaining(
      globalStyles,
      ".confirm-delete-dialog",
      "box-shadow:"
    );
    const footerBlock = extractCssBlockContaining(
      settingsStyles,
      ".project-settings__dialog footer",
      "background:"
    );
    const settingsButtonBlock = extractCssBlockContaining(
      settingsStyles,
      ".project-settings__button,\n.project-settings__icon-button",
      "cursor: pointer"
    );
    const settingsButtonFocusBlock = extractExactCssBlock(
      settingsStyles,
      ".project-settings__button:focus-visible,\n.project-settings__icon-button:focus-visible"
    );
    const settingsDialogBodyBlock = extractExactCssBlock(
      settingsStyles,
      ".project-settings__dialog-body"
    );
    const globalButtonBlock = extractExactCssBlock(
      globalStyles,
      ".primary-button,\n.icon-button,\n.toolbar button,\n.selected-file button"
    );
    const globalButtonFocusBlock = extractExactCssBlock(
      globalStyles,
      ".primary-button:focus-visible,\n.icon-button:focus-visible,\n.toolbar button:focus-visible,\n.selected-file button:focus-visible,\n.confirm-delete-secondary:focus-visible,\n.confirm-delete-danger:focus-visible"
    );
    const checkRowBlock = extractCssBlockContaining(
      settingsStyles,
      ".project-settings__dialog-check-row",
      "display: flex"
    );

    expect(settingsBackdrop).toContain("z-index: 1000");
    expect(settingsBackdrop).toContain("display: grid");
    expect(settingsBackdrop).toContain("place-items: center");
    expect(settingsBackdrop).toContain("background: rgb(15 23 42 / 48%)");
    expect(globalBackdrop).toContain("background: rgb(15 23 42 / 48%)");
    expect(settingsDialog).toContain("border: 1px solid var(--project-line)");
    expect(settingsDialog).toContain("max-height: calc(100vh - 40px)");
    expect(settingsDialog).toContain("overflow: hidden");
    expect(settingsDialog).toContain("box-shadow: 0 18px 48px rgb(15 23 42 / 18%)");
    expect(globalDialog).toContain("box-shadow: 0 18px 48px rgb(15 23 42 / 18%)");
    expect(settingsButtonBlock).toContain("min-width: 36px");
    expect(settingsButtonBlock).toContain("white-space: nowrap");
    expect(globalButtonBlock).toContain("min-width: 36px");
    expect(globalButtonBlock).toContain("white-space: nowrap");
    expect(settingsButtonFocusBlock).toContain("outline: 3px solid rgb(49 95 211 / 18%)");
    expect(globalButtonFocusBlock).toContain("outline: 3px solid rgb(49 95 211 / 18%)");
    expect(footerBlock).toContain("background: #f8fafc");
    expect(footerBlock).toContain("flex-wrap: wrap");
    expect(settingsDialogBodyBlock).toContain("overflow: auto");
    expect(checkRowBlock).toContain("display: flex");
    expect(checkRowBlock).toContain("background: #f8fafc");
  });

  it("keeps reference tabs on one underline-based visual language", () => {
    const settingsStyles = readFileSync(
      new URL("./referenceScreens/ProjectSettingsReferenceScreen.css", import.meta.url),
      "utf8"
    );
    const launchesStyles = readFileSync(
      new URL("./referenceScreens/LaunchesReferenceScreen.css", import.meta.url),
      "utf8"
    );
    const testCaseStyles = readFileSync(
      new URL("./referenceScreens/TestCaseDetailReferenceScreen.css", import.meta.url),
      "utf8"
    );
    const tabSources = [
      [
        settingsStyles,
        ".project-settings__tabs",
        ".project-settings__tabs button.active::after",
        "min-height: calc(42px + var(--th-font-heading-delta))",
        "background: #2563eb",
        "scrollbar-width: none"
      ],
      [
        launchesStyles,
        ".launches-reference-tabs",
        '.launches-reference-tabs button[aria-current="page"]::after',
        "min-height: calc(44px + var(--th-font-heading-delta))",
        "background: #2563eb",
        "scrollbar-width: none"
      ],
      [
        launchesStyles,
        ".launches-reference-result-tabs",
        ".launches-reference-result-tabs button.active::after",
        "min-height: calc(44px + var(--th-font-heading-delta))",
        "background: #2563eb",
        "scrollbar-width: none"
      ]
    ] as const;
    const caseTabs = extractExactCssBlock(testCaseStyles, ".tc-detail-reference-tabs");
    expect(caseTabs).toContain("overflow-x: auto");
    expect(caseTabs).toContain("scrollbar-width: none");
    expect(caseTabs).toContain("min-height: calc(44px + var(--th-font-heading-delta))");
    expect(
      extractExactCssBlock(testCaseStyles, ".tc-detail-reference-tabs button.active")
    ).toContain("background: #eaf0ff");

    for (const [
      styles,
      tabsSelector,
      underlineSelector,
      minHeight,
      underlineColor,
      scrollbar
    ] of tabSources) {
      const tabsBlock = extractExactCssBlock(styles, tabsSelector);
      const underlineBlock = extractExactCssBlock(styles, underlineSelector);

      expect(tabsBlock).toContain(minHeight);
      expect(tabsBlock).toContain("overflow-x: auto");
      expect(tabsBlock).toContain(scrollbar);
      expect(underlineBlock).toContain("height: 2px");
      expect(underlineBlock).toContain(underlineColor);
    }

    expect(settingsStyles).not.toContain(".project-settings__tabs button.active {\n  border-color");
    expect(settingsStyles).not.toContain("background: #edf4ff");
  });

  it("keeps legacy product tabs on the same underline-based visual language", () => {
    const styles = readFileSync(new URL("./styles.css", import.meta.url), "utf8");
    const tabSources = [
      [".tabs", ".tabs .active::after"],
      [".case-detail-tabs", ".case-detail-tabs button.active::after"],
      [".defect-detail-tabs", ".defect-detail-tabs .active::after"]
    ] as const;

    for (const [tabsSelector, underlineSelector] of tabSources) {
      const tabsBlock = extractExactCssBlock(styles, tabsSelector);
      const underlineBlock = extractExactCssBlock(styles, underlineSelector);

      expect(tabsBlock).toContain("min-height: calc(42px + var(--th-font-heading-delta))");
      expect(tabsBlock).toContain("overflow-x: auto");
      expect(tabsBlock).toContain("scrollbar-width: none");
      expect(underlineBlock).toContain("height: 2px");
      expect(underlineBlock).toContain("background: #155ca2");
    }

    expect(styles).not.toContain("border-bottom-color: #286eea");
    expect(styles).not.toContain("border-bottom-color: #1d64d8");
    expect(styles).not.toContain("border-bottom-color: #315fd3");
  });

  it("separates retention global cleanup settings from artifact-type policy rows", () => {
    testGlobal.localStorage = fakeLocalStorage({
      "testhistory.actorId": "admin",
      "testhistory.userRole": "admin"
    });
    const html = renderToStaticMarkup(
      React.createElement(ProjectSettingsReferenceScreen, {
        routeTab: "retention",
        settings: demoProjectSettings
      })
    );
    const source = readFileSync(
      new URL("./referenceScreens/ProjectSettingsReferenceScreen.tsx", import.meta.url),
      "utf8"
    );

    expect(html).toContain("Общие правила очистки");
    expect(html).toContain("Сроки по типам артефактов");
    expect(html).toContain("Срок и отсрочка ниже записываются для новых вложений");
    expect(html).toContain("Сервер пока не применяет сохранённые значения сжатия");
    expect(html).toContain("Сроки по типам и статусам и лимиты размера пока не применяются");
    expect(html).toContain("project-settings__settings-list");
    expect(html).toContain("Скриншоты");
    expect(html).toContain("90 дней");
    expect(html).toContain('id="artifact-retention-days"');
    expect(html).not.toContain('id="artifact-compress-text"');
    expect(html).not.toContain('id="artifact-delete-binary"');
    expect(html).not.toContain('aria-label="Скриншоты: пройден, дней"');
    expect(source).not.toContain('<div className="project-settings__settings-form">');
  });
});

function extractFunctionBody(source: string, marker: string): string {
  const start = source.indexOf(marker);
  expect(start).toBeGreaterThanOrEqual(0);
  const bodyStart = source.indexOf("{", start);
  expect(bodyStart).toBeGreaterThanOrEqual(0);
  let depth = 0;

  for (let index = bodyStart; index < source.length; index += 1) {
    const char = source[index];
    if (char === "{") {
      depth += 1;
    }
    if (char === "}") {
      depth -= 1;
      if (depth === 0) {
        return source.slice(bodyStart, index + 1);
      }
    }
  }

  throw new Error(`Function body not found for ${marker}`);
}

function fakeLocalStorage(initial: Record<string, string>): Storage {
  const store = new Map(Object.entries(initial));

  return {
    clear: () => store.clear(),
    getItem: (key) => store.get(key) ?? null,
    key: (index) => [...store.keys()][index] ?? null,
    get length() {
      return store.size;
    },
    removeItem: (key) => {
      store.delete(key);
    },
    setItem: (key, value) => {
      store.set(key, value);
    }
  };
}

function readLaunchesReferenceSource(): string {
  return [
    "./referenceScreens/LaunchesReferenceScreen.tsx",
    "./referenceScreens/LaunchesReferenceTabs.tsx",
    "./referenceScreens/LaunchesResultReport.tsx"
  ]
    .map((sourcePath) => readFileSync(new URL(sourcePath, import.meta.url), "utf8"))
    .join("\n");
}

function extractCssBlockContaining(source: string, selector: string, text: string): string {
  let searchFrom = 0;
  while (searchFrom < source.length) {
    const start = source.indexOf(selector, searchFrom);
    expect(start).toBeGreaterThanOrEqual(0);
    const bodyStart = source.indexOf("{", start);
    const bodyEnd = source.indexOf("}", bodyStart);
    expect(bodyStart).toBeGreaterThanOrEqual(0);
    expect(bodyEnd).toBeGreaterThan(bodyStart);
    const block = source.slice(bodyStart, bodyEnd + 1);
    if (block.includes(text)) {
      return block;
    }
    searchFrom = bodyEnd + 1;
  }

  throw new Error(`CSS block with ${selector} and ${text} was not found`);
}

function extractExactCssBlock(source: string, selector: string): string {
  const escapedSelector = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = source.match(new RegExp(`(^|\\n)${escapedSelector}\\s*\\{([^}]*)\\}`));

  if (match === null) {
    throw new Error(`Exact CSS block with ${selector} was not found`);
  }

  return `{${match[2]}}`;
}
