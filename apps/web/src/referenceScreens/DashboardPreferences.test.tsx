// @vitest-environment jsdom

import type {
  DashboardPreferences,
  DashboardPreferencesUpdate,
  DashboardWidgetSettings
} from "@testhistory/contracts";
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { storeSessionToken } from "../auth.js";
import { dashboardWidgetStorageKey, defaultDashboardWidgets } from "./DashboardReferenceModel.js";
import { DashboardReferenceScreen } from "./DashboardReferenceScreen.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const scope = "user-1:project-1";
const legacySettings = "testhistory.dashboard.settings.v1:" + JSON.stringify(["project-1", scope]);
const legacyWidgets = dashboardWidgetStorageKey + ":" + encodeURIComponent(scope);
const chart: DashboardWidgetSettings = {
  title: "Скорость входа",
  thql: 'name ~= "Вход"',
  options: { window: "5", metric: "duration" },
  columns: []
};
const personal = {
  ...defaultDashboardWidgets[0]!,
  id: "personal-1",
  metric: "Доля успешных",
  title: "Успешность API"
};
const blank: DashboardPreferencesUpdate = { revision: 0, settings: {}, widgets: null };
const saveBuiltIn = ".board-edit .dashboard-reference-primary-button";
const savePersonal = ".dashboard-reference-composer button[type=submit]";
const chartSettings = ".quality-chart .board-widget-settings";
const sampleLaunch = {
  id: "launch-1",
  projectId: "project-1",
  name: "Nightly",
  status: "closed",
  counters: { failed: 0, broken: 0, passed: 1, skipped: 0, unknown: 0 }
};

function aggregate(body: string) {
  const { widgets } = JSON.parse(body) as { widgets: Array<{ id: string }> };
  return Response.json({
    kind: "launch-dashboard-aggregate",
    launchId: sampleLaunch.id,
    projectId: sampleLaunch.projectId,
    totalResults: 1,
    widgets: widgets.map(({ id }) => ({
      id,
      status: "ready",
      filteredCount: 1,
      passedCount: 1,
      passRate: 100,
      averageDurationMs: 120,
      averageDuration: "120ms",
      retryCount: null,
      metricKind: "count",
      value: "1",
      groupCount: 0,
      groupsTruncated: false,
      groups: [],
      tableRows: []
    }))
  });
}

function createServer() {
  const records = new Map<string, DashboardPreferencesUpdate>();
  const writes: DashboardPreferencesUpdate[] = [];
  const reads: string[] = [];
  const filters: string[] = [];
  const intercept = vi.fn<(method: string) => Response | undefined | Promise<Response>>();
  vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
    const path = String(url).split("?")[0]!;
    if (path === "/api/v1/analytics/run") {
      const { query } = JSON.parse(String(init?.body));
      if (query.thql) filters.push(query.thql);
      return Response.json({ result: { series: [], metrics: { count: 0 } } });
    }
    if (path === "/api/v1/projects/project-1/launches") return Response.json([sampleLaunch]);
    if (path === "/api/v1/launches/launch-1/dashboard/aggregate")
      return aggregate(String(init?.body));

    const projectId = /^\/api\/v1\/projects\/([^/]+)\/dashboard-preferences$/.exec(path)?.[1];
    if (!projectId) throw new Error("Unexpected request " + path);
    const auth = new Headers(init?.headers).get("authorization") ?? "";
    const userId = /^Bearer session-(user-\d+)$/.exec(auth)?.[1];
    if (!userId) return new Response(null, { status: 401 });
    const key = userId + ":" + projectId;
    const record = records.get(key) ?? blank;
    const method = init?.method ?? "GET";
    if (method === "GET") {
      reads.push(key);
      return intercept(method) ?? Response.json({ projectId, userId, ...record });
    }
    if (method !== "PUT") throw new Error("Unexpected method " + method);
    const update = JSON.parse(String(init?.body)) as DashboardPreferencesUpdate;
    writes.push(update);
    const error = intercept(method);
    if (error) return error;
    if (update.revision !== record.revision) return new Response(null, { status: 409 });
    const next = { ...update, revision: record.revision + 1 };
    records.set(key, next);
    return Response.json({ projectId, userId, ...next });
  });
  return { records, reads, writes, filters, intercept };
}

const screens: Array<{ root: Root; host: HTMLDivElement }> = [];
function device() {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  screens.push({ root, host });
  async function show(
    tab: "quality" | "widgets" = "quality",
    currentUserId = "user-1",
    projectId = "project-1"
  ) {
    storeSessionToken("session-" + currentUserId);
    await act(async () =>
      root.render(
        <DashboardReferenceScreen
          tab={tab}
          projectId={projectId}
          currentUserId={currentUserId}
          storageScope={currentUserId + ":" + projectId}
        />
      )
    );
  }
  async function click(selector: string) {
    const button = host.querySelector<HTMLButtonElement>(selector);
    expect(button, selector).not.toBeNull();
    await act(async () => button!.click());
  }
  function edit(selector: string, value: string) {
    const field = host.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(
      selector
    )!;
    act(() => {
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), "value")!.set!.call(
        field,
        value
      );
      field.dispatchEvent(
        new Event(field instanceof HTMLSelectElement ? "change" : "input", { bubbles: true })
      );
    });
  }
  async function rename(title: string, trigger = chartSettings) {
    await click(trigger);
    edit(".board-edit [data-dialog-initial-focus]", title);
    await click(saveBuiltIn);
  }
  return { host, show, click, edit, rename };
}

describe("dashboard preferences per user and project", () => {
  let server: ReturnType<typeof createServer>;
  beforeEach(() => {
    server = createServer();
  });
  afterEach(() => {
    for (const { root, host } of screens.splice(0)) {
      act(() => root.unmount());
      host.remove();
    }
    localStorage.clear();
    sessionStorage.clear();
    vi.restoreAllMocks();
  });

  it("restores a saved title, THQL and options on a clean device without materializing personal defaults", async () => {
    const first = device();
    await first.show();
    expect(server.reads).toEqual([scope]);
    expect(server.writes).toEqual([]);
    await first.click(chartSettings);
    first.edit(".board-edit [data-dialog-initial-focus]", chart.title);
    first.edit(".board-edit textarea", chart.thql);
    first.edit(".board-edit-options label:first-child select", "5");
    first.edit(".board-edit-options label:last-child select", "duration");
    await first.click(saveBuiltIn);
    expect(server.writes).toEqual([
      { revision: 0, settings: { "quality-chart": chart }, widgets: null }
    ]);
    expect(first.host.querySelector("[role=dialog]")).toBeNull();

    localStorage.clear();
    sessionStorage.clear();
    server.filters.length = 0;
    const second = device();
    await second.show();
    expect(server.reads).toEqual([scope, scope]);
    expect(server.filters).toContain(chart.thql);
    expect(second.host.querySelector(".quality-chart h2")?.textContent).toBe(chart.title);
    expect(second.host.querySelector('.boards-switch [aria-pressed="true"]')?.textContent).toBe(
      "Время p95"
    );
    await second.click(chartSettings);
    expect(second.host.querySelector(".board-edit textarea")?.textContent).toBe(chart.thql);
    expect(second.host.querySelector<HTMLSelectElement>(".board-edit-options select")?.value).toBe(
      "5"
    );
    await second.click('[aria-label="Закрыть настройки"]');
    await second.show("widgets");
    expect(second.host.querySelectorAll(".dashboard-reference-widget-card")).toHaveLength(
      defaultDashboardWidgets.length
    );
    expect(server.writes).toHaveLength(1);
  });

  it("saves column visibility and resets just the chosen built-in widget, keeping the others and personal widgets", async () => {
    server.records.set(scope, {
      revision: 1,
      settings: { "quality-chart": chart },
      widgets: [personal]
    });
    const client = device();
    await client.show();
    await client.click(".quality-queue .board-widget-settings");
    await client.click('.board-edit-body fieldset input[type="checkbox"]');
    await client.click(saveBuiltIn);
    const queue = server.writes[0]?.settings["quality-queue"];
    expect(queue?.columns).toEqual(["rate", "duration"]);
    expect(server.writes[0]?.settings["quality-chart"]).toEqual(chart);
    await client.click(chartSettings);
    await client.click(".board-edit-reset");
    await client.click(saveBuiltIn);
    expect(server.records.get(scope)).toEqual({
      revision: 3,
      settings: { "quality-queue": queue },
      widgets: [personal]
    });
    const second = device();
    await second.show();
    expect(second.host.querySelector(".quality-chart h2")?.textContent).toBe("Динамика проекта");
    await second.click(".quality-queue .board-widget-settings");
    expect(
      second.host.querySelector<HTMLInputElement>(
        '.board-edit-body fieldset input[type="checkbox"]'
      )?.checked
    ).toBe(false);
  });

  it("migrates only legacy data belonging to the signed-in user and project on the first revision", async () => {
    const settings = { "quality-chart": chart };
    localStorage.setItem(legacySettings, JSON.stringify(settings));
    localStorage.setItem(legacyWidgets, JSON.stringify([personal]));
    const first = device();
    await first.show();
    expect(server.writes).toEqual([{ revision: 0, settings, widgets: [personal] }]);
    expect(localStorage.getItem(legacySettings)).toBeNull();
    expect(localStorage.getItem(legacyWidgets)).toBeNull();
    expect(first.host.querySelector(".quality-chart h2")?.textContent).toBe(chart.title);
    await first.show("widgets");
    expect(first.host.querySelector(".dashboard-reference-widget-card")?.textContent).toContain(
      personal.title
    );
    localStorage.clear();
    const second = device();
    await second.show("widgets");
    expect(second.host.querySelector(".dashboard-reference-widget-card")?.textContent).toContain(
      personal.title
    );
    expect(server.writes).toHaveLength(1);
  });

  it("keeps local data through migration failure and preserves a deliberately empty personal dashboard on retry", async () => {
    const settings = { "quality-chart": chart };
    localStorage.setItem(legacySettings, JSON.stringify(settings));
    localStorage.setItem(legacyWidgets, "[]");
    server.intercept
      .mockReturnValueOnce(undefined)
      .mockReturnValueOnce(new Response(null, { status: 503 }));
    const client = device();
    await client.show("widgets");
    expect(server.records.has(scope)).toBe(false);
    expect(localStorage.getItem(legacySettings)).toBe(JSON.stringify(settings));
    expect(localStorage.getItem(legacyWidgets)).toBe("[]");
    await client.click("[role=alert] button");
    expect(server.records.get(scope)).toEqual({ revision: 1, settings, widgets: [] });
    expect(client.host.querySelector(".dashboard-reference-empty-state")).not.toBeNull();
    expect(localStorage.getItem(legacySettings)).toBeNull();
    expect(localStorage.getItem(legacyWidgets)).toBeNull();
  });

  it("keeps a rejected legacy layout locally and allows saving a fresh version", async () => {
    const old = JSON.stringify([{ ...personal, title: "x".repeat(220) }]);
    localStorage.setItem(legacyWidgets, old);
    server.intercept
      .mockReturnValueOnce(undefined)
      .mockReturnValueOnce(new Response(null, { status: 400 }));
    const client = device();
    await client.show();
    expect(client.host.querySelector("[role=alert]")?.textContent).toContain("осталась в браузере");
    expect(localStorage.getItem(legacyWidgets)).toBe(old);
    await client.rename("Успешность сборки");
    expect(server.records.get(scope)).toMatchObject({ revision: 1, widgets: null });
    expect(client.host.querySelector("[role=alert]")).toBeNull();
  });

  it("honours a concurrent migration instead of writing this browser's legacy version over it", async () => {
    localStorage.setItem(legacyWidgets, "[]");
    server.intercept.mockReturnValueOnce(undefined).mockImplementationOnce(() => {
      server.records.set(scope, {
        revision: 1,
        settings: { "quality-chart": chart },
        widgets: [personal]
      });
      return new Response(null, { status: 409 });
    });
    const client = device();
    await client.show("widgets");
    expect(server.reads).toEqual([scope, scope]);
    expect(server.writes).toEqual([{ revision: 0, settings: {}, widgets: [] }]);
    expect(client.host.querySelector(".dashboard-reference-widget-card")?.textContent).toContain(
      personal.title
    );
  });

  it("never replaces server settings or an intentionally empty dashboard with stale local data", async () => {
    server.records.set(scope, { revision: 5, settings: { "quality-chart": chart }, widgets: [] });
    localStorage.setItem(
      legacySettings,
      JSON.stringify({ "quality-chart": { ...chart, title: "Старый график" } })
    );
    localStorage.setItem(legacyWidgets, JSON.stringify([personal]));
    const client = device();
    await client.show();
    expect(client.host.querySelector(".quality-chart h2")?.textContent).toBe(chart.title);
    await client.show("widgets");
    expect(client.host.querySelector(".dashboard-reference-empty-state")).not.toBeNull();
    expect(server.writes).toEqual([]);
  });

  it("does not claim anonymous or another user's local widgets, even with no saved server revision", async () => {
    localStorage.setItem(dashboardWidgetStorageKey, JSON.stringify([personal]));
    localStorage.setItem(legacyWidgets, JSON.stringify([]));
    localStorage.setItem(legacySettings, JSON.stringify({ "quality-chart": chart }));
    const client = device();
    await client.show("widgets", "user-2");
    expect(server.reads).toContain("user-2:project-1");
    expect(client.host.querySelectorAll(".dashboard-reference-widget-card")).toHaveLength(
      defaultDashboardWidgets.length
    );
    expect(client.host.textContent).not.toContain(personal.title);
    expect(server.writes).toEqual([]);
  });

  it("persists personal add, edit and confirmed delete using the latest revision and keeps built-in settings", async () => {
    const settings = { "quality-chart": chart };
    server.records.set(scope, { revision: 2, settings, widgets: [] });
    const client = device();
    await client.show("widgets");
    await client.click(".dashboard-reference-head-actions .dashboard-reference-primary-button");
    await client.click(".dashboard-reference-type-card");
    client.edit(".dashboard-reference-composer input[type=text]", "Мой счётчик");
    await client.click(savePersonal);
    const added = server.writes[0]?.widgets?.[0];
    expect(added).toMatchObject({
      kind: "metric",
      title: "Мой счётчик",
      id: expect.any(String),
      thql: "from results where muted = false measure count()"
    });
    expect(server.writes[0]).toEqual({ revision: 2, settings, widgets: [added] });
    await client.click('[aria-label="Редактировать виджет Мой счётчик"]');
    client.edit(".dashboard-reference-composer input[type=text]", "Счётчик UI");
    await client.click(savePersonal);
    expect(server.writes[1]).toEqual({
      revision: 3,
      settings,
      widgets: [{ ...added, title: "Счётчик UI" }]
    });
    await client.click('[aria-label="Удалить виджет Счётчик UI"]');
    expect(server.writes).toHaveLength(2);
    await client.click(".dashboard-reference-danger-button");
    expect(server.writes[2]).toEqual({ revision: 4, settings, widgets: [] });
    localStorage.clear();
    const next = device();
    await next.show("widgets");
    expect(next.host.querySelector(".dashboard-reference-empty-state")).not.toBeNull();
    expect(server.writes).toHaveLength(3);
  });

  it("keeps dashboards hidden after a failed read and recovers without overwriting server preferences", async () => {
    server.records.set(scope, { revision: 3, settings: { "quality-chart": chart }, widgets: null });
    server.intercept.mockReturnValueOnce(new Response(null, { status: 503 }));
    const client = device();
    await client.show();
    expect(client.host.querySelector("[role=alert]")?.textContent).toContain("Повторить");
    expect(client.host.querySelector(".board-widget-settings")).toBeNull();
    await client.click("[role=alert] button");
    expect(client.host.querySelector(".quality-chart h2")?.textContent).toBe(chart.title);
    expect(server.writes).toEqual([]);
  });

  it("keeps a failed save editable and retries against the last committed revision", async () => {
    server.records.set(scope, { revision: 4, settings: {}, widgets: [personal] });
    const client = device();
    await client.show();
    server.intercept.mockReturnValueOnce(new Response(null, { status: 503 }));
    await client.rename("Динамика API");
    expect(client.host.querySelector("[role=dialog] [role=alert]")).not.toBeNull();
    expect(client.host.querySelector<HTMLInputElement>(".board-edit input")?.value).toBe(
      "Динамика API"
    );
    expect(server.records.get(scope)?.revision).toBe(4);
    await client.click(saveBuiltIn);
    expect(client.host.querySelector("[role=dialog]")).toBeNull();
    expect(server.writes.map((w) => w.revision)).toEqual([4, 4]);
    expect(server.records.get(scope)).toMatchObject({
      revision: 5,
      settings: { "quality-chart": { title: "Динамика API" } },
      widgets: [personal]
    });
  });

  it("does not create two personal widgets if the first write committed but its response was lost", async () => {
    server.records.set(scope, { revision: 1, settings: {}, widgets: [] });
    const client = device();
    await client.show("widgets");
    await client.click(".dashboard-reference-head-actions .dashboard-reference-primary-button");
    await client.click(".dashboard-reference-type-card");
    client.edit(".dashboard-reference-composer input[type=text]", "Повтор запроса");
    server.intercept.mockImplementationOnce(() => {
      server.records.set(scope, { ...server.writes[0]!, revision: 2 });
      return new Response(null, { status: 503 });
    });
    const clock = vi.spyOn(Date, "now").mockReturnValue(1700000000000);
    await client.click(savePersonal);
    expect(client.host.querySelector("[role=dialog] [role=alert]")).not.toBeNull();
    clock.mockReturnValue(1700000005000);
    await client.click(savePersonal);
    expect(client.host.querySelector("[role=dialog]")).toBeNull();
    expect(server.records.get(scope)?.widgets).toEqual(server.writes[0]!.widgets);
    expect(client.host.querySelectorAll(".dashboard-reference-widget-card")).toHaveLength(1);
  });

  it("does not commit or discard a personal widget edit when saving fails", async () => {
    server.records.set(scope, { revision: 1, settings: {}, widgets: [personal] });
    const client = device();
    await client.show("widgets");
    await client.click('[aria-label="Редактировать виджет Успешность API"]');
    client.edit(".dashboard-reference-composer input[type=text]", "API за неделю");
    server.intercept.mockReturnValueOnce(new Response(null, { status: 503 }));
    await client.click(savePersonal);
    expect(client.host.querySelector("[role=dialog] [role=alert]")).not.toBeNull();
    expect(
      client.host.querySelector<HTMLInputElement>(".dashboard-reference-composer input")?.value
    ).toBe("API за неделю");
    expect(client.host.querySelector(".dashboard-reference-widget-card")?.textContent).toContain(
      personal.title
    );
    expect(server.records.get(scope)?.widgets).toEqual([personal]);
    await client.click(savePersonal);
    expect(server.writes.map((w) => w.revision)).toEqual([1, 1]);
    expect(server.records.get(scope)?.widgets).toEqual([{ ...personal, title: "API за неделю" }]);
    expect(client.host.querySelector("[role=dialog]")).toBeNull();
  });

  it("ignores a late response from a previous user or project and saves only the current scope", async () => {
    let release!: (response: Response) => void;
    server.intercept.mockReturnValueOnce(
      new Promise<Response>((resolve) => {
        release = resolve;
      })
    );
    const client = device();
    await client.show();
    server.records.set("user-2:project-1", {
      revision: 3,
      settings: { "quality-chart": { ...chart, title: "Другой пользователь" } },
      widgets: null
    });
    await client.show("quality", "user-2");
    expect(client.host.textContent).toContain("Другой пользователь");
    await client.show("quality", "user-2", "project-2");
    const previous: DashboardPreferences = {
      userId: "user-1",
      projectId: "project-1",
      revision: 9,
      settings: { "quality-chart": chart },
      widgets: null
    };
    await act(async () => release(Response.json(previous)));
    expect(client.host.querySelector(".quality-chart h2")?.textContent).toBe("Динамика проекта");
    expect(server.filters).toEqual([chart.thql]);
    await client.rename("Рабочий график");
    expect(server.records.get("user-2:project-2")).toMatchObject({
      revision: 1,
      settings: { "quality-chart": { title: "Рабочий график", thql: "" } }
    });
    expect(server.records.has(scope)).toBe(false);
    expect(server.records.get("user-2:project-1")?.revision).toBe(3);
  });

  it("does not preview or write a draft if the browser session has changed since opening this dashboard", async () => {
    server.records.set(scope, { revision: 1, settings: { "quality-chart": chart }, widgets: null });
    const client = device();
    await client.show();
    server.filters.length = 0;
    storeSessionToken("session-user-2");
    await client.rename("Чужая сессия");
    expect(client.host.querySelector("[role=dialog] [role=alert]")).not.toBeNull();
    expect(server.writes).toEqual([]);
    expect(server.records.get(scope)?.revision).toBe(1);
    expect(server.filters).toEqual([]);
  });

  it("refreshes on return to a tab without overwriting an open editor", async () => {
    const client = device();
    await client.show();
    const visible = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    const resume = async () =>
      act(async () => {
        document.dispatchEvent(new Event("visibilitychange"));
      });
    server.records.set(scope, { ...blank, revision: 1, settings: { "quality-chart": chart } });
    await resume();
    expect(client.host.querySelector(".quality-chart h2")?.textContent).toBe(chart.title);
    await client.click(chartSettings);
    client.edit(".board-edit input", "Черновик");
    server.records.set(scope, { ...blank, revision: 2 });
    await resume();
    expect(client.host.querySelector<HTMLInputElement>(".board-edit input")?.value).toBe(
      "Черновик"
    );
    expect(server.reads).toEqual([scope, scope]);
    await client.click(saveBuiltIn);
    expect(client.host.querySelector("[role=dialog] [role=alert]")).not.toBeNull();
    expect(server.records.get(scope)?.revision).toBe(2);
    visible.mockRestore();
  });

  it("retries a conflict once when separate clients change different widgets", async () => {
    const one = device();
    const two = device();
    await one.show();
    await two.show();
    await one.rename("График 1");
    await two.rename("Статусы 2", ".quality-distribution .board-widget-settings");
    expect(server.writes.map((w) => w.revision)).toEqual([0, 0, 1]);
    expect(server.records.get(scope)).toMatchObject({
      revision: 2,
      settings: {
        "quality-chart": { title: "График 1" },
        "quality-distribution": { title: "Статусы 2" }
      }
    });
    expect(two.host.querySelector("[role=dialog]")).toBeNull();
    expect(two.host.querySelector(".quality-chart h2")?.textContent).toBe("График 1");
  });

  it("requires explicit confirmation before overwriting a concurrent change to the same widget", async () => {
    const one = device();
    const two = device();
    await one.show();
    await two.show();
    await one.rename("Сохранённый график");
    await two.rename("Мой вариант");
    expect(server.writes.map((w) => w.revision)).toEqual([0, 0]);
    expect(two.host.querySelector(".quality-chart h2")?.textContent).toBe("Сохранённый график");
    expect(two.host.querySelector("[role=dialog] [role=alert]")).not.toBeNull();
    expect(two.host.querySelector<HTMLInputElement>(".board-edit input")?.value).toBe(
      "Мой вариант"
    );
    expect(server.records.get(scope)?.revision).toBe(1);
    await two.click(saveBuiltIn);
    expect(server.writes.map((w) => w.revision)).toEqual([0, 0, 1]);
    expect(server.records.get(scope)).toMatchObject({
      revision: 2,
      settings: { "quality-chart": { title: "Мой вариант" } }
    });
  });
});
