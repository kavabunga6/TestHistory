// @vitest-environment jsdom

import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { ResultAttachment } from "../m1Workspace.js";
import { demoM1Workspace } from "../testSupport/m1WorkspaceMock.js";
import {
  readyAttachmentPreviewRetention,
  readyAttachmentPreviewRetentionSchedule
} from "../surfaceReadiness.retentionFixtures.js";
import { AttachmentList } from "./LaunchesResultAttachments.js";
import { ResultReport } from "./LaunchesResultReport.js";

describe("result step attachments", () => {
  let root: Root | undefined;
  let container: HTMLDivElement | undefined;

  afterEach(() => {
    act(() => root?.unmount());
    container?.remove();
    root = undefined;
    container = undefined;
    vi.unstubAllGlobals();
  });

  it("only exposes the bounded, redacted log after expanding the actual attachments tab", async () => {
    container = document.createElement("div");
    root = createRoot(container);
    const result = demoM1Workspace.results[0]!;
    const log = result.attachments!.find(
      (attachment) => attachment.preview?.body.type === "redacted-text"
    )!;
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    act(() =>
      root!.render(
        <ResultReport result={result} routeTab="attachments" onSelectResult={undefined} />
      )
    );
    const details = Array.from(container.querySelectorAll("details")).find((item) =>
      item.textContent?.includes(log.name)
    );
    expect(container.textContent).not.toContain("credential redacted");
    await toggle(details!, true);
    expect(container.textContent).toContain("credential redacted");
    expect(container.innerHTML).not.toMatch(
      /token=|super-secret|storageKey|signedUrl|rawPayload|C:\\|\/Users\//
    );
    expect(fetchMock).not.toHaveBeenCalled();
    await toggle(details!, false);
    expect(container.textContent).not.toContain("credential redacted");
  });

  it("loads the selected closed launch's retention only on demand and cancels both reads on close", async () => {
    const { id, projectId } = readyAttachmentPreviewRetention.launch;
    const launch = { ...demoM1Workspace.launchItems[0]!, projectId, id, state: "closed" };
    const result = { ...demoM1Workspace.results[0]!, launchId: id };
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.signal?.aborted) throw init.signal.reason;
      return Response.json(
        String(input).includes("dry-run")
          ? readyAttachmentPreviewRetentionSchedule
          : readyAttachmentPreviewRetention
      );
    });
    vi.stubGlobal("fetch", fetchMock);
    container = document.createElement("div");
    root = createRoot(container);
    act(() =>
      root!.render(
        <ResultReport
          result={result}
          launch={launch}
          routeTab="attachments"
          onSelectResult={undefined}
        />
      )
    );
    const details = container.querySelector<HTMLDetailsElement>(
      "details.launches-reference-mini-section"
    )!;
    expect(fetchMock).not.toHaveBeenCalled();
    await toggle(details, true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(details.textContent).toContain("Расписание dry-run готово");
    for (const [url, init] of fetchMock.mock.calls) {
      expect(url).toContain("/launches/" + id + "/attachment-previews/retention/");
      expect(init?.signal?.aborted).toBe(false);
    }
    await toggle(details, false);
    for (const [, init] of fetchMock.mock.calls) expect(init?.signal?.aborted).toBe(true);
    expect(details.textContent).not.toContain("Расписание dry-run готово");
  });

  it("loads a stored screenshot only on expansion and revokes its URL on collapse", async () => {
    let urlNumber = 0;
    const createObjectURL = vi.fn(() => `blob:screenshot-${++urlNumber}`);
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("URL", Object.assign(class extends URL {}, { createObjectURL, revokeObjectURL }));
    const fetchMock = vi.fn(
      async () =>
        new Response(new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]), {
          headers: { "content-type": "image/png" }
        })
    );
    vi.stubGlobal("fetch", fetchMock);
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    act(() => root!.render(<AttachmentList attachments={[storedImage()]} compact depth={1} />));

    const details = container.querySelector("details")!;
    expect(fetchMock).not.toHaveBeenCalled();
    await toggle(details, true);
    await act(async () => {
      await vi.waitFor(() =>
        expect(details.querySelector(".attachment-inline-preview img")?.getAttribute("src")).toBe(
          "blob:screenshot-1"
        )
      );
    });

    await toggle(details, false);
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:screenshot-1");
    await toggle(details, true);
    await act(async () => {
      await vi.waitFor(() =>
        expect(details.querySelector(".attachment-inline-preview img")?.getAttribute("src")).toBe(
          "blob:screenshot-2"
        )
      );
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("keeps safe text preview available without offering a raw download", () => {
    const image = storedImage();
    const attachment: ResultAttachment = {
      ...image,
      name: "execution.log",
      mediaType: "text/plain",
      preview: {
        ...image.preview!,
        kind: "text",
        flavor: "log",
        body: { type: "metadata-only" },
        reason: "eligible"
      }
    };
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    act(() => root!.render(<AttachmentList attachments={[attachment]} compact depth={1} />));

    expect(container.querySelector("details")).toBeNull();
    expect(
      container.querySelector('button[aria-label="Открыть вложение execution.log"]')
    ).not.toBeNull();
    expect(
      container.querySelector('button[aria-label="Скачать вложение execution.log"]')
    ).toBeNull();
    expect(container.textContent).not.toContain("Просмотр недоступен");
  });
});

async function toggle(details: HTMLDetailsElement, open: boolean) {
  await act(async () => {
    details.open = open;
    details.dispatchEvent(new Event("toggle"));
  });
}

function storedImage(): ResultAttachment {
  return {
    mediaType: "image/png",
    name: "completed",
    retained: true,
    size: "374 KB",
    source: "completed.png",
    preview: {
      id: "preview-screenshot",
      artifactId: "stored-screenshot",
      body: {
        type: "image-metadata",
        mediaType: "image/png",
        inline: false,
        downloadRequired: true
      },
      contentType: "image/png",
      flavor: "image",
      kind: "image",
      maxPreviewBytes: 3 * 1024 * 1024,
      originalBytes: 374 * 1024,
      previewBytes: 0,
      reason: "image-metadata-only",
      safety: {
        blobIncluded: false,
        bounded: true,
        descriptorVersion: 1,
        pathIncluded: false,
        rawPayloadIncluded: false,
        redactionApplied: false,
        signedUrlIncluded: false,
        storageKeyIncluded: false
      },
      sha256: "image-sha",
      status: "metadata-only",
      support: "metadata-only"
    }
  };
}
