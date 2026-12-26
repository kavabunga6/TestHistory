// @vitest-environment jsdom

import { act, type Dispatch, type SetStateAction } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { ApiState } from "./api.js";
import type { M1Workspace } from "./m1WorkspaceTypes.js";
import { useWorkspaceData } from "./useWorkspaceData.js";
import { UserFacingRequestError } from "./userFacingErrors.js";
import type { WorkspaceRoute } from "./workspaceRouting.js";

const { loadM1WorkspaceMock, loadLaunchResultDetailMock } = vi.hoisted(() => ({
  loadM1WorkspaceMock: vi.fn(),
  loadLaunchResultDetailMock: vi.fn()
}));

vi.mock("./m1Workspace.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./m1Workspace.js")>()),
  loadM1Workspace: loadM1WorkspaceMock,
  loadLaunchResultDetail: loadLaunchResultDetailMock
}));

let container: HTMLDivElement | undefined;
let root: Root | undefined;

afterEach(async () => {
  if (root !== undefined) {
    await act(async () => root?.unmount());
  }
  container?.remove();
  container = undefined;
  root = undefined;
  loadM1WorkspaceMock.mockReset();
  loadLaunchResultDetailMock.mockReset();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("useWorkspaceData", () => {
  it("does not hydrate unrelated launches for project-owned screens", async () => {
    const { render } = catalogHarness();
    for (const mode of ["projects", "settings", "automation", "runs"] as const) {
      await render({ mode });
    }
    expect(loadM1WorkspaceMock).not.toHaveBeenCalled();
    expect(loadLaunchResultDetailMock).not.toHaveBeenCalled();
  });

  it("cancels generated navigation sequences and ignores all late successes", async () => {
    const pending = Array.from({ length: 14 }, () => deferred<M1Workspace>());
    for (const read of pending) loadM1WorkspaceMock.mockReturnValueOnce(read.promise);
    const { render, field } = catalogHarness();
    const signals: AbortSignal[] = [];
    for (const index of pending.keys()) {
      const id = "case-" + ((index * 7) % 11);
      await render({ mode: "case", testCaseId: id });
      signals.push(loadM1WorkspaceMock.mock.lastCall?.[0].signal);
      expect(signals.filter((signal) => !signal.aborted)).toHaveLength(1);
      expect(field("selection")).toBe(id);
      expect(field("case-detail")).toBe("");
    }
    const current = field("selection")!;
    await act(async () => {
      pending.pop()!.resolve({
        ...workspaceWithResult(current),
        selectedTestCaseDetail: workspaceWithResult(current).results[0]!
      });
    });
    for (const read of pending.reverse()) {
      await act(async () => {
        read.resolve(workspaceWithResult("stale"));
        await read.promise;
      });
      expect(field("case-detail")).toBe(current);
    }
    const last = deferred<M1Workspace>();
    loadM1WorkspaceMock.mockReturnValueOnce(last.promise);
    await render({ mode: "case", testCaseId: "last" });
    const signal = loadM1WorkspaceMock.mock.lastCall?.[0].signal;
    await act(async () => root?.unmount());
    root = undefined;
    expect(signal.aborted).toBe(true);
    last.resolve(workspaceWithResult("unmounted"));
  });

  it("supersedes in-flight result reads without refetching a settled page", async () => {
    const pending = deferred<M1Workspace>();
    const detail = deferred<M1Workspace["results"][number]>();
    loadM1WorkspaceMock
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValueOnce(workspaceWithLaunchResult("second"));
    loadLaunchResultDetailMock
      .mockReturnValueOnce(detail.promise)
      .mockResolvedValueOnce(workspaceWithResult("fourth").results[0]);
    container = document.createElement("div");
    root = createRoot(container);
    const show = (resultId: string) =>
      act(async () => {
        root?.render(
          <PaginationHarness route={{ mode: "launch", launchId: "launch-1", resultId }} />
        );
      });
    await show("first");
    const first = loadM1WorkspaceMock.mock.lastCall?.[0].signal;
    await show("second");
    expect(first.aborted).toBe(true);
    expect(loadM1WorkspaceMock.mock.lastCall?.[0].preferredResultId).toBe("second");
    await show("third");
    const third = loadLaunchResultDetailMock.mock.lastCall?.[3];
    await show("fourth");
    expect(third.aborted).toBe(true);
    expect(loadM1WorkspaceMock).toHaveBeenCalledTimes(2);
    await act(async () => {
      pending.resolve(workspaceWithLaunchResult("first"));
      detail.resolve(workspaceWithResult("third").results[0]!);
    });
    expect(container.querySelector("[data-field='selected-detail']")?.textContent).toBe("fourth");
  });

  it("refreshes the workspace when authentication is restored", async () => {
    loadM1WorkspaceMock
      .mockResolvedValueOnce(workspaceWithResult("anonymous-result"))
      .mockResolvedValueOnce(workspaceWithResult("authenticated-result"));
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);

    await act(async () => {
      root?.render(<Harness route={{ mode: "launch" }} />);
    });
    await act(async () => {
      root?.render(<Harness authenticationIdentity="admin" route={{ mode: "launch" }} />);
    });

    expect(loadM1WorkspaceMock).toHaveBeenCalledTimes(2);
    expect(container.textContent).toContain("authenticated-result");
  });

  it("clears a stale workspace error after a successful refresh", async () => {
    const setApiState = vi.fn<Dispatch<SetStateAction<ApiState>>>();
    loadM1WorkspaceMock.mockResolvedValue(workspaceWithResult("restored-result"));
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);

    await act(async () => {
      root?.render(<Harness route={{ mode: "launch" }} setApiState={setApiState} />);
    });

    const update = setApiState.mock.calls.at(-1)?.[0];
    expect(typeof update).toBe("function");
    expect((update as (state: ApiState) => ApiState)({ loading: false, error: "offline" })).toEqual(
      {
        loading: false
      }
    );
    expect(container.textContent).toContain("restored-result");
  });

  it("does not let a slow launches request erase test cases after navigation", async () => {
    const launchRequest = deferred<M1Workspace>();
    const testCaseRequest = deferred<M1Workspace>();
    loadM1WorkspaceMock
      .mockReturnValueOnce(launchRequest.promise)
      .mockReturnValueOnce(testCaseRequest.promise);
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);

    await act(async () => {
      root?.render(<Harness route={{ mode: "launch" }} />);
    });
    await act(async () => {
      root?.render(<Harness route={{ mode: "case" }} />);
    });
    expect(loadM1WorkspaceMock).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ routeScope: "test-case-list" })
    );
    await act(async () => {
      testCaseRequest.resolve(workspaceWithResult("case-1"));
      await testCaseRequest.promise;
    });
    expect(container.textContent).toContain("case-1");

    await act(async () => {
      launchRequest.resolve(workspaceWithResult("launch-result"));
      await launchRequest.promise;
    });

    expect(container.textContent).toContain("case-1");
    expect(container.textContent).not.toContain("launch-result");
  });

  it("loads the selected project and ignores a slower response for the old project", async () => {
    const oldProjectRequest = deferred<M1Workspace>();
    const newProjectRequest = deferred<M1Workspace>();
    loadM1WorkspaceMock
      .mockReturnValueOnce(oldProjectRequest.promise)
      .mockReturnValueOnce(newProjectRequest.promise);
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);

    await act(async () => {
      root?.render(<Harness projectId="project-old" route={{ mode: "launch" }} />);
    });
    await act(async () => {
      root?.render(<Harness projectId="project-new" route={{ mode: "launch" }} />);
    });

    expect(loadM1WorkspaceMock).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ projectId: "project-new" })
    );
    await act(async () => {
      newProjectRequest.resolve(workspaceWithResult("new-result"));
      await newProjectRequest.promise;
    });
    await act(async () => {
      oldProjectRequest.resolve(workspaceWithResult("old-result"));
      await oldProjectRequest.promise;
    });

    expect(container.textContent).toContain("new-result");
    expect(container.textContent).not.toContain("old-result");
  });

  it("keeps the current result page while hydrating a selected result on demand", async () => {
    const pageWorkspace = workspaceWithLaunchResult("result-26");
    const point = {
      launchId: "launch-1",
      resultUuid: "result-26",
      launchName: "Launch",
      startedAt: "2026-01-02T10:00:00Z",
      duration: "1s",
      status: "passed",
      retry: false,
      flaky: false,
      attempt: 2
    };
    loadM1WorkspaceMock.mockResolvedValue(pageWorkspace);
    loadLaunchResultDetailMock
      .mockResolvedValueOnce({
        ...pageWorkspace.results[0],
        history: ["failed", "passed"],
        historyPoints: [{ ...point, resultUuid: "result-25", attempt: 1, status: "failed" }, point],
        retryAttempts: [
          { attempt: 1, final: false },
          { attempt: 2, final: true }
        ],
        steps: [{ name: "Deep selected step", status: "passed", duration: "12ms" }]
      })
      .mockResolvedValueOnce({
        ...pageWorkspace.results[0],
        id: "result-99",
        steps: [{ name: "Outside page step", status: "passed", duration: "8ms" }]
      })
      .mockResolvedValueOnce({
        ...pageWorkspace.results[0],
        historyPoints: [{ ...point, launchId: "" }],
        retryAttempts: []
      });
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);

    await act(async () => {
      root?.render(<PaginationHarness route={{ mode: "launch", launchId: "launch-1" }} />);
    });
    expect(loadM1WorkspaceMock).toHaveBeenCalledWith(
      expect.objectContaining({ resultPageSize: 25, routeScope: "launch-detail" })
    );

    await act(async () => {
      container?.querySelector<HTMLButtonElement>("[data-action='next-page']")?.click();
    });
    expect(loadM1WorkspaceMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ resultPageSize: 25, resultPageCursor: "25" })
    );
    expect(container.querySelector("[data-field='page-index']")?.textContent).toBe("1");

    await act(async () => {
      root?.render(
        <PaginationHarness
          route={{ mode: "launch", launchId: "launch-1", resultId: "result-26" }}
        />
      );
    });
    expect(loadLaunchResultDetailMock).toHaveBeenCalledWith(
      "launch-1",
      "result-26",
      "project-1",
      expect.any(AbortSignal)
    );
    expect(loadM1WorkspaceMock).toHaveBeenCalledTimes(2);
    expect(container.querySelector("[data-field='page-index']")?.textContent).toBe("1");
    expect(container.querySelector("[data-field='step']")?.textContent).toBe("Deep selected step");
    expect(container.querySelector("[data-field='attempts']")?.textContent).toBe("2");
    expect(container.querySelector("[data-field='history']")?.textContent).toBe("failed,passed");

    await act(async () => {
      root?.render(
        <PaginationHarness
          route={{ mode: "launch", launchId: "launch-1", resultId: "result-99" }}
        />
      );
    });
    expect(loadM1WorkspaceMock).toHaveBeenCalledTimes(2);
    expect(container.querySelector("[data-field='row-count']")?.textContent).toBe("1");
    expect(container.querySelector("[data-field='selected-detail']")?.textContent).toBe(
      "result-99"
    );
    expect(container.querySelector("[data-field='page-index']")?.textContent).toBe("1");
    expect(loadLaunchResultDetailMock).toHaveBeenLastCalledWith(
      "launch-1",
      "result-99",
      "project-1",
      expect.any(AbortSignal)
    );
    await act(async () => {
      root?.render(
        <PaginationHarness
          route={{ mode: "launch", launchId: "launch-1", resultId: "result-26" }}
        />
      );
    });
    expect(loadLaunchResultDetailMock).toHaveBeenLastCalledWith(
      "launch-1",
      "result-26",
      undefined,
      expect.any(AbortSignal)
    );
    expect(container.querySelector("[data-field='attempts']")?.textContent).toBe("2");
    expect(container.querySelector("[data-field='history']")?.textContent).toBe("failed,passed");
  });

  it("keeps the page on repeated empty filters and resets it for a new status", async () => {
    loadM1WorkspaceMock.mockResolvedValue(workspaceWithLaunchResult("result-26"));
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);

    await act(async () => {
      root?.render(<PaginationHarness route={{ mode: "launch", launchId: "launch-1" }} />);
    });
    await act(async () => {
      container?.querySelector<HTMLButtonElement>("[data-action='next-page']")?.click();
    });
    expect(loadM1WorkspaceMock).toHaveBeenCalledTimes(2);

    await act(async () => {
      container?.querySelector<HTMLButtonElement>("[data-action='clear-filters']")?.click();
    });
    expect(container.querySelector("[data-field='page-index']")?.textContent).toBe("1");
    expect(loadM1WorkspaceMock).toHaveBeenCalledTimes(2);

    await act(async () => {
      container?.querySelector<HTMLButtonElement>("[data-action='filter-failed']")?.click();
    });
    expect(container.querySelector("[data-field='page-index']")?.textContent).toBe("0");
    expect(loadM1WorkspaceMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ resultPageSize: 25, resultStatusFilter: "failed" })
    );
  });

  it("preserves the filtered case page across detail, tab, refresh and back without auto-selecting a row", async () => {
    vi.useFakeTimers();
    const list = { mode: "case", caseView: "archived" } as const;
    const detail = { ...list, testCaseId: "case-125", testCaseTab: "overview" };
    const row = workspaceWithResult("case-101");
    const selected = workspaceWithResult(detail.testCaseId).results[0]!;
    loadM1WorkspaceMock.mockImplementation(async ({ preferredTestCaseId }) =>
      preferredTestCaseId
        ? {
            ...row,
            selectedTestCaseDetail: selected,
            // A background catalog change must not re-page a full-screen detail.
            testCasePage: { offset: 100, total: 99 }
          }
        : row
    );
    const { render, field, click } = catalogHarness();
    await render(list);
    expect(field("selection")).toBe("");
    await click("size-100");
    await click("search-list");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(220);
    });
    await click("next-list-page");
    const filters = {
      caseView: "archived",
      listPageCursor: "100",
      listPageSize: 100,
      listQuery: "runtime"
    };
    await render(detail);
    expect(loadM1WorkspaceMock.mock.lastCall?.[0]).toMatchObject({
      ...filters,
      routeScope: "test-case-detail",
      preferredTestCaseId: detail.testCaseId
    });
    expect(field("selection")).toBe(detail.testCaseId);
    expect(field("case-detail")).toBe(detail.testCaseId);
    const count = loadM1WorkspaceMock.mock.calls.length;
    await render({ ...detail, testCaseTab: "history" });
    expect(loadM1WorkspaceMock).toHaveBeenCalledTimes(count);
    await click("refresh");
    expect(loadM1WorkspaceMock).toHaveBeenCalledTimes(count + 1);
    expect(field("case-detail")).toBe(detail.testCaseId);
    await render(list);
    expect(loadM1WorkspaceMock.mock.lastCall?.[0]).toMatchObject({
      ...filters,
      routeScope: "test-case-list",
      preferredTestCaseId: undefined
    });
    expect(field("selection")).toBe("");
    expect(field("case-detail")).toBe("");
    expect(field("list-index")).toBe("1");
    expect(field("list-size")).toBe("100");
  });

  it("hides stale case details while navigating and settles a missing direct link before retry", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const detail = (id: string) => ({
      ...workspaceWithResult("first"),
      selectedTestCaseDetail: workspaceWithResult(id).results[0]!
    });
    const pending = deferred<M1Workspace>();
    loadM1WorkspaceMock
      .mockResolvedValueOnce(detail("old"))
      .mockReturnValueOnce(pending.promise)
      .mockRejectedValueOnce(new UserFacingRequestError("http", 404))
      .mockResolvedValueOnce(detail("requested"));
    const { render, field, click } = catalogHarness();
    await render({ mode: "case", testCaseId: "old" });
    expect(field("case-detail")).toBe("old");
    await render({ mode: "case", testCaseId: "slow" });
    expect(field("case-detail")).toBe("");
    const slowRead = loadM1WorkspaceMock.mock.lastCall?.[0].signal;
    expect(slowRead.aborted).toBe(false);
    expect(field("selection")).toBe("slow");
    expect(field("loading")).toBe("true");
    await render({ mode: "case", testCaseId: "requested" });
    expect(slowRead.aborted).toBe(true);
    expect(stableApiStateSetter).toHaveBeenLastCalledWith({
      loading: false,
      error: expect.stringContaining("не найдены")
    });
    await act(async () => {
      pending.resolve(detail("slow"));
      await pending.promise;
    });
    expect(field("selection")).toBe("requested");
    expect(field("case-detail")).toBe("");
    expect(field("loading")).toBe("false");
    await click("refresh");
    expect(field("case-detail")).toBe("requested");
    expect(field("loading")).toBe("false");
  });

  it("does not carry case page size into defects navigation or search", async () => {
    vi.useFakeTimers();
    loadM1WorkspaceMock.mockResolvedValue(workspaceWithResult("catalog-row"));
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);

    await act(async () => {
      root?.render(<CatalogPaginationHarness route={{ mode: "case" }} />);
    });
    await act(async () => {
      container?.querySelector<HTMLButtonElement>("[data-action='size-100']")?.click();
    });
    expect(loadM1WorkspaceMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ listPageSize: 100, routeScope: "test-case-list" })
    );

    await act(async () => {
      root?.render(<CatalogPaginationHarness route={{ mode: "defects" }} />);
    });
    expect(container.querySelector("[data-field='list-size']")?.textContent).toBe("25");
    await act(async () => {
      container?.querySelector<HTMLButtonElement>("[data-action='next-list-page']")?.click();
    });
    expect(loadM1WorkspaceMock).toHaveBeenLastCalledWith(
      expect.objectContaining({
        listPageSize: 25,
        listPageCursor: "25",
        routeScope: "defect-list"
      })
    );

    await act(async () => {
      container?.querySelector<HTMLButtonElement>("[data-action='search-list']")?.click();
      await vi.advanceTimersByTimeAsync(220);
    });
    expect(container.querySelector("[data-field='list-size']")?.textContent).toBe("25");
    expect(container.querySelector("[data-field='list-index']")?.textContent).toBe("0");
    expect(loadM1WorkspaceMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ listPageSize: 25, listQuery: "runtime", routeScope: "defect-list" })
    );

    await act(async () => {
      container?.querySelector<HTMLButtonElement>("[data-action='thql-list']")?.click();
      await vi.advanceTimersByTimeAsync(220);
    });
    expect(loadM1WorkspaceMock.mock.lastCall?.[0]).toMatchObject({
      listPageSize: 25,
      routeScope: "defect-list"
    });
    expect(loadM1WorkspaceMock.mock.lastCall?.[0]).not.toHaveProperty("listQuery");
  });
});

const stableApiStateSetter = vi.fn<Dispatch<SetStateAction<ApiState>>>();

function PaginationHarness({ route }: { route: WorkspaceRoute }) {
  const { workspace, resultPageIndex, setResultPageIndex, setResultQuery, setResultStatusFilter } =
    useWorkspaceData(route, stableApiStateSetter, undefined, "project-1");
  return (
    <div>
      <button data-action="next-page" type="button" onClick={() => setResultPageIndex(1)}>
        Next page
      </button>
      <button
        data-action="clear-filters"
        type="button"
        onClick={() => {
          setResultQuery("");
          setResultStatusFilter(undefined);
        }}
      >
        Clear filters
      </button>
      <button
        data-action="filter-failed"
        type="button"
        onClick={() => setResultStatusFilter("failed")}
      >
        Failed
      </button>
      <output data-field="page-index">{resultPageIndex}</output>
      <output data-field="row-count">{workspace.results.length}</output>
      <output data-field="selected-detail">{workspace.selectedResultDetail?.id}</output>
      <output data-field="attempts">{workspace.selectedResultDetail?.retryAttempts?.length}</output>
      <output data-field="history">{workspace.selectedResultDetail?.history.join(",")}</output>
      <output data-field="step">{workspace.results[0]?.steps[0]?.name}</output>
    </div>
  );
}

function catalogHarness() {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  return {
    render: (route: WorkspaceRoute) =>
      act(async () => {
        root?.render(<CatalogPaginationHarness route={route} />);
      }),
    field: (name: string) => container?.querySelector(`[data-field='${name}']`)?.textContent,
    click: (action: string) =>
      act(async () => {
        container?.querySelector<HTMLButtonElement>(`[data-action='${action}']`)?.click();
      })
  };
}

function CatalogPaginationHarness({ route }: { route: WorkspaceRoute }) {
  const {
    listPageIndex,
    listPageSize,
    setListPageIndex,
    setListPageSize,
    setListQuery,
    refreshWorkspace,
    selectedId,
    workspace,
    workspaceLoading
  } = useWorkspaceData(route, stableApiStateSetter, undefined, "project-1");
  return (
    <div>
      <button data-action="size-100" onClick={() => setListPageSize(100)} type="button">
        100 per page
      </button>
      <button data-action="next-list-page" onClick={() => setListPageIndex(1)} type="button">
        Next page
      </button>
      <button data-action="search-list" onClick={() => setListQuery("runtime")} type="button">
        Search
      </button>
      <button
        data-action="thql-list"
        onClick={() => setListQuery('status = "failed"')}
        type="button"
      >
        THQL
      </button>
      <output data-field="list-size">{listPageSize}</output>
      <output data-field="list-index">{listPageIndex}</output>
      <button data-action="refresh" type="button" onClick={() => void refreshWorkspace()}>
        Refresh
      </button>
      <output data-field="selection">{selectedId}</output>
      <output data-field="case-detail">{workspace.selectedTestCaseDetail?.id}</output>
      <output data-field="loading">{String(workspaceLoading)}</output>
    </div>
  );
}

function Harness({
  authenticationIdentity,
  projectId,
  route,
  setApiState = vi.fn<Dispatch<SetStateAction<ApiState>>>()
}: {
  authenticationIdentity?: string;
  projectId?: string;
  route: WorkspaceRoute;
  setApiState?: Dispatch<SetStateAction<ApiState>>;
}) {
  const { workspace } = useWorkspaceData(route, setApiState, authenticationIdentity, projectId);
  return <div>{workspace.results.map((result) => result.id).join(",")}</div>;
}

function workspaceWithResult(id: string): M1Workspace {
  return {
    launch: {
      branch: "develop",
      build: "1",
      environment: "test",
      name: "Launch",
      owner: "QA",
      started: "now"
    },
    launchItems: [],
    results: [
      {
        allureId: id,
        caseType: "automated",
        customFields: [],
        duration: "1s",
        history: ["passed"],
        id,
        issues: [],
        layer: "E2E",
        links: [],
        members: [],
        muted: false,
        name: id,
        owner: "QA",
        severity: "normal",
        status: "passed",
        steps: [],
        suite: "Suite",
        tags: [],
        testKeys: [],
        workflow: "Ready"
      }
    ]
  };
}

function workspaceWithLaunchResult(id: string): M1Workspace {
  return {
    ...workspaceWithResult(id),
    projectId: "project-1",
    launchItems: [
      {
        id: "launch-1",
        name: "Launch",
        state: "closed",
        metadata: [],
        defects: 0,
        members: 0,
        counters: { passed: 1, failed: 0, broken: 0, skipped: 0, unknown: 0, muted: 0 }
      }
    ]
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((promiseResolve) => {
    resolve = promiseResolve;
  });
  return { promise, resolve };
}
