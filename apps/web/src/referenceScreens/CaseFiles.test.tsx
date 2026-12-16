// @vitest-environment jsdom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { getBinary } from "../apiHttp.js";
import { CaseFileList, CaseFilePicker, useCaseFiles, type CaseFile } from "./CaseFiles.js";

vi.mock("../apiHttp.js", () => ({ getBinary: vi.fn() }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const route = { projectId: "p&1", testCaseId: "AT/a?" };
const saved = { id: "id/1", name: "Условия.txt", mediaType: "text/plain", size: 3 };
const url = "/api/v1/test-cases/AT%2Fa%3F/files/id%2F1?projectId=p%261";
const mib = 1024 * 1024;
const created = vi.fn(() => "blob:local");
const revoked = vi.fn();
let element: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
let picker: ReturnType<typeof useCaseFiles>;

beforeEach(() => {
  vi.stubGlobal(
    "URL",
    class extends URL {
      static createObjectURL = created;
      static revokeObjectURL = revoked;
    }
  );
  element = document.createElement("div");
  document.body.append(element);
  root = createRoot(element);
});

afterEach(async () => {
  await act(async () => root.unmount());
  element.remove();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

function Editor({ initial, disabled }: { initial: CaseFile[]; disabled: boolean }) {
  picker = useCaseFiles({ ...route, caseFiles: initial, disabled });
  return (
    <form
      onDrop={picker.onDrop}
      onDragOver={picker.onDragOver}
      onPaste={picker.onPaste}
      onDragLeave={picker.onDragLeave}
    >
      <textarea name="stepAction" />
      <CaseFilePicker files={picker} disabled={disabled} />
    </form>
  );
}

async function edit(initial: CaseFile[] = [], disabled = false) {
  await act(async () => root.render(<Editor initial={initial} disabled={disabled} />));
}

async function list(caseFiles?: CaseFile[]) {
  await act(async () => root.render(<CaseFileList {...route} caseFiles={caseFiles} />));
}

function click(label: string) {
  return act(async () =>
    element.querySelector<HTMLButtonElement>('[aria-label="' + label + '"]')!.click()
  );
}

async function select(...files: File[]) {
  const input = element.querySelector<HTMLInputElement>("input[type=file]")!;
  Object.defineProperty(input, "files", { value: files, configurable: true });
  await act(async () => {
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

async function transfer(
  type: string,
  data: Partial<DataTransfer> | { files: File[]; types: string[] }
) {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, type === "paste" ? "clipboardData" : "dataTransfer", {
    value: data
  });
  await act(async () => {
    element.querySelector("textarea")!.dispatchEvent(event);
  });
  return event;
}

async function settle() {
  for (let i = 0; i < 50 && picker.busy; i++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
    });
  }
  expect(picker.busy).toBe(false);
}

it("reads multiple files in order, permits duplicate names, and sends existing ids only", async () => {
  await edit([saved]);
  expect(picker.dirty).toBe(false);
  const input = element.querySelector<HTMLInputElement>("input[type=file]")!;
  const choose = vi.spyOn(input, "click").mockImplementation(() => {});
  await click("Прикрепить файлы");
  expect(choose).toHaveBeenCalledOnce();
  expect(input.multiple).toBe(true);
  await select(
    new File(["a"], "  Заметка.txt  ", { type: "text/plain;charset=utf-8" }),
    new File(["b"], "Заметка.txt")
  );
  await settle();
  expect(input.value).toBe("");
  expect(picker.dirty).toBe(true);
  expect(picker.caseFiles).toEqual([
    { id: saved.id },
    { name: "Заметка.txt", mediaType: "text/plain", base64: "YQ==" },
    { name: "Заметка.txt", mediaType: "application/octet-stream", base64: "Yg==" }
  ]);
  expect(getBinary).not.toHaveBeenCalled();
});

it("accepts files from paste and drop anywhere in the form without stealing text or step drags", async () => {
  await edit();
  expect((await transfer("paste", { files: [], types: ["text/plain"] })).defaultPrevented).toBe(
    false
  );
  for (const action of ["dragover", "drop"]) {
    expect(
      (await transfer(action, { files: [], types: ["application/testhistory-step"] }))
        .defaultPrevented
    ).toBe(false);
  }
  expect(picker.dirty).toBe(false);
  const screenshot = new File(["s"], "Снимок.png", { type: "image/png" });
  const item = { kind: "file", getAsFile: () => screenshot };
  const paste = await transfer("paste", { items: [item] as unknown as DataTransferItemList });
  expect(paste.defaultPrevented).toBe(true);
  const data = { files: [new File(["a"], "log.txt")], types: ["Files"] };
  expect((await transfer("dragover", data)).defaultPrevented).toBe(true);
  expect(picker.dragging).toBe(true);
  await transfer("dragleave", data);
  expect(picker.dragging).toBe(false);
  expect((await transfer("drop", data)).defaultPrevented).toBe(true);
  await settle();
  expect(picker.entries.map((file) => file.name)).toEqual(["Снимок.png", "log.txt"]);
  expect(picker.caseFiles[0]).toEqual({
    name: "Снимок.png",
    mediaType: "image/png",
    base64: "cw=="
  });
});

it("does not mutate the payload during submission", async () => {
  await edit([saved], true);
  await transfer("paste", { files: [new File(["a"], "clipboard.txt")], types: ["Files"] });
  await transfer("drop", { files: [new File(["b"], "drop.txt")], types: ["Files"] });
  expect(picker.dirty).toBe(false);
  expect(picker.entries).toHaveLength(1);
  expect(element.querySelector("button:enabled")).toBeNull();
});

it("removes existing files, sends an empty replacement list and restores the original order on undo", async () => {
  const second = { ...saved, id: "two", name: "Второй.txt" };
  await edit([saved, second]);
  await click("Убрать файл Условия.txt");
  expect(picker.caseFiles).toEqual([{ id: second.id }]);
  // Keep the undo button where the file was removed, even in a long list.
  expect(document.activeElement).toBe(
    element.querySelector("li:first-child.case-files__undo button")
  );
  await click("Отменить удаление файла");
  expect(picker.caseFiles).toEqual([{ id: saved.id }, { id: second.id }]);
  expect(picker.dirty).toBe(false);
  await click("Убрать файл Условия.txt");
  await click("Убрать файл Второй.txt");
  expect(picker.dirty).toBe(true);
  expect(picker.caseFiles).toEqual([]);
  expect(getBinary).not.toHaveBeenCalled();
});

it("cancels a pending read when its file is removed and can read it again", async () => {
  const read = vi.spyOn(FileReader.prototype, "readAsDataURL").mockImplementationOnce(() => {});
  await edit();
  await select(new File(["a"], "log.txt"));
  expect(read).toHaveBeenCalledOnce();
  expect(picker.busy).toBe(true);
  await click("Убрать файл log.txt");
  expect(picker.busy).toBe(false);
  expect(picker.dirty).toBe(false);
  await click("Отменить удаление файла");
  await settle();
  expect(picker.caseFiles[0]).toMatchObject({ base64: "YQ==" });
});

it("recovers from a read failure without losing another file", async () => {
  vi.spyOn(FileReader.prototype, "readAsDataURL").mockImplementationOnce(() => {
    throw Error("internal");
  });
  await edit();
  await select(new File(["oops"], "bad.txt"), new File(["yes"], "good.txt"));
  await settle();
  expect(picker.error).toContain("Не удалось прочитать «bad.txt»");
  expect(picker.caseFiles).toEqual([
    { name: "good.txt", mediaType: "application/octet-stream", base64: "eWVz" }
  ]);
});

it("validates names and sizes, reports partial failure and keeps the valid selection", async () => {
  await edit();
  for (const name of [
    " ",
    ".",
    "..",
    "../etc",
    "bad|name",
    "x".repeat(256),
    "a\u202eb.txt",
    "a\u0001b"
  ]) {
    await select(new File(["a"], name));
    expect(picker.error).toContain("имя файла");
    expect(picker.dirty).toBe(false);
  }
  const large = new File(["a"], "big.bin");
  Object.defineProperty(large, "size", { value: 5 * mib + 1 });
  await select(large, new File(["a"], "ok.txt"));
  await settle();
  expect(picker.error).toContain("больше 5 МиБ");
  expect(picker.entries.map((file) => file.name)).toEqual(["ok.txt"]);
  await select(new File([], "empty.txt"));
  expect(element.querySelector("[role=alert]")?.textContent).toContain("пуст");
});

it("counts the total size of both existing and new files", async () => {
  await edit([
    { ...saved, size: 5 * mib },
    { ...saved, id: "two", size: 5 * mib - 1 }
  ]);
  await select(new File(["a"], "last.bin"), new File(["a"], "extra.bin"));
  await settle();
  expect(picker.entries).toHaveLength(3);
  expect(picker.error).toContain("10 МиБ");
});

it("enforces the count limit when undoing after a replacement", async () => {
  await edit(Array.from({ length: 10 }, (_, i) => ({ ...saved, id: String(i), name: i + ".txt" })));
  await click("Убрать файл 7.txt");
  await select(new File(["a"], "replacement.txt"));
  await settle();
  await click("Отменить удаление файла");
  expect(picker.error).toContain("до 10 файлов");
  expect(picker.entries).toHaveLength(10);
});

it("renders no empty section and only downloads persisted files through the scoped API", async () => {
  vi.useFakeTimers();
  await list();
  expect(element.children).toHaveLength(0);
  await list([saved]);
  expect(element.querySelector("h3")?.textContent).toContain("Файлы тест-кейса");
  expect(getBinary).not.toHaveBeenCalled();
  vi.mocked(getBinary).mockResolvedValueOnce(new Blob(["txt"], { type: "text/html" }));
  const links: HTMLAnchorElement[] = [];
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement
  ) {
    links.push(this);
  });
  await click("Скачать Условия.txt");
  expect(getBinary).toHaveBeenCalledWith(url, { signal: expect.any(AbortSignal) });
  expect(created).toHaveBeenCalledWith(
    expect.objectContaining({ type: "application/octet-stream" })
  );
  expect(links[0]).toMatchObject({ download: saved.name, href: "blob:local", isConnected: false });
  vi.runAllTimers();
  expect(revoked).toHaveBeenCalledWith("blob:local");
});

it("does not download mismatched bytes or display raw server errors", async () => {
  await list([saved]);
  vi.mocked(getBinary)
    .mockRejectedValueOnce(Error("private server details"))
    .mockResolvedValueOnce(new Blob(["x"]));
  for (let i = 0; i < 2; i++) {
    await click("Скачать Условия.txt");
    expect(element.querySelector("[role=alert]")?.textContent).toBe(
      "Не удалось скачать файл. Попробуйте ещё раз."
    );
  }
  expect(created).not.toHaveBeenCalled();
});

it("previews validated raster content only, then aborts and revokes URLs when the case closes", async () => {
  const image = { ...saved, name: "screen.png", size: 8, mediaType: "image/png" };
  const header = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]);
  const imageBlob = new Blob([header]);
  vi.spyOn(imageBlob, "slice").mockReturnValueOnce(
    Object.assign(new Blob(), { arrayBuffer: async () => header.buffer })
  );
  const htmlBlob = new Blob(["<script>"]);
  vi.spyOn(htmlBlob, "slice").mockReturnValueOnce(
    Object.assign(new Blob(), {
      arrayBuffer: async () => new TextEncoder().encode("<script>").buffer
    })
  );
  vi.mocked(getBinary).mockResolvedValueOnce(imageBlob).mockResolvedValueOnce(htmlBlob);
  await list([
    image,
    { ...image, id: "spoof" },
    { ...image, id: "svg", mediaType: "image/svg+xml" }
  ]);
  expect(getBinary).toHaveBeenCalledTimes(2);
  expect(created).toHaveBeenCalledOnce();
  expect(element.querySelectorAll(".case-files__thumbnail")).toHaveLength(1);
  const signal = vi.mocked(getBinary).mock.calls[0]?.[1]?.signal;
  await list([]);
  expect(signal?.aborted).toBe(true);
  expect(revoked).toHaveBeenCalledWith("blob:local");
});
