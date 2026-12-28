import { renderToStaticMarkup } from "react-dom/server";
import { ProjectSettingsReferenceScreen } from "./referenceScreens/ProjectSettingsReferenceScreen.js";
import { demoProjectSettings } from "./testSupport/projectSettingsDemo.js";
import { describe, expect, it } from "vitest";
import { m5DeniedApiState, m5DeniedPermissionDeniedError } from "./testSupport/deniedAccess.js";
import { getDeniedUiModel } from "./api.js";
import { demoM1Workspace } from "./testSupport/m1WorkspaceMock.js";
import { getModeFromHash, getRouteFromHash, readyWorkspaceModes } from "./workspaceRouting.js";
import {
  filterProjects,
  ProjectsReferenceScreen
} from "./referenceScreens/ProjectsReferenceScreen.js";
import { apiStates, onlineApiState } from "./surfaceReadiness.fixtures.js";
import {
  allButtons,
  buttonContaining,
  buttonsContainingText,
  expectedStateCopy,
  fakeLocalStorage,
  modeLabelsForTest,
  renderSelectedCaseTab,
  renderSurface,
  renderWorkspaceSurface,
  testGlobal,
  visibleText
} from "./surfaceReadiness.helpers.js";

function renderCasePage(
  testCaseRouteId = demoM1Workspace.results[0]!.id,
  testCaseRouteTab = "overview"
) {
  return renderWorkspaceSurface("case", onlineApiState, demoM1Workspace, undefined, 0, {
    testCaseRouteId,
    testCaseRouteTab
  });
}

describe("worker UI surface readiness", () => {
  it("keeps launch and launch result deep links as stable routes", () => {
    expect(getModeFromHash("#launch/L-1289/result/AUTH-483420")).toBe("launch");
    expect(getRouteFromHash("#launch/L-1289")).toEqual({
      launchId: "L-1289",
      mode: "launch",
      resultId: undefined
    });
    expect(getRouteFromHash("#launch/L-1289/result/AUTH-483420")).toEqual({
      launchId: "L-1289",
      mode: "launch",
      resultId: "AUTH-483420"
    });
  });

  it("keeps every tabbed level addressable through a stable URL hash", () => {
    expect(getRouteFromHash("#settings/access")).toMatchObject({
      mode: "settings",
      settingsTab: "access"
    });
    expect(getRouteFromHash("#settings/tokens")).toMatchObject({
      mode: "settings",
      settingsTab: "tokens"
    });
    expect(getRouteFromHash("#settings/integrations")).toMatchObject({
      mode: "settings",
      settingsTab: "integrations"
    });
    expect(getRouteFromHash("#settings/retention")).toMatchObject({
      mode: "settings",
      settingsTab: "retention"
    });
    expect(getRouteFromHash("#settings/fields")).toMatchObject({
      mode: "settings",
      settingsTab: "fields"
    });
    expect(getRouteFromHash("#case").testCaseId).toBeUndefined();
    expect(getRouteFromHash("#case/history")).toMatchObject({
      mode: "case",
      testCaseTab: "history"
    });
    expect(getRouteFromHash("#case/AUTH-483420")).toMatchObject({
      mode: "case",
      testCaseId: "AUTH-483420"
    });
    expect(getRouteFromHash("#case/AUTH-483420/history")).toMatchObject({
      mode: "case",
      testCaseId: "AUTH-483420",
      testCaseTab: "history"
    });
    expect(getRouteFromHash("#case/scenario")).toMatchObject({
      mode: "case",
      testCaseTab: "scenario"
    });
    expect(getRouteFromHash("#case/retries")).toMatchObject({
      mode: "case",
      testCaseId: "retries"
    });
    expect(getRouteFromHash("#case/AUTH-483420/retries")).toMatchObject({
      mode: "case",
      testCaseId: "AUTH-483420",
      testCaseTab: "retries"
    });
    expect(getRouteFromHash("#case/defects")).toMatchObject({
      mode: "case",
      testCaseTab: "defects"
    });
    expect(getRouteFromHash("#defects/PAY-337")).toMatchObject({
      defectId: "PAY-337",
      mode: "defects"
    });
    expect(getRouteFromHash("#launch/L-1289/results")).toMatchObject({
      launchId: "L-1289",
      launchTab: "results",
      mode: "launch"
    });
    expect(getRouteFromHash("#launch/L-1289/errors")).toMatchObject({
      launchId: "L-1289",
      launchTab: "errors",
      mode: "launch"
    });
    expect(getRouteFromHash("#launch/L-1289/result/PAY-1042/history")).toMatchObject({
      launchId: "L-1289",
      mode: "launch",
      resultId: "PAY-1042",
      resultTab: "history"
    });
    expect(getRouteFromHash("#launch/L-1289/result/PAY-1042/defects")).toMatchObject({
      launchId: "L-1289",
      mode: "launch",
      resultId: "PAY-1042",
      resultTab: "defects"
    });
  });

  it("renders every settings URL tab as scoped ready content without placeholder or WIP copy", () => {
    const expectedByTab = new Map([
      ["access", "Участники проекта"],
      ["tokens", "Личные токены"],
      ["visibility", "Видимость проекта"],
      ["integrations", "Провайдеры ссылок"],
      ["retention", "Хранение артефактов"],
      ["fields", "Маппинг кастомных полей"]
    ]);

    const previousLocalStorage = testGlobal.localStorage;
    testGlobal.localStorage = fakeLocalStorage({
      "testhistory.actorId": "admin",
      "testhistory.userRole": "admin"
    });

    try {
      for (const [settingsRouteTab, expectedText] of expectedByTab) {
        const markup = renderToStaticMarkup(
          <ProjectSettingsReferenceScreen
            settings={demoProjectSettings}
            routeTab={settingsRouteTab}
          />
        );
        const text = visibleText(markup);

        expect(text, `${settingsRouteTab} settings tab should render scoped content`).toContain(
          expectedText
        );
        expect(
          markup,
          `${settingsRouteTab} settings tab should mark the route tab active`
        ).toContain('aria-pressed="true"');
        expect(
          text,
          `${settingsRouteTab} settings tab should not expose placeholder copy`
        ).not.toMatch(/placeholder/i);
        expect(text, `${settingsRouteTab} settings tab should not expose WIP copy`).not.toContain(
          "WIP"
        );
        expect(
          text,
          `${settingsRouteTab} settings tab should not expose English todo copy`
        ).not.toMatch(/\b(todo|coming soon|not implemented)\b/i);
      }
    } finally {
      if (previousLocalStorage === undefined) {
        Reflect.deleteProperty(testGlobal, "localStorage");
      } else {
        testGlobal.localStorage = previousLocalStorage;
      }
    }
  });

  it("reports background loading without rendering a layout-shifting workspace bar", () => {
    const markup = renderWorkspaceSurface("launch", onlineApiState, demoM1Workspace, undefined, 0, {
      workspaceLoading: true
    });

    expect(markup).toContain('class="workspace-loading-indicator"');
    expect(markup).toContain("Обновляем данные");
    expect(markup).not.toContain("workspace-loading-bar");
    expect(markup).not.toContain("Списки и детали подгружаются");
  });

  it("renders selected test case and defect URL targets as scoped detail content", () => {
    const caseMarkup = renderWorkspaceSurface(
      "case",
      onlineApiState,
      demoM1Workspace,
      "AUTH-483420",
      0,
      { testCaseRouteId: "PAY-1042", testCaseRouteTab: "defects" }
    );
    const defectMarkup = renderWorkspaceSurface(
      "defects",
      onlineApiState,
      demoM1Workspace,
      "AUTH-483420",
      0,
      { defectRouteId: "PAY-337" }
    );
    const caseText = visibleText(caseMarkup);
    const defectText = visibleText(defectMarkup);

    expect(caseText).toContain("Создание заказа с сохраненной картой");
    expect(caseText).toContain("PAY-337");
    expect(caseMarkup).toContain('aria-current="page"');
    expect(defectText).toContain("PAY-337");
    expect(defectMarkup).toContain('aria-pressed="true"');
    expect(caseText + defectText).not.toContain("WIP");
  });

  it("keeps ready Test cases surface free of visible WIP controls", () => {
    const markup = renderSurface("case", onlineApiState);
    const wipButtons = buttonsContainingText(markup, "WIP");

    expect(wipButtons).toEqual([]);
    expect(visibleText(markup)).not.toContain("WIP");
  });

  it("keeps shell navigation explicit: ready routes are open and hidden routes stay absent", () => {
    const markup = renderSurface("launch", onlineApiState);
    const visibleReadyModes = readyWorkspaceModes.filter((mode) => mode !== "jobs");

    for (const mode of visibleReadyModes) {
      expect(markup, `${mode} nav should be clickable`).toContain(`>${modeLabelsForTest[mode]}<`);
    }
    expect(markup).not.toContain("<span>Задачи</span>");
    expect(getModeFromHash("#jobs")).toBe("launch");
    expect(getRouteFromHash("#operations/server")).toEqual({
      mode: "operations",
      operationsTab: "server"
    });
    expect(getRouteFromHash("#analytics/stability")).toEqual({
      mode: "analytics",
      analyticsTab: "stability"
    });
    expect(markup).not.toContain("WIP");
  });

  it("renders every ready route with relevant nonblank content in demo, loading, error, and offline states", () => {
    for (const [stateName, apiState] of Object.entries(apiStates)) {
      for (const mode of readyWorkspaceModes) {
        const markup = renderSurface(mode, apiState);
        const text = visibleText(markup);

        expect(text, `${mode} should be nonblank in ${stateName}`).toContain("TestHistory");
        expect(text, `${mode} should include its route label in ${stateName}`).toContain(
          mode === "case" ? "Тест-кейсы" : mode === "launch" ? "Запуски" : modeLabelsForTest[mode]
        );
        expect(text.toLowerCase(), `${mode} should not expose placeholder copy`).not.toContain(
          "placeholder"
        );
        if (!(
          mode === "launch" ||
          mode === "projects" ||
          mode === "case" ||
          mode === "defects" ||
          mode === "dashboard" ||
          mode === "analytics" ||
          mode === "settings" ||
          mode === "runs" ||
          mode === "operations" ||
          mode === "automation"
        )) {
          expect(text, `${mode} should expose ${stateName} state copy`).toContain(
            expectedStateCopy[stateName]
          );
        }
        expect(text, `${mode} should not render the generic WIP page`).not.toContain(
          "intentionally disabled in navigation"
        );
      }
    }
  });

  it("renders live project identity, selected state and search without demo metrics", () => {
    const apiProjects = [
      { id: "project-1", key: "WS", name: "Web Sandbox" },
      { id: "project-2", key: "MOBILE", name: "Mobile QA" }
    ];
    const markup = renderToStaticMarkup(
      <ProjectsReferenceScreen
        onSelectProject={() => undefined}
        projects={apiProjects}
        selectedProjectId="project-1"
        status="ready"
      />
    );
    const text = visibleText(markup);

    expect(text).toContain("Проекты");
    expect(text).toContain("Поиск проектов");
    expect(text).toContain("Web Sandbox");
    expect(text).toContain("Mobile QA");
    expect(text).toContain("project-1");
    expect(text).toContain("Выбран");
    expect(text).not.toContain("Участники");
    expect(filterProjects(apiProjects, "web").map((project) => project.name)).toEqual([
      "Web Sandbox"
    ]);
    expect(filterProjects(apiProjects, "mobile").map((project) => project.name)).toEqual([
      "Mobile QA"
    ]);
    expect(filterProjects(apiProjects, "project-2").map((project) => project.name)).toEqual([
      "Mobile QA"
    ]);
    expect(text).not.toContain("100%");
    expect(text).not.toContain("WIP");
    expect(text).not.toContain("Runtime model");
    expect(text).not.toContain("Ingestion and processing pipeline");
    expect(text).not.toContain("Прием архивов");
    expect(text).not.toContain("Project list placeholder");
  });

  it("keeps the project switcher available when the current project denies access", () => {
    const markup = renderSurface("projects", m5DeniedApiState);
    const text = visibleText(markup);

    expect(text).toContain("Проекты");
    expect(text).toContain("Пока нет доступных проектов");
    expect(text).not.toContain("Доступ закрыт");
  });

  it("does not show the previous project's results while the next project loads", () => {
    const markup = renderWorkspaceSurface(
      "launch",
      onlineApiState,
      { ...demoM1Workspace, projectId: "old-project" },
      demoM1Workspace.results[0]!.id,
      0,
      {
        projectSelection: {
          projects: [{ id: "new-project", key: "NEW", name: "New project" }],
          selectedProjectId: "new-project",
          status: "ready"
        }
      }
    );

    expect(markup).not.toContain("PR-1289 Checkout Regression");
    expect(markup).not.toContain(demoM1Workspace.results[0]!.name);
  });

  it("renders project routes as a Russian denied shell without leaking scoped auth details", () => {
    const forbiddenValues = [
      ...(m5DeniedPermissionDeniedError.requiredScopes ?? []),
      ...(m5DeniedPermissionDeniedError.requiredRoles ?? []),
      ...(m5DeniedPermissionDeniedError.requiredPermissions ?? []),
      m5DeniedPermissionDeniedError.projectId,
      m5DeniedPermissionDeniedError.resource?.id,
      m5DeniedPermissionDeniedError.traceId,
      "PR-1289 Checkout Regression",
      "Авторизация по логину и паролю",
      "super-secret"
    ].filter((value): value is string => typeof value === "string");

    for (const mode of readyWorkspaceModes) {
      if (mode === "projects") {
        continue;
      }
      const markup = renderSurface(mode, m5DeniedApiState);
      const text = visibleText(markup);

      expect(text, `${mode} should not render the denied contract shape`).not.toContain(
        "PermissionDeniedError"
      );
      expect(text, `${mode} should show denied shell title`).toContain("Доступ закрыт");
      expect(text, `${mode} should identify the requested section`).toContain(
        modeLabelsForTest[mode]
      );
      expect(text, `${mode} should include project denied content`).toContain(
        "Доступ к проекту закрыт"
      );
      expect(text, `${mode} should include launch denied content`).toContain("Запуски скрыты");
      expect(text, `${mode} should include artifact denied content`).toContain("Вложения закрыты");
      expect(text, `${mode} should not include removed analytics denied content`).not.toContain(
        "Аналитика закрыта"
      );
      expect(text, `${mode} should include mutation disabled content`).toContain(
        "Изменения отключены"
      );
      expect(text, `${mode} should mark denied sections ready`).toContain("Готово");

      for (const forbidden of forbiddenValues) {
        expect(markup, `${mode} should not leak ${forbidden}`).not.toContain(forbidden);
        expect(text, `${mode} should not visibly leak ${forbidden}`).not.toContain(forbidden);
      }

      for (const label of [
        "Запросить доступ",
        "Открыть запуск",
        "Скачать вложение",
        "Сохранить изменение"
      ]) {
        const button = buttonContaining(markup, label);
        expect(text, `${mode} ${label} read-only action should be visible`).toContain(label);
        expect(markup, `${mode} ${label} action should be styled as read-only`).toContain(
          "denied-readonly-action"
        );
        expect(button, `${mode} ${label} should not be a fake disabled action`).toBeUndefined();
      }
      expect(text, `${mode} denied shell should not expose unfinished markers`).not.toContain(
        "WIP"
      );
    }
  });

  it("redacts PermissionDeniedError UI model fields before rendering", () => {
    const model = getDeniedUiModel({
      ...m5DeniedPermissionDeniedError,
      message: "Missing projects:read scope for bearer token"
    });
    const serialized = JSON.stringify(model);

    expect(model.shape).toBe("PermissionDeniedError");
    expect(model.message).toBe("Доступ к проекту закрыт");
    expect(serialized).not.toContain("projects:read");
    expect(serialized).not.toContain("bearer");
    expect(serialized).not.toContain("project-internal-7421");
    expect(serialized).not.toContain("launch-internal-8421");
    expect(serialized).not.toContain("trace-internal-9421");
  });

  it("keeps the catalog open when the workspace has a selection but the route has no case ID", () => {
    const markup = renderWorkspaceSurface("case", onlineApiState, {
      ...demoM1Workspace,
      selectedTestCaseDetail: demoM1Workspace.results[0]!
    });
    expect(visibleText(markup)).toContain("Тест-кейсы");
    expect(markup).toContain('aria-label="Основная навигация"');
    expect(markup).toContain("case-list-page");
    expect(markup).toContain("thql-search");
    expect(markup).toContain('aria-label="THQL поиск тест-кейсов"');
    expect(markup).toContain("Проблемные");
    expect(markup).toContain("Фильтры");
    expect(markup).toContain("tc-detail-reference-row-main");
    expect(markup).not.toContain("tc-detail-reference-details");
    expect(markup).not.toContain("tc-detail-reference-tabs");
    expect(markup).not.toContain("case-page-back");
    expect(markup).not.toContain("app-shell--case-detail");
  });

  it("opens a full case page with a way back and no catalog or global menu", () => {
    const markup = renderCasePage();
    const text = visibleText(markup);
    expect(markup).toContain("app-shell--case-detail");
    expect(markup).toContain("case-detail-page");
    expect(markup).toContain("tc-detail-reference-details");
    expect(buttonContaining(markup, 'aria-label="К списку тест-кейсов"')).toContain(
      "case-page-back"
    );
    expect(markup).not.toContain('aria-label="Основная навигация"');
    expect(markup).not.toContain("mobile-shell-menu-button");
    expect(markup).not.toContain("tc-detail-reference-list-panel");
    expect(markup).not.toContain("tc-detail-reference-row-main");
    expect(markup).not.toContain("tc-detail-reference-splitter");
    expect(markup).not.toContain("thql-search");
    expect(text).toContain("Обзор");
    expect(text).toContain("История результатов");
    expect(text).toContain("Сценарий из тестового результата");
    expect(text).toContain("Описание");
    expect(text).toContain("Длительность");
  });

  it("offers a route back from an unavailable case instead of opening the first item", () => {
    const markup = renderCasePage("not-in-this-project");
    expect(markup).toContain('aria-label="К списку тест-кейсов"');
    expect(markup).toContain("Тест-кейс недоступен");
    expect(markup).not.toContain("tc-detail-reference-row-main");
    expect(markup).not.toContain("tc-detail-reference-tabs");
    expect(markup).not.toContain('aria-label="Основная навигация"');
  });

  it("keeps both case pages free of internal controls and implementation labels", () => {
    const text = visibleText(renderSurface("case", onlineApiState) + renderCasePage());
    expect(text).not.toContain("BASE_CHECK_IMAGE_...");
    expect(text).not.toContain("Не замьючены");
    expect(text).not.toContain("Ожидаемая длительность");
    expect(text).not.toContain("История идентичности");
    expect(text).not.toContain("Сравнение истории");
    for (const forbiddenLabel of [
      "All test cases",
      "Search test cases",
      "Expected result",
      "Display",
      "Import",
      "Bulk edit",
      "Identity history",
      "History compare",
      "Permission audit",
      "Invariant state",
      "Refresh compare",
      "Next compare page",
      "Raw metadata"
    ]) {
      expect(text, `Test cases should not expose English label ${forbiddenLabel}`).not.toContain(
        forbiddenLabel
      );
    }
    expect(text).not.toContain("Runtime model");
    expect(text).not.toContain("Launch lifecycle");
    expect(text).not.toContain("Ingestion and processing pipeline");
    expect(text).not.toContain("Queue and workers");
    expect(text).not.toContain("Telemetry WIP");
    expect(text).not.toContain("Прием архивов");
    expect(text).not.toContain("archive.unpack");
  });

  it("renders selected test-case detail as Russian ready tabs", () => {
    const markup = renderCasePage();
    const text = visibleText(markup);
    const tabsMarkup =
      markup.match(/<nav class="tc-detail-reference-tabs screen-tabs"[\s\S]*?<\/nav>/)?.[0] ?? "";

    for (const label of [
      "Обзор",
      "История результатов",
      "Перезапуски",
      "Изменения",
      "Вложения",
      "Дефекты"
    ]) {
      expect(text).toContain(label);
      const button = buttonContaining(tabsMarkup, label);
      expect(button, `${label} tab should be visible`).toBeDefined();
      expect(
        button,
        `${label} tab should be clickable because it has scoped content`
      ).not.toContain("disabled");
      expect(button, `${label} tab should not be a fake WIP tab`).not.toContain("WIP");
    }

    const quarantineButton = buttonContaining(tabsMarkup, "Карантин");
    expect(quarantineButton, "quarantine tab should stay visible").toBeDefined();
    expect(quarantineButton, "quarantine tab should be disabled without quarantine").toContain(
      "disabled"
    );
    expect(quarantineButton, "quarantine tab should not show a zero counter").not.toContain(
      "<span>0</span>"
    );
    expect(allButtons(tabsMarkup).at(-1), "quarantine tab should be last").toBe(quarantineButton);
  });

  it("keeps quarantine tabs last with a single counter only for quarantined tests", () => {
    const caseMarkup = renderCasePage("PAY-1042", "quarantine");
    const caseTabsMarkup =
      caseMarkup.match(/<nav class="tc-detail-reference-tabs screen-tabs"[\s\S]*?<\/nav>/)?.[0] ??
      "";
    const caseQuarantineButton = buttonContaining(caseTabsMarkup, "Карантин");

    expect(caseQuarantineButton).toBeDefined();
    expect(caseQuarantineButton).not.toContain("disabled");
    expect(caseQuarantineButton).toContain('<span class="typography-role-meta">1</span>');
    expect(allButtons(caseTabsMarkup).at(-1)).toBe(caseQuarantineButton);

    const launchMarkup = renderWorkspaceSurface(
      "launch",
      onlineApiState,
      demoM1Workspace,
      "PAY-1042",
      1,
      { launchRouteResultTab: "quarantine" }
    );
    const launchTabsMarkup =
      launchMarkup.match(
        /<nav class="launches-reference-result-tabs screen-tabs"[\s\S]*?<\/nav>/
      )?.[0] ?? "";
    const launchQuarantineButton = buttonContaining(launchTabsMarkup, "Карантин");

    expect(launchQuarantineButton).toBeDefined();
    expect(launchQuarantineButton).not.toContain("disabled");
    expect(launchQuarantineButton).toContain('<span class="typography-role-meta">1</span>');
    expect(allButtons(launchTabsMarkup).at(-1)).toBe(launchQuarantineButton);
  });

  it("renders only the selected test-case tab content", () => {
    const base = demoM1Workspace.results[0]!;
    const workspace = {
      ...demoM1Workspace,
      results: [
        {
          ...base,
          expectedResult: "Виден профиль пользователя",
          manualSteps: [{ action: "Проверить меню", expected: "Открыто" }]
        },
        ...demoM1Workspace.results.slice(1)
      ]
    };
    const overviewText = visibleText(renderSelectedCaseTab("overview", onlineApiState, workspace));
    const history = renderSelectedCaseTab("history", onlineApiState, workspace);
    const historyText = visibleText(history);
    const retriesText = visibleText(renderSelectedCaseTab("retries", onlineApiState, workspace));
    const attachments = renderSelectedCaseTab("attachments", onlineApiState, workspace);
    const quarantineText = visibleText(
      renderSelectedCaseTab("quarantine", onlineApiState, workspace, "PAY-1042")
    );
    const defectsText = visibleText(renderSelectedCaseTab("defects", onlineApiState, workspace));
    const changelogText = visibleText(
      renderSelectedCaseTab("changelog", onlineApiState, workspace)
    );

    expect(overviewText).toContain("Описание");
    expect(overviewText).toContain("Ожидаемый результат");
    expect(overviewText).toContain("Виден профиль пользователя");
    expect(overviewText).toContain("Шаги тест-кейса");
    expect(overviewText).toContain("Проверить меню");
    expect(overviewText).toContain("Сценарий из тестового результата");
    expect(overviewText).toContain("Открыть браузер");

    expect(historyText).toContain("История идентичности");
    expect(historyText).toContain("Сравнение истории");
    expect(history).toContain(
      '<details class="case-history-evidence"><summary>Сравнение истории</summary>'
    );
    expect(historyText).not.toContain("Ожидаемый результат");
    expect(historyText).not.toContain("Сценарий");
    expect(historyText).not.toContain("Проверить меню");
    expect(historyText).not.toContain("Попытки последнего запуска");
    expect(historyText).not.toMatch(
      /read.model|summaries|границу worker|in-memory-history-compare-permission-audit-wip/i
    );

    expect(retriesText).toContain("Попытки последнего запуска");
    expect(retriesText).toContain("Попытка 1");
    expect(retriesText).toContain("Попытка 2 · итоговый результат");
    expect(retriesText).not.toContain("Ожидаемый результат");
    expect(retriesText).not.toContain("История изменений");
    expect(visibleText(attachments)).toContain("Вложения последнего запуска АТ");
    expect(attachments).toContain('aria-label="Открыть вложение screenshot-after-submit.png"');
    expect(attachments).toContain('aria-label="Скачать вложение screenshot-after-submit.png"');
    expect(attachments).not.toContain("Удалить вложение");
    expect(quarantineText).toContain("Последний результат в карантине");
    expect(quarantineText).toContain("Known provider sandbox outage");
    expect(quarantineText).toContain("Сломан");
    expect(defectsText).toContain("Дефекты и задачи из баг-трекера");
    expect(defectsText).toContain("AUTH-912");
    expect(defectsText).toContain("Задача из баг-трекера");
    expect(changelogText).toContain("История изменений");
    expect(changelogText).toContain("Загружаем версии");
    expect(changelogText).not.toContain("Запуск #1285");
    expect(changelogText).not.toContain("Попытка 1");

    for (const text of [
      overviewText,
      retriesText,
      visibleText(attachments),
      quarantineText,
      defectsText,
      changelogText
    ]) {
      expect(text).not.toContain("История идентичности");
      expect(text).not.toContain("Сравнение истории");
      expect(text).not.toContain("WIP");
      expect(text).not.toContain("в работе");
    }
  });

  it("keeps identity correction details in the selected case history only", () => {
    const catalogText = visibleText(renderSurface("case", onlineApiState));
    const text = visibleText(renderCasePage());
    const historyText = visibleText(renderSelectedCaseTab("history"));

    expect(catalogText).toContain("Тест-кейсы");
    expect(catalogText).not.toContain("История идентичности");
    expect(catalogText).not.toContain("Сравнение истории");
    expect(text).toContain("Обзор");
    expect(text).toContain("История результатов");
    expect(text).not.toContain("История идентичности");
    expect(text).not.toContain("Сравнение истории");
    expect(historyText).toContain("Уверенность 98%");
    expect(historyText).toContain("web.auth.SignInTest#authenticate:username-password");
    expect(historyText).toContain("Automation rename matched the existing AllureID");
    expect(historyText).toContain("identity-correction-worker");
    expect(renderSelectedCaseTab("history")).toContain('aria-label="Состояние идентичности"');
  });

  it("renders each selected identity audit state without adding active case-only controls", () => {
    const expectedById = new Map([
      ["AUTH-483420", "Идентичность исправлена"],
      ["AUTH-483421", "История разделена"],
      ["PAY-1042", "История объединена"],
      ["CAT-228", "Сомнительное совпадение"]
    ]);

    for (const [selectedId, expectedState] of expectedById) {
      const markup = renderSelectedCaseTab("history", onlineApiState, demoM1Workspace, selectedId);
      const text = visibleText(markup);
      const identitySection = markup.match(
        /<section class="detail-section identity-history">[\s\S]*?<\/section>/
      )?.[0];

      expect(text, selectedId).toContain(expectedState);
      expect(text, selectedId).toContain("Идентификатор истории");
      expect(text, selectedId).toContain("Канонический кейс");
      expect(text, selectedId).toContain("Изменено");
      expect(text, selectedId).toContain("Автор");
      expect(identitySection, selectedId).toBeDefined();
      expect(identitySection, selectedId).not.toContain("<button");
    }
  });

  it("renders selected-case history compare as paged M2-E data with read-only evidence actions", () => {
    const markup = renderSelectedCaseTab("history");
    const text = visibleText(markup);

    expect(text).toContain("Сравнение истории");
    expect(text).toContain("Показана страница сравнения выбранного тест-кейса");
    expect(text).toContain("Предыдущий Nightly Auth Smoke");
    expect(text).toContain("Текущий PR-1289 Checkout Regression");
    expect(text).toContain("Изменился статус");
    expect(text).toContain("Изменились метки");
    expect(text).toContain("Изменился исполнитель");
    expect(text).toContain("Изменились ветка и сборка");
    expect(text).toContain("Изменилась сигнатура дефекта");
    expect(text).toContain("Изменилась длительность");
    expect(text).toContain("Автор сравнения history-compare-api");
    expect(text).toContain("Проект My project");
    expect(text).toContain("Права доступа Чтение разрешено с редакцией");
    expect(text).toContain("Редакция Редакция применена: labels.securityTier");
    expect(text).toContain("Аудит прав");
    expect(text).toContain("Аудит готов");
    expect(text).toContain("Автор аудита history-compare-api");
    expect(text).toContain("Проект аудита My project");
    expect(text).toContain("События аудита 12");
    expect(text).toContain("Принято 10");
    expect(text).toContain("Запрещено 0");
    expect(text).toContain("Частично 2");
    expect(text).toContain("Дубликаты 1");
    expect(text).toContain("Игнорировано 0");
    expect(text).toContain("Дайджест проекции hcmp-projection-digest-auth-001");
    expect(text).toContain("Дайджест источника sha256:raw-history-auth-digest-001");
    expect(text).toContain("Раскрытие источника Чувствительные исходные данные скрыты");
    expect(text).toContain("Причина доступа [redacted]");
    expect(text).toContain("Инварианты аудита прав");
    expect(text).toContain("Инварианты готовы");
    expect(text).toContain("Детерминированность пройдено");
    expect(text).toContain("Пересчет пройдено");
    expect(text).toContain("Область проекта пройдено");
    expect(text).toContain("Область автора пройдено");
    expect(text).toContain("Уникальность событий пройдено");
    expect(text).toContain("Исходные данные сохранены пройдено");
    expect(text).toContain("Редакция пройдено");
    expect(text).toContain("Без мутаций пройдено");
    expect(text).toContain("Дайджест проекции sha256:hcmp-invariant-auth-001");
    expect(text).toContain("Дайджест пересчета sha256:hcmp-invariant-auth-001");
    expect(text).toContain("4 исходных элементов сохранено, 2 дайджеста, исходные данные скрыты");
    expect(text).toContain("События инвариантов");
    expect(text).toContain("1-2 из 2 событий");
    expect(text).toContain("исходные данные сравнения скрыты");
    expect(text).toContain("Изменения 1-6 из 8");
    expect(text).toContain("Сравнение истории готово");
    expect(markup).toContain('aria-label="Сравнение истории выбранного тест-кейса"');
    expect(markup).toContain('aria-label="Права на сравнение истории"');
    expect(markup).toContain('aria-label="Аудит прав на сравнение истории"');
    expect(markup).toContain('aria-label="Инварианты аудита прав на сравнение истории"');
    expect(markup).toContain("Сравнение только для чтения");
    expect(markup).toContain("Есть следующая страница сравнения");

    for (const label of [
      "Сравнение только для чтения",
      "Есть следующая страница сравнения",
      "Инварианты только для чтения",
      "Пересчет сверяется дайджестом",
      "Аудит открыт на странице"
    ]) {
      const button = buttonContaining(markup, label);
      expect(markup, `${label} read-only status should be visible`).toContain(label);
      expect(button, `${label} should not be a fake disabled action`).toBeUndefined();
    }
    expect(text).not.toContain("WIP");
  });
});
