// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AccountProvider } from "./Account.js";
import type { CurrentUser } from "./auth.js";
import { loadProjectSettingsFromApi, type ProjectSettings } from "./projectSettings.js";
import { ThqlSearchPanel } from "./referenceScreens/ThqlSearchPanel.js";
import { demoProjectSettings } from "./testSupport/projectSettingsDemo.js";
import { loadSharedThqlFilters, loadPersonalThqlFilters } from "./thqlSavedFilters.js";
import { useProjectDeleteAccess } from "./useCurrentUserAccess.js";

vi.mock("./projectSettings.js", async (original) => ({
  ...(await original<typeof import("./projectSettings.js")>()),
  loadProjectSettingsFromApi: vi.fn()
}));

const user: CurrentUser = {
  id: "alice",
  email: "alice@example.test",
  name: "Alice",
  role: "user",
  status: "active"
};
let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
  localStorage.clear();
});

it("limits owner actions to the exact project and account that received an active membership", async () => {
  const calls: { signal: AbortSignal; allow: () => void }[] = [];
  vi.mocked(loadProjectSettingsFromApi).mockImplementation(
    (id, signal) =>
      new Promise<ProjectSettings>((resolve) =>
        calls.push({
          signal: signal!,
          allow: () =>
            resolve({
              ...demoProjectSettings,
              project: { ...demoProjectSettings.project, id: id! },
              members: [{ ...demoProjectSettings.members[0]!, subject: user.id }]
            })
        })
      )
  );
  function Access({ person, project }: { person: CurrentUser; project: string }) {
    return <span>{String(useProjectDeleteAccess(person, project))}</span>;
  }
  const go = (project: string, person = user) =>
    act(() => root.render(<Access person={person} project={project} />));
  go("a");
  await act(async () => calls[0]!.allow());
  expect(host.textContent).toBe("true");
  for (let i = 1; i <= 8; i++) {
    go("p" + i);
    expect(host.textContent).toBe("false");
    const pending = calls.at(-1)!;
    const person = i % 2 === 0 ? user : { ...user, id: "bob", email: "bob@example.test" };
    go("next" + i, person);
    expect(pending.signal.aborted).toBe(true);
    await act(async () => pending.allow());
    expect(host.textContent).toBe("false");
    await act(async () => calls.at(-1)!.allow());
    expect(host.textContent).toBe(String(person === user));
  }
  go("a", { ...user, role: "admin" });
  expect(host.textContent).toBe("true");
  go("a", { ...user, role: "admin", status: "disabled" });
  expect(host.textContent).toBe("false");
});

function renderFilter(projectId: string, ownedProjectId?: string) {
  return act(async () =>
    root.render(
      <AccountProvider user={user} ownedProjectId={ownedProjectId} onUserChange={() => {}}>
        <ThqlSearchPanel
          actorId="cached-actor"
          entity="launches"
          projectId={projectId}
          query="status = failed"
          onQueryChange={() => {}}
          onActiveFilterChange={() => {}}
        />
      </AccountProvider>
    )
  );
}
const openSettings = () =>
  act(() => host.querySelector<HTMLButtonElement>(".thql-search__manage")!.click());
const select = () => host.querySelector<HTMLSelectElement>(".thql-dialog__create-filter select")!;
const save = () => host.querySelector<HTMLButtonElement>(".thql-dialog__save-filter")!;
function fill(scope: string) {
  const name = host.querySelector<HTMLInputElement>(".thql-dialog__create-filter input")!;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
      name,
      "My filter"
    );
    name.dispatchEvent(new Event("input", { bubbles: true }));
    select().value = scope;
    select().dispatchEvent(new Event("change", { bubbles: true }));
  });
}

it("cancels the previous filter read and discards a late list and draft after switching projects", async () => {
  const reads: { signal: AbortSignal; resolve: (response: Response) => void }[] = [];
  vi.stubGlobal(
    "fetch",
    (_: string, init: RequestInit) =>
      new Promise<Response>((resolve) => reads.push({ signal: init.signal!, resolve }))
  );
  await renderFilter("a", "a");
  openSettings();
  fill("project");
  expect(save().disabled).toBe(false);
  await renderFilter("b", "a");
  expect(reads[0]!.signal.aborted).toBe(true);
  expect(host.querySelector(".thql-dialog")).toBeNull();
  openSettings();
  expect(Array.from(select().options, (o) => o.value)).toEqual(["personal"]);
  await act(async () =>
    reads[0]!.resolve(
      Response.json({
        items: [
          {
            entity: "launches",
            id: "late",
            name: "Wrong account",
            query: "a",
            scope: "global"
          }
        ]
      })
    )
  );
  expect(host.textContent).not.toContain("Wrong account");
  expect(save().disabled).toBe(true);
});

it.each([403, 409, 503])(
  "keeps a denied or unconfirmed shared filter draft on screen after HTTP %d",
  async (status) => {
    const writes: string[] = [];
    vi.stubGlobal("fetch", async (_: string, init: RequestInit) => {
      if (init.method === "POST") {
        writes.push(JSON.parse(String(init.body)).scope);
        return Response.json({}, { status });
      }
      return Response.json({ items: [] });
    });
    await renderFilter("a", "a");
    openSettings();
    fill("project");
    await act(async () => {
      save().click();
      save().click();
    });
    expect(writes).toEqual(["project"]);
    expect(host.querySelector('[role="alert"]')?.textContent).toBeTruthy();
    expect(loadSharedThqlFilters()).toEqual([]);
    expect(loadPersonalThqlFilters(user.email)).toEqual([]);
    expect(save().disabled).toBe(false);
    await renderFilter("a");
    expect(save().disabled).toBe(true);
    act(() => save().click());
    expect(writes).toHaveLength(1);
  }
);

it("preserves offline personal filters in the correct account and reports local storage explicitly", async () => {
  vi.stubGlobal("fetch", async () => {
    throw new Error("offline");
  });
  await renderFilter("a");
  openSettings();
  fill("personal");
  await act(async () => save().click());
  expect(loadPersonalThqlFilters(user.email)).toHaveLength(1);
  expect(loadPersonalThqlFilters("cached-actor")).toEqual([]);
  expect(host.querySelector('[role="alert"]')?.textContent).toContain("только в этом браузере");
});
