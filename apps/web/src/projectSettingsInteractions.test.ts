import { readUiSource } from "../../../scripts/read-ui-source.mjs";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AttachmentPreviewRetentionPanel } from "./AttachmentPanels.js";
import { demoProjectSettings } from "./testSupport/projectSettingsDemo.js";
import { ProjectSettingsReferenceScreen } from "./referenceScreens/ProjectSettingsReferenceScreen.js";
import {
  apiStates,
  onlineApiState,
  projectionApiState,
  retentionEmptyApiState,
  retentionReadyApiState
} from "./surfaceReadiness.fixtures.js";
import { fakeLocalStorage, renderSurface, visibleText } from "./surfaceReadiness.helpers.js";

describe("project settings interaction contracts", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "localStorage",
      fakeLocalStorage({ "testhistory.actorId": "admin", "testhistory.userRole": "admin" })
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function renderSettings(routeTab: string) {
    return renderToStaticMarkup(
      React.createElement(ProjectSettingsReferenceScreen, {
        routeTab,
        settings: demoProjectSettings
      })
    );
  }

  it.each([
    ["access", "Доступ", "Участники проекта"],
    ["tokens", "API токены", "Личные токены"],
    ["visibility", "Видимость", "Видимость проекта"],
    ["integrations", "Интеграции", "Провайдеры ссылок"],
    ["retention", "Хранение", "Хранение артефактов"],
    ["fields", "Поля", "Маппинг кастомных полей"]
  ])("opens the %s settings route with the matching tab active", (routeTab, label, title) => {
    const html = renderSettings(routeTab);
    const tabs = html.match(/<nav\b[\s\S]*?<\/nav>/)?.[0] ?? "";
    const active = tabs.match(/<button\b[^>]*aria-current="page"[^>]*>[\s\S]*?<\/button>/g);
    expect(active).toHaveLength(1);
    expect(active?.[0]).toContain('aria-pressed="true"');
    expect(visibleText(active?.[0] ?? "")).toBe(label);
    expect(visibleText(html)).toContain(title);
  });

  it("renders integrations as table rows with switch controls instead of passive status badges", () => {
    const html = renderSettings("integrations");

    const tabs = html.match(/<nav class="project-settings__tabs"[\s\S]*?<\/nav>/)?.[0];
    expect(tabs).toContain("<span>Интеграции</span>");
    expect(tabs).not.toContain("Провайдеры ссылок");
    expect(html).toContain("<h2>Провайдеры ссылок</h2>");
    expect(html).toContain('role="switch"');
    expect(html).toContain("Активна");
    expect(html).not.toContain("Проверить");
  });

  it("separates retention global cleanup settings from artifact-type policy rows", () => {
    const html = renderSettings("retention");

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
    expect(html).not.toContain("project-settings__settings-form");
  });
});

describe("Russian workspace labels", () => {
  it("shows translated metrics, signal counts and columns on analytics and the dashboard", () => {
    const analytics = visibleText(renderSurface("analytics", onlineApiState));
    const dashboard = visibleText(renderSurface("dashboard", onlineApiState));

    expect(analytics).toMatch(/Успешность \d+% \d+ пройдено/);
    expect(analytics).toMatch(/Неуспешные результаты \d+ \d+ провалено, \d+ сломано/);
    expect(analytics).toMatch(/\d+ медленных сигналов/);
    expect(analytics).toContain("Тест Статус Набор Владелец Длительность");
    expect(analytics).not.toMatch(/Pass rate|slow signals|\b(?:Suite|Owner)\b/);
    expect(dashboard).toContain("Успешность запуска");
    expect(dashboard).not.toMatch(/Pass rate|mute и истории/);
  });

  it("keeps retention status on Jobs and dry-run details in the attachment panel", () => {
    const jobs = visibleText(renderSurface("jobs", retentionReadyApiState));
    const attachments = visibleText(
      renderToStaticMarkup(
        React.createElement(AttachmentPreviewRetentionPanel, {
          apiState: retentionReadyApiState,
          compact: true,
          showSchedule: true,
          context: "Вложения"
        })
      )
    );
    expect(jobs).toContain("Статус запуска closed");
    expect(jobs).not.toContain("Расписание dry-run готово");
    expect(attachments).toContain("Расписание dry-run готово");
    expect(jobs + attachments).not.toMatch(/Launch status|Dry-run schedule ready/);
  });

  it.each([
    ["Нет кандидатов хранения", "No retention candidates", retentionEmptyApiState],
    ["Загрузка превью хранения", "Loading retention preview", apiStates.loading!],
    ["Превью хранения недоступно", "Retention preview unavailable", apiStates.error!]
  ] as const)("localizes the Jobs notification %s", (label, fallback, state) => {
    const text = visibleText(renderSurface("jobs", state));
    expect(text).toContain(label);
    expect(text).not.toContain(fallback);
  });

  it("does not expose internal replay and quality gate details to users", () => {
    for (const mode of ["defects", "case", "launch", "jobs", "dashboard", "analytics"] as const) {
      const text = visibleText(renderSurface(mode, projectionApiState));
      expect(text, mode).not.toMatch(
        /Replay status|Replay source|Статус replay|Источник replay|No raw failure payloads|No projected mute records|No quality gate projection|No effective reason effects/i
      );
      expect(text, mode).not.toMatch(
        /affected tests|raw failures|project boundary held|scope mismatch|Нет записей карантина в проекции|Нет проекции quality gate|Нет effective reason effects/i
      );
    }
  });
});

describe("reference list layout contracts", () => {
  it.each([
    ["./referenceScreens/LaunchesReferenceScreen.css", ".launches-reference-defects article"],
    ["./referenceScreens/TestCaseDetailReferenceScreen.css", ".tc-detail-reference-defects article"]
  ])("keeps %s defect rows aligned with their actions", (stylePath, selector) => {
    const styles = readUiSource(new URL(stylePath, import.meta.url));
    const row = extractCssBlockContaining(styles, selector, "grid-template-columns:");
    expect(row).toContain("grid-template-columns: 20px minmax(0, 1fr) auto");
    expect(styles).not.toContain(`${selector} span`);
  });

  it("keeps launch result rail metadata as compact chips", () => {
    const styles = readUiSource(
      new URL("./referenceScreens/LaunchesReferenceScreen.css", import.meta.url)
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
    const styles = readUiSource(
      new URL("./referenceScreens/ProjectSettingsReferenceScreen.css", import.meta.url)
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
    const styles = readUiSource(
      new URL("./referenceScreens/ProjectSettingsReferenceScreen.css", import.meta.url)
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
    const overviewStyles = readUiSource(
      new URL("./referenceScreens/LaunchesReferenceOverview.css", import.meta.url)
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
    const styles = readUiSource(
      new URL("./referenceScreens/TestCaseDetailReferenceScreen.css", import.meta.url)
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
    const styles = readUiSource(
      new URL("./referenceScreens/DefectsReferenceScreen.css", import.meta.url)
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
    expect(styles).toContain("--defects-reference-list-width");
    expect(styles).toContain(".defects-reference-detail-grid");
    expect(screenBlock).toContain("height: 100%");
    expect(screenBlock).toContain("overflow: hidden");
    expect(splitterBlock).toContain("height: auto");
    expect(splitterBlock).toContain("min-height: 100%");
    expect(splitterBlock).toContain("align-self: stretch");
  });

  it("gives the case catalog and full case page a single column and a scrollable rail", () => {
    const styles = readUiSource(
      new URL("./referenceScreens/TestCaseDetailReferenceScreen.css", import.meta.url)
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

  it("keeps analytics and dashboard metrics grouped in distinct grids", () => {
    const analyticsStyles = readUiSource(
      new URL("./referenceScreens/AnalyticsReferenceScreen.css", import.meta.url)
    );
    const dashboardStyles = readUiSource(
      new URL("./referenceScreens/DashboardReferenceWidgets.css", import.meta.url)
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

  it("keeps browser evidence scripts on selected entity deep routes", () => {
    const captureScript = readUiSource(
      new URL("../../../scripts/capture-ui-screenshots.mjs", import.meta.url)
    );
    const buttonGuardScript = readUiSource(
      new URL("../../../scripts/guard-button-overflow.mjs", import.meta.url)
    );
    const screenDefinitions = readUiSource(
      new URL("../../../scripts/ui-screenshot-screens.mjs", import.meta.url)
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
    const settingsStyles = readUiSource(
      new URL("./referenceScreens/ProjectSettingsReferenceScreen.css", import.meta.url)
    );
    const globalStyles = readUiSource(new URL("./styles.css", import.meta.url));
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
      ".confirm-delete-secondary,\n.confirm-delete-danger"
    );
    const globalButtonFocusBlock = extractExactCssBlock(
      globalStyles,
      ".confirm-delete-secondary:focus-visible,\n.confirm-delete-danger:focus-visible"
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
    const settingsStyles = readUiSource(
      new URL("./referenceScreens/ProjectSettingsReferenceScreen.css", import.meta.url)
    );
    const launchesStyles = readUiSource(
      new URL("./referenceScreens/LaunchesReferenceScreen.css", import.meta.url)
    );
    const testCaseStyles = readUiSource(
      new URL("./referenceScreens/TestCaseDetailReferenceScreen.css", import.meta.url)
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
});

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
