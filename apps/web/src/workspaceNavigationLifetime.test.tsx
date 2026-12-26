// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ConfirmDeleteDialog, QuarantineDialog } from "./AppDialogs.js";
import { demoM1Workspace } from "./testSupport/m1WorkspaceMock.js";
import { resolveLaunchResultId, type M1Workspace } from "./m1Workspace.js";
import { useResultNavigation } from "./useResultNavigation.js";
import { useWorkspaceActions } from "./useWorkspaceActions.js";
import {
  deleteDefectFromApi,
  deleteLaunchFromApi,
  quarantineResultFromApi,
  removeResultFromQuarantineApi,
  unlinkResultFromDefectApi,
  type DefectDispositionReceipt,
  type LaunchDeletionReceipt,
  type ResultQuarantineReceipt
} from "./workspaceMutations.js";
import type { WorkspaceRoute } from "./workspaceRouting.js";

vi.mock("./m1Workspace.js", async (actual) => ({
  ...(await actual<typeof import("./m1Workspace.js")>()),
  resolveLaunchResultId: vi.fn()
}));
vi.mock("./workspaceMutations.js", () => ({
  deleteDefectFromApi: vi.fn(),
  deleteLaunchFromApi: vi.fn(),
  quarantineResultFromApi: vi.fn(),
  removeResultFromQuarantineApi: vi.fn(),
  unlinkResultFromDefectApi: vi.fn()
}));

const setApiState = vi.fn();
const setRoute = vi.fn();
const setSelectedId = vi.fn();
const setWorkspace = vi.fn();
const refreshWorkspace = vi.fn();
const route: WorkspaceRoute = { mode: "launch", launchId: "l" };
let actions: ReturnType<typeof useWorkspaceActions>;
let open: ReturnType<typeof useResultNavigation>;
let root: Root;

const form = { reason: " check ", defectId: " d ", creator: "", taskId: "" };
const quarantine: ResultQuarantineReceipt = {
  kind: "result-quarantine",
  mute: {
    id: "m",
    status: "active",
    origin: { type: "actor", actorId: "user" },
    reason: "check",
    affectedTestIds: ["tc"],
    mutedAt: "now"
  }
};
const archived: DefectDispositionReceipt = {
  kind: "defect-disposition",
  event: {
    id: "e",
    projectId: "p",
    actorId: "user",
    defectId: "d",
    action: "archived",
    occurrences: [{ launchId: "l", resultUuid: "r" }],
    occurredAt: "now",
    reason: "check"
  }
};
const deleted: LaunchDeletionReceipt = {
  kind: "launch-deletion",
  projectId: "p",
  launchId: "l",
  removed: { artifacts: 0, historyVersions: 0, launches: 1, uploadJobs: 0, uploadSessions: 0 }
};

function workspaceFor(projectId: string, current: WorkspaceRoute, muted = false): M1Workspace {
  const isDefect = current.mode === "defects";
  const result = {
    ...demoM1Workspace.results[0]!,
    name: current.launchId ?? "Defect",
    id: isDefect ? (current.defectId ?? "d") : (current.resultId ?? "r"),
    launchId: current.launchId ?? "l",
    muted,
    status: "failed" as const,
    issues: ["d"],
    defect: "d"
  };
  if (!muted) delete result.defectMute;
  else
    result.defectMute = {
      id: "m",
      scope: "defect",
      reason: "check",
      actor: "user",
      affectedTestCaseIds: ["tc"],
      mutedAt: "now"
    };
  return {
    ...demoM1Workspace,
    projectId,
    results: [result],
    ...(isDefect ? { selectedDefectDetail: result } : { selectedResultDetail: result })
  };
}

function pendingRead<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((accept, fail) => {
    resolve = accept;
    reject = fail;
  });
  return { promise, resolve, reject };
}

function Harness({
  projectId,
  userId = "user",
  current = route,
  muted = false,
  selectedId = "r"
}: {
  projectId: string;
  userId?: string;
  current?: WorkspaceRoute;
  muted?: boolean;
  selectedId?: string;
}) {
  const workspace = workspaceFor(projectId, current, muted);
  actions = useWorkspaceActions({
    userId,
    projectId,
    route: current,
    setRoute,
    refreshWorkspace,
    selectedId,
    setSelectedId,
    setApiState,
    workspace,
    setWorkspace
  });
  open = useResultNavigation(current, setRoute, workspace, setSelectedId, userId);
  return (
    <>
      <ConfirmDeleteDialog
        request={actions.confirmDeleteRequest}
        onConfirm={actions.confirmDelete}
        onCancel={actions.closeDialog}
      />
      <QuarantineDialog
        request={actions.quarantineRequest}
        onConfirm={actions.applyQuarantineResult}
        onCancel={actions.closeDialog}
      />
    </>
  );
}

afterEach(async () => {
  await act(async () => root.unmount());
  vi.resetAllMocks();
});

describe("workspace operations across navigation", () => {
  it("drops late link resolutions after a new selection, route, account or project", async () => {
    root = createRoot(document.createElement("div"));
    const resolve = vi.mocked(resolveLaunchResultId);
    for (const mode of ["selection", "route", "account", "project"]) {
      await act(async () => root.render(<Harness projectId="p" />));
      const pending = pendingRead<string>();
      resolve.mockReturnValueOnce(pending.promise);
      open("stale", "l", "c");
      const signal = resolve.mock.lastCall?.[3];
      expect(signal?.aborted).toBe(false);
      if (mode === "selection") open("current", "l");
      if (mode === "route")
        await act(async () => root.render(<Harness projectId="p" current={{ mode: "case" }} />));
      if (mode === "account")
        await act(async () => root.render(<Harness projectId="p" userId="new" />));
      if (mode === "project") await act(async () => root.render(<Harness projectId="other" />));
      expect(signal?.aborted).toBe(true);
      await act(async () => pending.resolve("stale"));
      expect(setRoute).toHaveBeenCalledTimes(1);
      expect(setSelectedId).toHaveBeenCalledExactlyOnceWith("current");
    }
  });

  it("uses the last resolved link and only falls back to the requested result on a read error", async () => {
    root = createRoot(document.createElement("div"));
    await act(async () => root.render(<Harness projectId="p" />));
    vi.mocked(resolveLaunchResultId)
      .mockResolvedValueOnce("correct")
      .mockRejectedValueOnce(new Error("network"));
    await act(async () => open("r", "l", "c"));
    expect(setRoute).toHaveBeenLastCalledWith(expect.objectContaining({ resultId: "correct" }));
    await act(async () => open("r2", "l", "c"));
    expect(setRoute).toHaveBeenLastCalledWith(expect.objectContaining({ resultId: "r2" }));
  });

  for (const fails of [false, true]) {
    it(
      "ignores an old mutation even after switching back to its original project, failure=" + fails,
      async () => {
        root = createRoot(document.createElement("div"));
        await act(async () => root.render(<Harness projectId="p" />));
        const pending = pendingRead<Awaited<ReturnType<typeof deleteLaunchFromApi>>>();
        vi.mocked(deleteLaunchFromApi).mockReturnValueOnce(pending.promise);
        await act(async () => actions.deleteLaunch("l"));
        await act(async () => actions.confirmDelete());
        expect(deleteLaunchFromApi).toHaveBeenCalledTimes(1);
        await act(async () => root.render(<Harness projectId="other" />));
        await act(async () => root.render(<Harness projectId="p" />));
        await act(async () => {
          if (fails) pending.reject(new Error("network"));
          else pending.resolve(deleted);
        });
        for (const setter of [setApiState, setRoute, setSelectedId, setWorkspace])
          expect(setter).not.toHaveBeenCalled();
      }
    );
  }

  it("invalidates both dialogs and their callbacks on generated navigation sequences", async () => {
    const host = document.createElement("div");
    root = createRoot(host);
    const initial: WorkspaceRoute = { ...route, resultId: "r" };
    const transitions = [
      <Harness projectId="p" current={{ ...initial, launchId: "another" }} />,
      <Harness projectId="p" current={{ ...initial, resultId: "other" }} />,
      <Harness projectId="p" current={{ ...initial, resultTab: "history" }} />,
      <Harness projectId="p" current={{ mode: "case", testCaseId: "r" }} />,
      <Harness projectId="p" current={initial} userId="other" />,
      <Harness projectId="other" current={initial} />
    ];
    for (const openDialog of [
      () => actions.toggleMuteResult("r"),
      () => actions.unlinkResultDefect("r", "d"),
      () => actions.deleteLaunch("l")
    ]) {
      for (const transition of transitions) {
        await act(() => root.render(<Harness projectId="p" current={initial} />));
        await act(openDialog);
        const stale = actions;
        await act(() => root.render(<Harness projectId="p" current={{ ...initial }} />));
        expect(host.querySelectorAll('[role="dialog"]')).toHaveLength(1);
        await act(() => root.render(transition));
        expect(host.querySelector('[role="dialog"]')).toBeNull();
        await act(() => root.render(<Harness projectId="p" current={initial} />));
        await act(openDialog);
        await act(async () => {
          stale.confirmDelete();
          await stale.applyQuarantineResult(form);
          stale.closeDialog();
        });
        expect(host.querySelectorAll('[role="dialog"]')).toHaveLength(1);
        await act(() => actions.closeDialog());
        expect(host.querySelector('[role="dialog"]')).toBeNull();
        for (const send of [
          deleteLaunchFromApi,
          quarantineResultFromApi,
          unlinkResultFromDefectApi
        ])
          expect(send).not.toHaveBeenCalled();
      }
    }
  });

  it("discards late successes and failures after a route change, including a round trip", async () => {
    root = createRoot(document.createElement("div"));
    const operations = [
      { start: () => actions.deleteLaunch("l"), send: deleteLaunchFromApi },
      { start: () => actions.unlinkResultDefect("r", "d"), send: unlinkResultFromDefectApi },
      { start: () => actions.toggleMuteResult("r"), send: quarantineResultFromApi },
      { start: () => actions.toggleMuteResult("r"), send: removeResultFromQuarantineApi },
      { start: () => actions.deleteDefect("d"), send: deleteDefectFromApi }
    ];
    for (const { start, send } of operations) {
      for (const returns of [false, true]) {
        for (const fails of [false, true]) {
          vi.clearAllMocks();
          const gate = pendingRead<void>();
          const afterGate =
            <T,>(value: T) =>
            async () => {
              await gate.promise;
              return value;
            };
          vi.mocked(deleteLaunchFromApi).mockImplementation(afterGate(deleted));
          vi.mocked(deleteDefectFromApi).mockImplementation(afterGate(archived));
          vi.mocked(quarantineResultFromApi).mockImplementation(afterGate(quarantine));
          vi.mocked(removeResultFromQuarantineApi).mockImplementation(afterGate(quarantine.mute));
          vi.mocked(unlinkResultFromDefectApi).mockImplementation(
            afterGate({
              ...archived,
              event: { ...archived.event, action: "result_unlinked" as const }
            })
          );
          const defect = send === deleteDefectFromApi;
          const current: WorkspaceRoute = defect
            ? { mode: "defects", defectId: "d" }
            : { ...route, resultId: "r" };
          const next: WorkspaceRoute = defect
            ? { mode: "defects", defectId: "other" }
            : send === deleteLaunchFromApi
              ? { mode: "case", testCaseId: "c" }
              : { ...current, launchId: "other" };
          const initial = (
            <Harness
              projectId="p"
              current={current}
              muted={send === removeResultFromQuarantineApi}
            />
          );
          await act(() => root.render(initial));
          await act(start);
          await act(() => {
            if (actions.quarantineRequest) void actions.applyQuarantineResult(form);
            else actions.confirmDelete();
          });
          expect(send).toHaveBeenCalledTimes(1);
          await act(() => root.render(<Harness projectId="p" current={next} />));
          expect(actions.quarantineRequest).toBeUndefined();
          expect(actions.confirmDeleteRequest).toBeUndefined();
          if (returns) await act(() => root.render(initial));
          await act(async () => {
            if (fails) gate.reject(new Error("network"));
            else gate.resolve();
          });
          for (const setter of [
            setApiState,
            setRoute,
            setSelectedId,
            setWorkspace,
            refreshWorkspace
          ])
            expect(setter).not.toHaveBeenCalled();
        }
      }
    }
  });

  it("keeps the original launch and UUID on a single submission, even with repeated clicks", async () => {
    root = createRoot(document.createElement("div"));
    const current: WorkspaceRoute = { ...route, launchTab: "results" };
    await act(() => root.render(<Harness projectId="p" current={current} />));
    await act(() => actions.toggleMuteResult("r"));
    expect(actions.quarantineRequest).toBeDefined();
    await act(() => root.render(<Harness projectId="p" current={current} selectedId="another" />));
    expect(actions.quarantineRequest).toBeUndefined();
    await act(() => root.render(<Harness projectId="p" current={current} />));
    await act(() => actions.toggleMuteResult("r"));
    vi.mocked(quarantineResultFromApi).mockResolvedValueOnce(quarantine);
    await act(async () => {
      await Promise.all([actions.applyQuarantineResult(form), actions.applyQuarantineResult(form)]);
    });
    expect(quarantineResultFromApi).toHaveBeenCalledExactlyOnceWith("l", "r", {
      reason: "check",
      defectId: "d"
    });
    expect(actions.quarantineRequest).toBeUndefined();
    const updated = setWorkspace.mock.lastCall?.[0](workspaceFor("p", current));
    expect(updated.results[0].defectMute.id).toBe("m");
    expect(updated.selectedResultDetail.defectMute.id).toBe("m");
  });

  it.each([true, false])(
    "clears the archived defect and reloads the list, explicit route=%s",
    async (explicit) => {
      root = createRoot(document.createElement("div"));
      const current: WorkspaceRoute = { mode: "defects", defectId: explicit ? "d" : undefined };
      vi.mocked(deleteDefectFromApi).mockResolvedValueOnce(archived);
      await act(() => root.render(<Harness projectId="p" current={current} />));
      await act(() => actions.deleteDefect("d"));
      await act(async () => {
        actions.confirmDelete();
        actions.confirmDelete();
      });
      expect(deleteDefectFromApi).toHaveBeenCalledExactlyOnceWith("p", "d");
      const updated = setWorkspace.mock.lastCall?.[0](workspaceFor("p", current));
      expect(updated.results).toEqual([]);
      expect(updated.selectedDefectDetail).toBeUndefined();
      if (explicit) expect(setRoute).toHaveBeenCalledExactlyOnceWith({ mode: "defects" }, true);
      else expect(setRoute).not.toHaveBeenCalled();
      expect(refreshWorkspace).toHaveBeenCalledTimes(explicit ? 0 : 1);
    }
  );
});
