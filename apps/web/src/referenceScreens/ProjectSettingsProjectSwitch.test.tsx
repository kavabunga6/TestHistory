// @vitest-environment jsdom

import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { loadPersonalTokens } from "../auth.js";
import {
  loadProjectSettingsFromApi,
  saveProjectAccessSettings,
  type ProjectSettings
} from "../projectSettings.js";
import { demoProjectSettings } from "../testSupport/projectSettingsDemo.js";
import { ProjectSettingsReferenceScreen } from "./ProjectSettingsReferenceScreen.js";
import { UserFacingRequestError } from "../userFacingErrors.js";

vi.mock("../auth.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../auth.js")>();
  return { ...actual, loadPersonalTokens: vi.fn() };
});
vi.mock("../projectSettings.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../projectSettings.js")>();
  return { ...actual, loadProjectSettingsFromApi: vi.fn(), saveProjectAccessSettings: vi.fn() };
});
vi.mock("./ProjectSettingsEnterpriseAccess.js", () => ({
  EnterpriseAccessPanel: ({ projectId }: { projectId: string }) => (
    <div data-testid="enterprise-project">{projectId}</div>
  )
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  window.localStorage.setItem("testhistory.userRole", "admin");
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  vi.mocked(loadPersonalTokens).mockResolvedValue([]);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.mocked(loadProjectSettingsFromApi).mockReset();
  vi.mocked(saveProjectAccessSettings).mockReset();
  vi.mocked(loadPersonalTokens).mockReset();
  window.localStorage.removeItem("testhistory.userRole");
});

it("hides the previous project's settings and access panel until the new project loads", async () => {
  const projectB = deferred<ProjectSettings>();
  vi.mocked(loadProjectSettingsFromApi).mockImplementation((projectId) =>
    projectId === "project-b"
      ? projectB.promise
      : Promise.resolve(settingsFor("project-a", "Project Alpha"))
  );

  await act(async () =>
    root.render(<ProjectSettingsReferenceScreen projectId="project-a" routeTab="access" />)
  );
  expect(container.textContent).toContain("Project Alpha");
  expect(container.querySelector("[data-testid='enterprise-project']")?.textContent).toBe(
    "project-a"
  );

  await act(async () =>
    root.render(<ProjectSettingsReferenceScreen projectId="project-b" routeTab="access" />)
  );
  expect(container.textContent).toContain("Загружаем настройки выбранного проекта");
  expect(container.textContent).not.toContain("Project Alpha");
  expect(container.querySelector(".project-settings__tabs")).toBeNull();
  expect(container.querySelector("[data-testid='enterprise-project']")).toBeNull();

  await act(async () => projectB.resolve(settingsFor("project-b", "Project Beta")));
  expect(container.textContent).toContain("Project Beta");
  expect(container.textContent).not.toContain("Project Alpha");
  expect(container.querySelector("[data-testid='enterprise-project']")?.textContent).toBe(
    "project-b"
  );
});

it("lets the user retry a failed settings load for the selected project", async () => {
  vi.mocked(loadProjectSettingsFromApi)
    .mockRejectedValueOnce(
      new Error("/api/v1/projects/project-b/settings/access returned 503: internal exception")
    )
    .mockResolvedValue(settingsFor("project-b", "Project Beta"));

  await act(async () =>
    root.render(<ProjectSettingsReferenceScreen projectId="project-b" routeTab="access" />)
  );
  expect(container.textContent).toContain("Настройки недоступны");
  expect(container.textContent).toContain("Не удалось получить настройки проекта");
  expect(container.textContent).not.toContain("/api/v1/projects/");
  expect(container.textContent).not.toContain("503");
  expect(container.textContent).not.toContain("internal exception");
  expect(container.textContent).not.toContain("Web Sandbox");

  const retry = Array.from(container.querySelectorAll<HTMLButtonElement>("button")).find((button) =>
    button.textContent?.includes("Повторить загрузку")
  );
  expect(retry).toBeDefined();
  await act(async () => retry?.click());

  expect(loadProjectSettingsFromApi).toHaveBeenCalledTimes(2);
  expect(container.textContent).toContain("Project Beta");
  expect(container.textContent).not.toContain("Не удалось выполнить запрос");
});

it("keeps the no-project guidance without rendering arbitrary exception details", async () => {
  vi.mocked(loadProjectSettingsFromApi).mockRejectedValue(
    new Error("Нет доступных проектов. Сначала создайте проект. /api/v1/internal returned 500")
  );

  await act(async () => root.render(<ProjectSettingsReferenceScreen routeTab="access" />));

  expect(container.textContent).toContain("Нет доступных проектов. Сначала создайте проект.");
  expect(container.textContent).not.toContain("/api/v1/internal");
  expect(container.textContent).not.toContain("500");
});

it("keeps the active token summary in sync with expired and revoked rows", async () => {
  const settings = settingsFor("project-b", "Project Beta");
  const token = { ...demoProjectSettings.apiTokens[0]!, expiresAt: "2099-12-01T00:00:00Z" };
  vi.mocked(loadProjectSettingsFromApi).mockResolvedValue({
    ...settings,
    apiTokens: [
      token,
      { ...token, id: "expired", expiresAt: "2001-12-01T00:00:00Z" },
      { ...token, id: "revoked", status: "revoked" }
    ]
  });
  await act(async () =>
    root.render(<ProjectSettingsReferenceScreen projectId="project-b" routeTab="tokens" />)
  );
  expect(container.querySelector(".project-settings__api-status--ready")).not.toBeNull();
  expect(container.querySelector(".project-settings__summary")?.textContent).toContain("1Токены");
  expect(container.querySelector('[aria-label="API токены проекта"]')?.textContent).toContain(
    "Истёк"
  );
  expect(container.querySelector("nav [aria-current=page]")?.textContent).toContain("API токены");
});

it("enables saving visibility only after the user changes a policy", async () => {
  vi.mocked(loadProjectSettingsFromApi).mockResolvedValue(settingsFor("project-b", "Project Beta"));
  await act(async () =>
    root.render(<ProjectSettingsReferenceScreen projectId="project-b" routeTab="visibility" />)
  );

  const save = Array.from(container.querySelectorAll<HTMLButtonElement>("button")).find(
    (button) => button.textContent?.trim() === "Сохранить"
  );
  const visibility = container.querySelector<HTMLSelectElement>(
    ".project-settings__form-row select"
  );
  expect(save?.disabled).toBe(true);
  expect(visibility).not.toBeNull();
  const policyControls = container.querySelectorAll(".project-settings__policy select[aria-label]");
  expect(policyControls.length).toBe(demoProjectSettings.visibilityPolicies.length);

  await act(async () => {
    if (visibility !== null) {
      visibility.value = visibility.value === "internal" ? "private" : "internal";
      visibility.dispatchEvent(new Event("change", { bubbles: true }));
    }
  });
  expect(save?.disabled).toBe(false);
});

it("aborts pending reads and ignores an earlier project even when the transport resolves it late", async () => {
  const first = deferred<ProjectSettings>();
  vi.mocked(loadProjectSettingsFromApi)
    .mockReturnValueOnce(first.promise)
    .mockResolvedValueOnce(settingsFor("project-b", "Project Beta"));
  await act(async () => root.render(<ProjectSettingsReferenceScreen projectId="project-a" />));
  const signal = vi.mocked(loadProjectSettingsFromApi).mock.calls[0]?.[1];
  await act(async () => root.render(<ProjectSettingsReferenceScreen projectId="project-b" />));
  expect(signal?.aborted).toBe(true);
  await act(async () => first.resolve(settingsFor("project-a", "Project Alpha")));
  expect(container.textContent).toContain("Project Beta");
  expect(container.textContent).not.toContain("Project Alpha");
});

it("sends a single section change and requests a fresh snapshot after a conflict", async () => {
  const previous = {
    ...settingsFor("project-b", "Project Beta"),
    sectionVersions: { visibility: 2 }
  };
  vi.mocked(loadProjectSettingsFromApi)
    .mockResolvedValueOnce(previous)
    .mockResolvedValueOnce({
      ...previous,
      project: { ...previous.project, visibility: "public-demo" },
      sectionVersions: { visibility: 3 }
    });
  vi.mocked(saveProjectAccessSettings).mockRejectedValueOnce(
    new UserFacingRequestError("http", 409)
  );
  await act(async () =>
    root.render(<ProjectSettingsReferenceScreen projectId="project-b" routeTab="visibility" />)
  );
  const visibility = container.querySelector<HTMLSelectElement>(
    ".project-settings__form-row select"
  )!;
  await act(async () => {
    visibility.value = "internal";
    visibility.dispatchEvent(new Event("change", { bubbles: true }));
  });
  const buttons = () => Array.from(container.querySelectorAll("button"));
  const save = buttons().find((button) => button.textContent?.trim() === "Сохранить")!;
  await act(async () => {
    save.click();
    save.click();
  });
  expect(saveProjectAccessSettings).toHaveBeenCalledTimes(1);
  expect(saveProjectAccessSettings).toHaveBeenCalledWith(previous, {
    section: "visibility",
    visibility: "internal",
    visibilityPolicies: previous.visibilityPolicies
  });
  expect(container.querySelector('[role="alert"]')?.textContent).toContain(
    "Этот раздел уже изменён"
  );
  await act(async () =>
    buttons()
      .find((button) => button.textContent?.includes("Повторить загрузку"))!
      .click()
  );
  expect(
    container.querySelector<HTMLSelectElement>(".project-settings__form-row select")?.value
  ).toBe("public-demo");
  expect(saveProjectAccessSettings).toHaveBeenCalledTimes(1);
});

function settingsFor(id: string, name: string): ProjectSettings {
  return { ...demoProjectSettings, project: { ...demoProjectSettings.project, id, name } };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((complete) => {
    resolve = complete;
  });
  return { promise, resolve };
}
