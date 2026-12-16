import { Archive, ArchiveRestore, Check, CopyPlus, Pencil, Plus, X, Zap } from "lucide-react";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { writeCase } from "../workspaceMutations.js";
import { useModalDialog } from "../AppDialogs.js";
import type { TestResult } from "../m1Workspace.js";
import type { CaseSaveAction, CaseView } from "../workspaceRouting.js";
import type { CaseFormData } from "./CaseEditor.js";
import { useAutomationFormSubmit } from "./useAutomationFormSubmit.js";

const CaseEditor = lazy(async () => {
  const editor = await import("./CaseEditor.js");
  return { default: editor.CaseEditor };
});

export type OnCaseSaved = (id: string, action: CaseSaveAction) => void;

type CaseDialog =
  { mode: "create" } | { mode: "copy" | "edit" | "archive" | "restore"; result: TestResult };

const views: [CaseView, string][] = [
  ["current", "Все"],
  ["automated", "С АТ"],
  ["manual", "Без АТ"],
  ["archived", "Архив"]
];

export function CaseViews({
  view,
  onChange
}: {
  view: CaseView;
  onChange: (view: CaseView) => void;
}) {
  return (
    <div className="case-views" role="group" aria-label="Покрытие автотестами и архив">
      {views.map(([key, label]) => (
        <button
          type="button"
          key={key}
          aria-pressed={key === view}
          onClick={() => {
            if (key !== view) onChange(key);
          }}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

function caseFields(result: TestResult, copy: boolean): CaseFormData {
  const savedSteps = result.manualSteps?.length
    ? result.manualSteps
    : result.scenario
      ? [{ action: result.scenario, expected: "" }]
      : [];
  const manualSteps =
    copy && !savedSteps.length && result.caseType !== "manual"
      ? result.steps.map(({ name }) => ({ action: name, expected: "" }))
      : savedSteps;
  return {
    name: result.name,
    workflowStatus: result.workflow === "Draft" ? "draft" : "active",
    description: result.description ?? "",
    precondition: result.precondition ?? "",
    scenario: result.scenario ?? "",
    manualSteps,
    expectedResult: result.expectedResult ?? "",
    members: result.members,
    ...(result.caseProperties ? { caseProperties: result.caseProperties } : {}),
    tags: result.tags,
    ...(result.customFields?.length
      ? {
          customFields: Object.fromEntries(
            result.customFields.map(({ label, value }) => [label, value])
          )
        }
      : {}),
    ...(result.caseType === "manual" ? { automationId: result.automationId ?? "" } : {}),
    ...(result.caseType === "manual" && result.automationIds
      ? { automationIds: result.automationIds }
      : {})
  };
}

export function changedCaseFields(initial: CaseFormData, data: CaseFormData) {
  // Avoid locking untouched, import-managed fields on the next launch.
  return Object.fromEntries(
    Object.entries(data).filter(
      ([key, value]) => JSON.stringify(initial[key as keyof CaseFormData]) !== JSON.stringify(value)
    )
  );
}

function initialForFolder(section: string): CaseFormData {
  return {
    name: "",
    workflowStatus: "draft",
    description: "",
    scenario: "",
    expectedResult: "",
    members: [],
    tags: [],
    caseProperties: { section }
  };
}

export function useCaseManagement(
  projectId: string,
  onSaved: OnCaseSaved | undefined,
  currentUserName?: string,
  cases: TestResult[] = [],
  folder?: string
) {
  const [dialog, setDialog] = useState<CaseDialog>();
  const [quick, setQuick] = useState(false);
  const close = () => setDialog(undefined);
  const initial =
    dialog && dialog.mode !== "create"
      ? caseFields(dialog.result, dialog.mode === "copy")
      : folder
        ? initialForFolder(folder)
        : undefined;
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const complete: OnCaseSaved = (id, action) => {
    if (mounted.current) onSaved?.(id, action);
  };
  return {
    create: onSaved && (
      <div className="case-create">
        <button
          type="button"
          onClick={() => setDialog({ mode: "create" })}
          aria-label="Создать тест-кейс"
        >
          <Plus size={16} aria-hidden="true" />
          Создать
        </button>
        <button
          type="button"
          aria-label="Быстро добавить по названию"
          title="Быстро добавить по названию"
          aria-expanded={quick}
          onClick={() => setQuick(!quick)}
        >
          <Zap size={15} aria-hidden="true" />
        </button>
      </div>
    ),
    quick: onSaved && quick && (
      <QuickCase
        projectId={projectId}
        folder={folder}
        onSaved={complete}
        onClose={() => setQuick(false)}
      />
    ),
    open: onSaved ? setDialog : undefined,
    dialog:
      onSaved &&
      dialog &&
      (dialog.mode === "archive" || dialog.mode === "restore" ? (
        <ArchiveDialog
          projectId={projectId}
          result={dialog.result}
          restore={dialog.mode === "restore"}
          onSaved={complete}
          onClose={close}
        />
      ) : (
        <Suspense
          fallback={
            <div className="confirm-delete-backdrop" role="status">
              Открываем редактор…
            </div>
          }
        >
          <CaseEditor
            projectId={projectId}
            mode={dialog.mode}
            sourceId={dialog.mode === "create" ? undefined : dialog.result.id}
            baseUpdatedAt={dialog.mode === "edit" ? dialog.result.caseUpdatedAt : undefined}
            currentUserName={currentUserName}
            cases={cases}
            initial={initial}
            initialAutomations={dialog.mode === "edit" ? dialog.result.automations : undefined}
            testCaseId={dialog.mode === "edit" ? dialog.result.id : undefined}
            initialFiles={dialog.mode === "create" ? undefined : dialog.result.caseFiles}
            onClose={close}
            onSave={async (data) => {
              if (dialog.mode === "edit" && initial) {
                const patch = changedCaseFields(initial, data);
                if (!Object.keys(patch).length) return;
                await writeCase(
                  projectId,
                  { ...patch, expectedUpdatedAt: dialog.result.caseUpdatedAt },
                  dialog.result.id
                );
                complete(dialog.result.id, "edit");
              } else {
                const created = await writeCase(projectId, {
                  ...data,
                  automationId: data.automationId || undefined
                });
                complete(created.id, "create");
              }
            }}
          />
        </Suspense>
      ))
  };
}

export function CaseActions({
  result,
  open
}: {
  result: TestResult;
  open: (action: CaseDialog) => void;
}) {
  const archived = Boolean(result.deletedAt) || result.workflow === "Deprecated";
  return (
    <div className="tc-detail-reference-actions">
      {result.canEdit === false ? (
        <span className="case-readonly" title="Этот ID автотеста уже используется в другом проекте">
          Только чтение
        </span>
      ) : archived ? (
        <button
          type="button"
          className="tc-detail-reference-action"
          aria-label="Восстановить"
          title="Восстановить"
          onClick={() => open({ mode: "restore", result })}
        >
          <ArchiveRestore size={15} aria-hidden="true" />
          <span>Восстановить</span>
        </button>
      ) : (
        <button
          type="button"
          className="tc-detail-reference-action"
          aria-label="Изменить"
          title="Изменить"
          onClick={() => open({ mode: "edit", result })}
        >
          <Pencil size={15} aria-hidden="true" />
          <span>Изменить</span>
        </button>
      )}
      <button
        type="button"
        className="tc-detail-reference-action case-action-copy"
        aria-label="Создать копию"
        title="Создать копию"
        onClick={() => open({ mode: "copy", result })}
      >
        <CopyPlus size={15} aria-hidden="true" />
        <span>Создать копию</span>
      </button>
      {result.canEdit !== false && !archived && (
        <button
          type="button"
          className="tc-detail-reference-action danger"
          aria-label="В архив"
          title="Убрать из списка с возможностью восстановления"
          onClick={() => open({ mode: "archive", result })}
        >
          <Archive size={15} aria-hidden="true" />
          <span>В архив</span>
        </button>
      )}
    </div>
  );
}

function QuickCase({
  projectId,
  folder,
  onSaved,
  onClose
}: {
  projectId: string;
  folder: string | undefined;
  onSaved: OnCaseSaved;
  onClose: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [last, setLast] = useState("");
  const { busy, error, submit } = useAutomationFormSubmit();
  useEffect(() => {
    input.current?.focus();
  }, []);
  function save(more: boolean) {
    const name = input.current?.value.trim();
    if (!name || busy) {
      input.current?.focus();
      return;
    }
    void submit(async () => {
      const item = await writeCase(projectId, {
        name,
        workflowStatus: "draft",
        ...(folder ? { caseProperties: { section: folder } } : {})
      });
      if (more && input.current) {
        input.current.value = "";
        setLast(name);
        input.current.focus();
      } else onClose();
      onSaved(item.id, more ? "quick" : "create");
    });
  }
  return (
    <form
      className="case-quick"
      onSubmit={(event) => {
        event.preventDefault();
        save(false);
      }}
    >
      <input
        ref={input}
        aria-label="Название черновика"
        placeholder="Название черновика"
        required
        maxLength={500}
        readOnly={busy}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "Escape" && !busy) onClose();
          if (event.key === "Enter" && event.shiftKey) {
            event.preventDefault();
            save(true);
          }
        }}
      />
      <button type="submit" disabled={busy} aria-label="Создать черновик">
        <Check size={16} aria-hidden="true" />
      </button>
      <button type="button" disabled={busy} aria-label="Закрыть быстрый ввод" onClick={onClose}>
        <X size={16} aria-hidden="true" />
      </button>
      <small>Enter — открыть, Shift + Enter — добавить ещё</small>
      {last && <small role="status">Создан черновик «{last}»</small>}
      {error && <small role="alert">{error}</small>}
    </form>
  );
}

function ArchiveDialog({
  projectId,
  result,
  restore,
  onSaved,
  onClose
}: {
  projectId: string;
  result: TestResult;
  restore: boolean;
  onSaved: OnCaseSaved;
  onClose: () => void;
}) {
  const { busy, error, submit } = useAutomationFormSubmit();
  const close = () => {
    if (!busy) onClose();
  };
  const ref = useModalDialog<HTMLElement>(close);
  const status = restore ? (result.previousWorkflowStatus ?? "active") : "archived";
  return createPortal(
    <div className="confirm-delete-backdrop">
      <section
        className="confirm-delete-dialog case-archive"
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby="case-archive-title"
        aria-describedby="case-archive-description"
        tabIndex={-1}
      >
        <header>
          <Archive size={18} aria-hidden="true" />
          <h2 id="case-archive-title">
            {restore ? "Восстановить тест-кейс?" : "Переместить тест-кейс в архив?"}
          </h2>
        </header>
        <div className="confirm-delete-dialog__body">
          <p id="case-archive-description">
            «{result.name}»{" "}
            {restore
              ? `вернётся в список со статусом «${status === "draft" ? "Черновик" : "Активный"}».`
              : "исчезнет из основного списка. Сценарий, связи и результаты запусков сохранятся. Восстановить кейс можно в разделе «Архив»."}
          </p>
          {error && <p role="alert">{error}</p>}
        </div>
        <footer>
          <button
            type="button"
            className="confirm-delete-secondary"
            disabled={busy}
            onClick={close}
          >
            Отмена
          </button>
          <button
            type="button"
            disabled={busy}
            className={restore ? "case-restore" : "confirm-delete-danger"}
            onClick={() =>
              void submit(async () => {
                await writeCase(
                  projectId,
                  { workflowStatus: status, expectedUpdatedAt: result.caseUpdatedAt },
                  result.id
                );
                onClose();
                onSaved(result.id, restore ? "restore" : "archive");
              })
            }
          >
            {restore ? "Восстановить" : "В архив"}
          </button>
        </footer>
      </section>
    </div>,
    document.body
  );
}
