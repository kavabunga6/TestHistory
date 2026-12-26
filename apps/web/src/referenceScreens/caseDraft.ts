import { caseEditorText } from "../i18n/caseEditorText.js";
import type { CaseLibraryContent } from "@testhistory/contracts";
import type { CaseEditorProps, CaseFormData } from "./CaseEditor.js";
import type { CaseFileInput } from "./CaseFiles.js";

export type CaseDraft = {
  savedAt: number;
  baseUpdatedAt?: string | undefined;
  data: CaseFormData;
  rows: [string, string][];
  reference: string;
  files: CaseFileInput[];
};

export function draftKey(props: CaseEditorProps) {
  let actor = props.currentUserName;
  try {
    actor = localStorage.getItem("testhistory.actorId") || actor;
  } catch {
    /* Storage access may be restricted. */
  }
  if (!actor) return undefined;
  return JSON.stringify([
    "testhistory.case.v1",
    actor,
    props.projectId,
    props.mode,
    props.sourceId ?? props.testCaseId ?? props.initial?.caseProperties?.section ?? ""
  ]);
}

let connection: Promise<IDBDatabase> | undefined;
function database() {
  if (!connection) {
    connection = new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open("testhistory.case-drafts", 1);
      req.onupgradeneeded = () => req.result.createObjectStore("drafts");
      req.onsuccess = () => {
        req.result.onversionchange = () => {
          req.result.close();
          connection = undefined;
        };
        resolve(req.result);
      };
      req.onerror = () => reject(req.error);
    });
    connection.catch(() => {
      connection = undefined;
    });
  }
  return connection;
}

// Resolve only after commit. A quota error can occur even after put succeeds.
export async function storedDraft(
  key: string,
  change?: CaseDraft | null
): Promise<CaseDraft | undefined> {
  if (typeof indexedDB === "undefined") {
    if (change === undefined) return JSON.parse(localStorage.getItem(key) ?? "null") ?? undefined;
    if (change === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(change));
    return;
  }
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("drafts", change === undefined ? "readonly" : "readwrite");
    const store = tx.objectStore("drafts");
    const request =
      change === undefined
        ? store.get(key)
        : change === null
          ? store.delete(key)
          : store.put(change, key);
    tx.oncomplete = () => resolve(change === undefined ? request.result : undefined);
    tx.onabort = () => reject(tx.error);
  });
}

// Keep incomplete rows, duplicate labels, whitespace and unconfirmed references.
// Server validation/normalisation only runs when the user submits the form.
export function captureDraft(
  el: HTMLFormElement,
  files: CaseFileInput[],
  baseUpdatedAt?: string
): CaseDraft {
  const form = new FormData(el);
  const all = (key: string) => form.getAll(key).map(String);
  const text = (key: string) => String(form.get(key) ?? "");
  const expected = all("stepExpected");
  const values = all("customValue");
  const steps = all("stepAction").map((action, i) => ({ action, expected: expected[i] ?? "" }));
  const props = Object.fromEntries(
    [
      "section",
      "template",
      "priority",
      "type",
      "assignee",
      "estimate",
      "automationType",
      "automationStatus"
    ].map((key) => [key, text(key)])
  );
  return {
    savedAt: Date.now(),
    baseUpdatedAt,
    files,
    rows: all("customKey").map((key, i) => [key, values[i] ?? ""]),
    reference: text("reference"),
    data: {
      name: text("name"),
      description: text("description"),
      precondition: text("precondition"),
      workflowStatus: text("workflowStatus") === "active" ? "active" : "draft",
      scenario: steps.map((s) => s.action).join("\n"),
      manualSteps: steps,
      expectedResult: text("expectedResult"),
      caseProperties: { ...props, references: all("savedReference") },
      tags: text("tags") ? [text("tags")] : [],
      members: text("members") ? [text("members")] : [],
      ...(form.has("automationId")
        ? { automationId: text("automationId"), automationIds: all("automationIds") }
        : {})
    }
  };
}

export function asLibraryTemplate(data: CaseFormData): CaseLibraryContent {
  const props = { ...data.caseProperties };
  delete props.assignee;
  delete props.references;
  delete props.section;
  return {
    manualSteps: data.manualSteps ?? [],
    description: data.description,
    precondition: data.precondition ?? "",
    expectedResult: data.expectedResult,
    tags: data.tags,
    caseProperties: props,
    customFields: data.customFields ?? {}
  };
}

export function applyLibraryTemplate(
  draft: CaseDraft,
  content: CaseLibraryContent
): CaseDraft | string {
  const { data, rows } = draft;
  const props = data.caseProperties ?? {};
  const blank =
    !data.manualSteps?.some((s) => s.action.trim() || s.expected.trim()) &&
    !draft.files.some((f) => f.stepIndex !== undefined);
  const steps = blank ? [] : [...(data.manualSteps ?? [])];
  // A group inserted into an empty text case must keep its action/expectation pairs.
  const fallback =
    props.template === "text" && content.manualSteps.length > 1 ? "steps" : props.template;
  const template = blank
    ? (content.caseProperties?.template ?? fallback ?? "steps")
    : (props.template ?? "steps");
  if (template === "text" && steps.length && content.manualSteps.length) {
    return caseEditorText.switchScenarioStepsAddActions;
  }
  steps.push(...content.manualSteps);
  const scenario = steps.map((s) => s.action).join("\n");
  if (steps.length > 500 || scenario.length > 50000)
    return caseEditorText.contentExceedsScenarioLimitRemove;
  const existing = new Set(rows.map(([label]) => label.trim().normalize().toLowerCase()));
  const extra = Object.entries(content.customFields ?? {}).filter(
    ([key]) => !existing.has(key.trim().normalize().toLowerCase())
  );
  if (extra.length + rows.length > 100) return caseEditorText.applyingTemplateWouldExceedLimit;
  const tags = [
    ...new Set(
      [...data.tags.join(",").split(","), ...(content.tags ?? [])]
        .map((s) => s.trim())
        .filter(Boolean)
    )
  ];
  return {
    ...draft,
    savedAt: Date.now(),
    rows: [...rows, ...extra],
    data: {
      ...data,
      description: data.description || content.description || "",
      precondition: data.precondition || content.precondition || "",
      expectedResult: data.expectedResult || content.expectedResult || "",
      manualSteps: steps,
      scenario,
      tags,
      caseProperties: {
        ...props,
        ...content.caseProperties,
        template,
        section: props.section ?? "",
        assignee: props.assignee ?? "",
        references: props.references ?? []
      }
    }
  };
}
