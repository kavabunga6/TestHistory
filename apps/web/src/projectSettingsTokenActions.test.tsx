// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  createPersonalToken,
  loadPersonalTokens,
  revokePersonalToken,
  type PersonalApiToken
} from "./auth.js";
import {
  createProjectSettingsApiToken,
  loadProjectSettingsFromApi,
  revokeProjectSettingsApiToken
} from "./projectSettings.js";
import { demoProjectSettings } from "./testSupport/projectSettingsDemo.js";
import { ProfileTokens } from "./ProfileTokens.js";
import { UserFacingRequestError } from "./userFacingErrors.js";
import { ProjectSettingsReferenceScreen } from "./referenceScreens/ProjectSettingsReferenceScreen.js";
import { PersonalTokensPanel } from "./referenceScreens/ProjectSettingsTokensTab.js";

vi.mock("./auth.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./auth.js")>()),
  createPersonalToken: vi.fn(),
  loadPersonalTokens: vi.fn(),
  revokePersonalToken: vi.fn()
}));
vi.mock("./projectSettings.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./projectSettings.js")>()),
  createProjectSettingsApiToken: vi.fn(),
  loadProjectSettingsFromApi: vi.fn(),
  revokeProjectSettingsApiToken: vi.fn()
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const project = { ...demoProjectSettings, apiTokens: [] };
const projectId = project.project.id;
const page = (routeTab = "tokens") => (
  <ProjectSettingsReferenceScreen projectId={projectId} routeTab={routeTab} />
);

function token(id: string): PersonalApiToken {
  return {
    id,
    name: "test-" + id,
    prefix: "preview",
    fingerprint: "test",
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
    status: "active",
    scopes: ["profile:read"]
  };
}
function issued(id: string) {
  return { token: token(id), secret: "once-" + id };
}
function revoked(id: string) {
  return { ...token(id), status: "revoked" as const };
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { resolve, promise };
}
function button(label: string, parent: ParentNode = host) {
  const match = Array.from(parent.querySelectorAll("button")).find(
    (item) => item.getAttribute("aria-label") === label || item.textContent?.trim() === label
  );
  if (!match) throw new Error("Missing button " + label);
  return match;
}
async function click(label: string, parent: ParentNode = host, double = false) {
  const target = button(label, parent);
  await act(async () => {
    target.click();
    if (double) target.click();
  });
}
function projectPanel() {
  return host.querySelector('[aria-label="API токены проекта"]')!.closest("section")!;
}

beforeEach(() => {
  localStorage.setItem("testhistory.userRole", "admin");
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  vi.mocked(loadProjectSettingsFromApi).mockResolvedValue(project);
  vi.mocked(loadPersonalTokens).mockResolvedValue([]);
  vi.mocked(revokePersonalToken).mockImplementation(async (id) => revoked(id));
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  localStorage.clear();
  vi.resetAllMocks();
});

it("suppresses duplicate POST and DELETE, ignores an older list and hides only the matching secret", async () => {
  const read = deferred<PersonalApiToken[]>();
  const create = deferred<ReturnType<typeof issued>>();
  const revoke = deferred<PersonalApiToken>();
  vi.mocked(loadPersonalTokens)
    .mockResolvedValueOnce([token("other")])
    .mockReturnValueOnce(read.promise);
  vi.mocked(createPersonalToken).mockReturnValueOnce(create.promise);
  await act(async () => root.render(page()));
  await act(async () => {
    window.dispatchEvent(new Event("testhistory-personal-tokens-changed"));
  });
  await click("Создать", host, true);
  expect(createPersonalToken).toHaveBeenCalledTimes(1);
  expect(button("Создать").disabled).toBe(true);
  expect(vi.mocked(loadPersonalTokens).mock.calls.at(-1)?.[1]?.aborted).toBe(true);
  await act(async () => create.resolve(issued("new")));
  await act(async () => read.resolve([]));
  expect(host.textContent).toContain("once-new");
  expect(host.textContent).toContain("test-new");
  await click("Отозвать личный токен test-other");
  expect(host.textContent).toContain("once-new");
  vi.mocked(revokePersonalToken).mockReturnValueOnce(revoke.promise);
  await click("Отозвать личный токен test-new", host, true);
  expect(revokePersonalToken).toHaveBeenCalledTimes(2);
  expect(host.textContent).not.toContain("once-new");
  await act(async () => revoke.resolve(revoked("new")));
  expect(button("Отозвать личный токен test-new").disabled).toBe(true);
  expect(host.querySelector(".project-settings__secret")).toBeNull();
});

it("requires a fresh list after an ambiguous response and never retries the POST", async () => {
  vi.mocked(createPersonalToken).mockRejectedValueOnce(new UserFacingRequestError("network"));
  vi.mocked(loadPersonalTokens)
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([token("lost")]);
  await act(async () => root.render(page()));
  await click("Создать", host, true);
  expect(host.textContent).toContain("Сервер не подтвердил операцию");
  expect(button("Создать").disabled).toBe(true);
  expect(button("Создать", projectPanel()).disabled).toBe(false);
  await click("Повторить загрузку");
  expect(createPersonalToken).toHaveBeenCalledTimes(1);
  expect(host.textContent).toContain("test-lost");
  expect(host.querySelector(".project-settings__secret")).toBeNull();
  expect(button("Создать").disabled).toBe(false);
});

it("keeps personal and project permissions independent in both directions", async () => {
  vi.mocked(loadProjectSettingsFromApi).mockRejectedValueOnce(
    new UserFacingRequestError("http", 403)
  );
  vi.mocked(createPersonalToken).mockResolvedValueOnce(issued("personal"));
  await act(async () => root.render(page()));
  expect(host.querySelector('[aria-label="API токены проекта"]')).toBeNull();
  await click("Создать");
  expect(host.textContent).toContain("once-personal");
  expect(createProjectSettingsApiToken).not.toHaveBeenCalled();
  vi.mocked(loadPersonalTokens).mockRejectedValueOnce(new UserFacingRequestError("http", 403));
  await click("Повторить загрузку");
  expect(button("Создать").disabled).toBe(true);
  expect(button("Создать", projectPanel()).disabled).toBe(false);
  expect(host.textContent).not.toContain("once-personal");
});

it("does not restore secrets on tab changes or late create responses", async () => {
  const create = deferred<ReturnType<typeof issued>>();
  vi.mocked(createPersonalToken)
    .mockResolvedValueOnce(issued("first"))
    .mockReturnValueOnce(create.promise);
  await act(async () => root.render(page()));
  await click("Создать");
  expect(host.textContent).toContain("once-first");
  await act(async () => root.render(page("visibility")));
  await act(async () => root.render(page()));
  expect(host.textContent).not.toContain("once-first");
  await click("Создать");
  await act(async () => root.render(page("visibility")));
  await act(async () => create.resolve(issued("late")));
  await act(async () => root.render(page()));
  expect(host.textContent).not.toContain("once-late");
});

it("shares the personal mutation flow with the profile without sharing its secret", async () => {
  const create = deferred<ReturnType<typeof issued>>();
  const busy = vi.fn();
  const unauthorized = vi.fn();
  vi.mocked(loadPersonalTokens)
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([])
    .mockResolvedValue([token("profile")]);
  vi.mocked(createPersonalToken).mockReturnValueOnce(create.promise);
  await act(async () =>
    root.render(
      <>
        <div id="account">
          <ProfileTokens busy={false} onBusyChange={busy} onUnauthorized={unauthorized} />
        </div>
        <PersonalTokensPanel />
      </>
    )
  );
  const account = host.querySelector("#account")!;
  await click("Создать токен", account);
  account.querySelector<HTMLInputElement>("input[name=name]")!.value = "Profile";
  const form = account.querySelector("form")!;
  await act(async () => {
    form.requestSubmit();
    form.requestSubmit();
  });
  expect(createPersonalToken).toHaveBeenCalledTimes(1);
  expect(busy).toHaveBeenCalledWith(true);
  await act(async () => create.resolve(issued("profile")));
  expect(busy).toHaveBeenLastCalledWith(false);
  expect(account.textContent).toContain("once-profile");
  expect(host.querySelector(".project-settings__panel")?.textContent).not.toContain("once-profile");
  expect(button("Отозвать личный токен test-profile").disabled).toBe(false);
  await click("Отозвать личный токен test-profile");
  expect(host.textContent).not.toContain("once-profile");
  expect(unauthorized).not.toHaveBeenCalled();
});

it("keeps a single project token operation in flight and updates the active count on revoke", async () => {
  const item = {
    ...demoProjectSettings.apiTokens[0]!,
    id: "p",
    name: "project",
    status: "active" as const,
    expiresAt: "2099-01-01T00:00:00Z"
  };
  const create = deferred<{ token: typeof item; secret: string }>();
  vi.mocked(createProjectSettingsApiToken).mockReturnValueOnce(create.promise);
  vi.mocked(revokeProjectSettingsApiToken).mockResolvedValueOnce({ ...item, status: "revoked" });
  await act(async () => root.render(page()));
  await click("Создать", projectPanel());
  const dialog = host.querySelector('[role="dialog"]')!;
  await click("Создать", dialog, true);
  expect(createProjectSettingsApiToken).toHaveBeenCalledTimes(1);
  expect(createProjectSettingsApiToken).toHaveBeenCalledWith(
    expect.objectContaining({ ownerSubject: project.members[0]!.email, expiresAt: "90" })
  );
  expect(button("Отмена", dialog).disabled).toBe(true);
  await act(async () => create.resolve({ token: item, secret: "project-secret" }));
  expect(host.querySelector('[role="dialog"]')).toBeNull();
  expect(host.textContent).toContain("project-secret");
  expect(host.querySelector(".project-settings__summary")?.textContent).toContain("1Токены");
  await click("Отозвать токен project", host, true);
  expect(revokeProjectSettingsApiToken).toHaveBeenCalledTimes(1);
  expect(host.textContent).not.toContain("project-secret");
  expect(host.querySelector(".project-settings__summary")?.textContent).toContain("0Токены");
  expect(createPersonalToken).not.toHaveBeenCalled();
});

it("selects an active owner by subject when display names coincide", async () => {
  const member = { ...project.members[0]!, name: "QA" };
  const members = [
    { ...member, subject: "inactive", status: "disabled" as const },
    { ...member, subject: "   " },
    { ...member, subject: "invited", status: "invited" as const },
    ...["first", "first", "second"].map((subject, index) => ({
      ...member,
      subject,
      id: "member-" + index
    }))
  ];
  vi.mocked(loadProjectSettingsFromApi).mockResolvedValue({ ...project, members });
  vi.mocked(createProjectSettingsApiToken).mockResolvedValue({
    token: demoProjectSettings.apiTokens[0]!,
    secret: "test-secret"
  });
  await act(async () => root.render(page()));
  await click("Создать", projectPanel());
  const dialog = host.querySelector('[role="dialog"]')!;
  const owner = dialog.querySelector("select")!;
  expect(Array.from(owner.options, (o) => o.value)).toEqual(["first", "second"]);
  expect(Array.from(owner.options, (o) => o.textContent)).toEqual(["QA — first", "QA — second"]);
  act(() => {
    owner.value = "second";
    owner.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await click("Создать", dialog);
  expect(createProjectSettingsApiToken).toHaveBeenCalledWith(
    expect.objectContaining({ ownerSubject: "second" })
  );
});

it("never assigns a token to a demo owner when the project has no active members", async () => {
  vi.mocked(loadProjectSettingsFromApi).mockResolvedValue({ ...project, members: [] });
  await act(async () => root.render(page()));
  expect(button("Создать", projectPanel()).disabled).toBe(true);
  expect(projectPanel().textContent).toContain("нужен активный участник проекта");
  expect(createProjectSettingsApiToken).not.toHaveBeenCalled();
});

it("does not keep a stale project create dialog after lost confirmation", async () => {
  vi.mocked(createProjectSettingsApiToken).mockRejectedValueOnce(
    new UserFacingRequestError("http", 503)
  );
  await act(async () => root.render(page()));
  await click("Создать", projectPanel());
  await click("Создать", host.querySelector('[role="dialog"]')!, true);
  expect(host.querySelector('[role="dialog"]')).toBeNull();
  expect(host.textContent).toContain("Сервер не подтвердил операцию");
  expect(button("Создать", projectPanel()).disabled).toBe(true);
  await click("Повторить загрузку");
  expect(createProjectSettingsApiToken).toHaveBeenCalledTimes(1);
  expect(button("Создать", projectPanel()).disabled).toBe(false);
});

it("keeps exactly one live secret through generated create, dismiss, revoke, error and refresh sequences", async () => {
  const items = new Map<string, PersonalApiToken>();
  let seed = 0x834873;
  const next = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 12;
  let activeSecret: string | undefined;
  let posts = 0;
  let deletes = 0;
  vi.mocked(loadPersonalTokens).mockImplementation(async () => [...items.values()]);
  await act(async () => root.render(<PersonalTokensPanel />));
  for (let step = 0; step < 48; step++) {
    const operation = next() % 6;
    const active = [...items.values()].filter((item) => item.status === "active");
    if (operation <= 1 || active.length === 0) {
      const current = issued(String(step));
      vi.mocked(createPersonalToken).mockResolvedValueOnce(current);
      await click("Создать", host, true);
      items.set(current.token.id, current.token);
      activeSecret = current.token.id;
      posts++;
    } else if (operation === 2) {
      const target = active[next() % active.length]!;
      await click("Отозвать личный токен " + target.name, host, true);
      if (activeSecret === target.id) activeSecret = undefined;
      items.set(target.id, revoked(target.id));
      deletes++;
    } else if (operation === 3 && activeSecret) {
      await click("Скрыть значение токена");
      activeSecret = undefined;
    } else if (operation === 4) {
      vi.mocked(createPersonalToken).mockRejectedValueOnce(new UserFacingRequestError("http", 403));
      await click("Создать", host, true);
      activeSecret = undefined;
      posts++;
      expect(host.querySelector('[role="alert"]')?.textContent).toContain("нет прав");
    } else {
      await act(async () => {
        window.dispatchEvent(new Event("testhistory-personal-tokens-changed"));
      });
      activeSecret = undefined;
    }
    expect(createPersonalToken).toHaveBeenCalledTimes(posts);
    expect(revokePersonalToken).toHaveBeenCalledTimes(deletes);
    const displayed = Array.from(
      host.querySelectorAll(".project-settings__secret code"),
      (code) => code.textContent
    );
    expect(displayed, "step " + step).toEqual(activeSecret ? ["once-" + activeSecret] : []);
    expect(host.querySelectorAll(".project-settings__table-row")).toHaveLength(items.size);
    for (const entry of items.values()) {
      expect(button("Отозвать личный токен " + entry.name).disabled).toBe(
        entry.status === "revoked"
      );
    }
  }
});
