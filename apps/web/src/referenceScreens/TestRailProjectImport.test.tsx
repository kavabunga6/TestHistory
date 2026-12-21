// @vitest-environment jsdom
import { act } from "react";
import type { TestRailJob } from "@testhistory/contracts";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { requestJson } from "../apiHttp.js";
import { TestRailAnalyzer } from "./TestRailAnalyzer.js";

vi.mock("../apiHttp.js", () => ({ requestJson: vi.fn(), getJson: vi.fn() }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it.each(["storage", "testhistory-auth-changed"])(
  "clears credentials and aborts in-flight reads when the signed-in user changes via %s",
  async (name) => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    const actor = "testhistory.actorId";
    const previous = localStorage.getItem(actor);
    localStorage.setItem(actor, "first");
    const button = () =>
      host.querySelector<HTMLButtonElement>(".rail-panel button[aria-expanded]")!;
    vi.mocked(requestJson).mockResolvedValue({ items: [] });
    try {
      await act(async () => root.render(<TestRailAnalyzer projectId="demo" />));
      await act(async () => button().click());
      const input = (key: string) =>
        host.querySelector<HTMLInputElement>("input[name=" + key + "]")!;
      input("baseUrl").value = "https://team.testrail.io";
      input("email").value = "reader@example.test";
      input("apiKey").value = "synthetic-key";
      let signal: AbortSignal | null | undefined;
      vi.mocked(requestJson).mockImplementationOnce((_, options) => {
        signal = options?.signal;
        return new Promise<never>((_, reject) =>
          signal?.addEventListener("abort", () => reject(new Error("Cancelled")))
        );
      });
      await act(async () => host.querySelector<HTMLButtonElement>("button[type=submit]")!.click());
      expect(signal?.aborted).toBe(false);
      await act(async () => {
        localStorage.setItem(actor, "next");
        window.dispatchEvent(new Event(name));
      });
      expect(signal?.aborted).toBe(true);
      expect(button().getAttribute("aria-expanded")).toBe("false");
      await act(async () => button().click());
      for (const key of ["apiKey", "email", "baseUrl"]) expect(input(key).value).toBe("");
    } finally {
      await act(async () => root.unmount());
      host.remove();
      if (previous === null) localStorage.removeItem(actor);
      else localStorage.setItem(actor, previous);
      vi.resetAllMocks();
    }
  }
);

function fixture(): TestRailJob {
  return {
    id: "job-1",
    projectId: "demo",
    deployment: "server",
    sourceProjectId: 42,
    mode: "apply",
    stage: "cases",
    stages: ["cases", "extras"],
    needsConnection: false,
    status: "running",
    batches: 0,
    log: [],
    omitted: 0,
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
    reports: {}
  };
}

const path = "/api/v1/projects/demo/integrations/testrail/jobs";

it.each(["preview", "apply"] as const)(
  "keeps %s resumable when pausing supersedes a manual refresh",
  async (mode) => {
    vi.useFakeTimers();
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    const job = { ...fixture(), mode };
    const button = (name: string) =>
      Array.from(host.querySelectorAll("button")).find((el) => el.textContent === name)!;
    let refreshSignal: AbortSignal | null | undefined;
    let finishRefresh: ((value: unknown) => void) | undefined;
    vi.mocked(requestJson)
      .mockResolvedValueOnce({ items: [job] })
      .mockResolvedValueOnce({ job })
      .mockRejectedValueOnce(new Error("offline"))
      .mockImplementationOnce((_, options) => {
        refreshSignal = options?.signal;
        return new Promise((resolve) => {
          finishRefresh = resolve;
        });
      })
      .mockResolvedValueOnce({ job: { ...job, status: "paused" } })
      .mockResolvedValueOnce({ job });
    try {
      await act(async () => root.render(<TestRailAnalyzer projectId="demo" />));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1300);
      });
      await act(async () => button("Обновить список").click());
      expect(refreshSignal?.aborted).toBe(false);
      await act(async () => button("Приостановить").click());
      expect(refreshSignal?.aborted).toBe(true);
      await act(async () => finishRefresh?.({ items: [job] }));
      const resume = button(mode === "preview" ? "Продолжить проверку" : "Продолжить импорт");
      expect(resume.disabled).toBe(false);
      expect(host.querySelector(".rail-log-container select:enabled")).toBeTruthy();
      await act(async () => resume.click());
      expect(button("Приостановить")).toBeTruthy();
      expect(
        vi
          .mocked(requestJson)
          .mock.calls.filter(([, init]) => init?.method === "POST")
          .map(([url]) => url)
      ).toEqual([path + "/job-1/pause", path + "/job-1/resume"]);
    } finally {
      await act(async () => root.unmount());
      vi.useRealTimers();
      vi.resetAllMocks();
      host.remove();
    }
  }
);

it("replays generated sequences of polling, closing, pausing and resuming without new submissions", async () => {
  vi.useFakeTimers();
  const host = document.createElement("div");
  document.body.appendChild(host);
  let root = createRoot(host);
  const job = fixture();
  const actions: string[] = [];
  let pendingRead = false;
  let reads = 0;
  let late: ((value: unknown) => void) | undefined;
  const snapshot = () => structuredClone(job);
  vi.mocked(requestJson).mockImplementation(async (url, init) => {
    if (init?.method === "POST") {
      expect(JSON.parse(String(init.body))).toEqual({});
      if (url === path + "/job-1/pause") {
        actions.push("pause");
        job.status = "paused";
      } else if (url === path + "/job-1/resume") {
        actions.push("resume");
        job.status = "running";
      } else {
        actions.push("unexpected");
        throw new Error("unexpected request");
      }
      return { job: snapshot() };
    }
    expect(init?.body).toBeUndefined();
    if (url === path) return { items: [snapshot()] };
    expect(url).toBe(path + "/job-1");
    reads++;
    if (pendingRead) {
      pendingRead = false;
      return new Promise((resolve) => {
        late = resolve;
      });
    }
    return { job: snapshot() };
  });
  const button = (name: string) =>
    Array.from(host.querySelectorAll("button")).find((el) => el.textContent === name)!;
  const mount = () => act(async () => root.render(<TestRailAnalyzer projectId="demo" />));
  const history = JSON.stringify(localStorage);
  try {
    await mount();
    let seed = 123456;
    let changes = 0;
    const steps = new Set<number>();
    for (let i = 0; i < 42; i++) {
      seed = (1664525 * seed + 1013904223) >>> 0;
      const next = seed >>> 30;
      steps.add(next);
      const prior = actions.length;
      if (next === 0) {
        await act(async () => root.unmount());
        const baseline = reads;
        await act(async () => {
          await vi.advanceTimersByTimeAsync(6000);
        });
        expect(reads).toBe(baseline);
        root = createRoot(host);
        await mount();
      } else if (next === 1 || (next === 3 && job.status === "running")) {
        const paused = job.status === "paused";
        const stale = snapshot();
        if (!paused && next === 3) {
          pendingRead = true;
          await act(async () => {
            await vi.advanceTimersByTimeAsync(1300);
          });
          expect(late).toBeDefined();
        }
        await act(async () => button(paused ? "Продолжить импорт" : "Приостановить").click());
        if (late) await act(async () => late?.({ job: stale }));
        late = undefined;
        changes++;
        expect(actions.length).toBe(prior + 1);
        expect(actions.at(-1)).toBe(paused ? "resume" : "pause");
      } else {
        if (job.status === "running") job.batches++;
        await act(async () => {
          await vi.advanceTimersByTimeAsync(1300);
        });
      }
      expect(actions).toHaveLength(changes);
      expect(button(job.status === "running" ? "Приостановить" : "Продолжить импорт")).toBeTruthy();
      expect(host.textContent).toContain("Пакеты (" + job.batches + ")");
      expect(host.querySelectorAll(".rail-progress > li")).toHaveLength(2);
      expect(JSON.stringify(localStorage)).toBe(history);
    }
    expect(steps.size).toBe(4);
    expect(actions).toContain("pause");
    expect(actions).toContain("resume");
  } finally {
    await act(async () => root.unmount());
    vi.useRealTimers();
    vi.resetAllMocks();
    host.remove();
  }
});

it.each([
  ["http-401", "Проверьте логин и ключ API"],
  ["interrupted", "Данные подключения для него не сохранены"],
  ["access_revoked", "Доступ к проекту изменился"],
  ["connection_unavailable", "Не удалось расшифровать или проверить"]
])(
  "asks for the same installation when the server needs fresh credentials after %s",
  async (reason, message) => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    const job = fixture();
    job.status = "failed";
    job.reason = reason;
    job.needsConnection = true;
    const writes: unknown[] = [];
    vi.mocked(requestJson).mockImplementation(async (url, init) => {
      if (url === path) return { items: [job] };
      if (init?.method === "POST") {
        writes.push([url, JSON.parse(String(init.body))]);
        return { job: { ...job, status: "running", needsConnection: false } };
      }
      return { job };
    });
    try {
      await act(async () => root.render(<TestRailAnalyzer projectId="demo" />));
      expect(host.textContent).toContain(message);
      const resume = () =>
        Array.from(host.querySelectorAll("button"))
          .find((btn) => btn.textContent === "Продолжить импорт")!
          .click();
      await act(async () => resume());
      expect(writes).toEqual([]);
      expect(host.querySelector("select")!.value).toBe("server");
      const fields = {
        baseUrl: "https://team.example.test",
        email: "reader@example.test",
        apiKey: "synthetic"
      };
      for (const [name, value] of Object.entries(fields))
        host.querySelector<HTMLInputElement>("input[name=" + name + "]")!.value = value;
      await act(async () => resume());
      expect(writes).toEqual([[path + "/job-1/resume", { ...fields, deployment: "server" }]]);
      expect(host.textContent).not.toContain("synthetic");
    } finally {
      await act(async () => root.unmount());
      host.remove();
      vi.resetAllMocks();
    }
  }
);

it("resumes a paused job with its saved connection even with different credentials in the form", async () => {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  const job = fixture();
  job.status = "paused";
  const writes: unknown[] = [];
  vi.mocked(requestJson).mockImplementation(async (url, init) => {
    if (url === path) return { items: [job] };
    if (init?.method === "POST") {
      writes.push([url, JSON.parse(String(init.body))]);
      return { job: { ...job, status: "running" } };
    }
    return { job };
  });
  try {
    await act(async () => root.render(<TestRailAnalyzer projectId="demo" />));
    expect(writes).toEqual([]);
    await act(async () =>
      host.querySelector<HTMLButtonElement>(".rail-panel button[aria-expanded]")!.click()
    );
    const placement = host.querySelector<HTMLSelectElement>(".rail-connection select")!;
    await act(async () => {
      placement.value = job.deployment;
      placement.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const other = {
      baseUrl: "https://another.example.test",
      email: "another@example.test",
      apiKey: "synthetic"
    };
    for (const [name, value] of Object.entries(other))
      host.querySelector<HTMLInputElement>("input[name=" + name + "]")!.value = value;
    expect(host.querySelector("form")!.checkValidity()).toBe(true);
    await act(async () =>
      Array.from(host.querySelectorAll("button"))
        .find((btn) => btn.textContent === "Продолжить импорт")!
        .click()
    );
    expect(writes).toEqual([[path + "/job-1/resume", {}]]);
    expect(host.textContent).toContain(
      "При постоянном хранении задание продолжится автоматически после перезапуска сервера"
    );
    expect(host.textContent).not.toContain("synthetic");
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.resetAllMocks();
  }
});
