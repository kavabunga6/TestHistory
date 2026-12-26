import { caseCommonText } from "../i18n/caseCommonText.js";
import { caseEditorText } from "../i18n/caseEditorText.js";
import { commonText } from "../i18n/commonText.js";
import {
  ArrowDown,
  ArrowUp,
  BookPlus,
  Copy,
  GripVertical,
  Paperclip,
  Plus,
  Trash2,
  Undo2
} from "lucide-react";
import {
  memo,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type SetStateAction
} from "react";

import type { CaseFormData } from "./CaseEditor.js";
import { StepFiles, type PickerState } from "./CaseFiles.js";
import { CaseStepsPaste } from "./CaseStepsPaste.js";
import type { ClipboardStep } from "./caseStepClipboard.js";

import "./CaseSteps.css";

export type StepError = { index: number; message: string };
export const maxScenarioLength = 50000;
const stepLimit = 500;
type Step = ClipboardStep & { key: number };
type RemovedStep = { step: Step; index: number; nextKey: number | undefined };

function stepTitle(value: string) {
  return value.trimStart().split("\n", 1)[0]?.slice(0, 100) || caseEditorText.noDescription;
}

function isBlank(step: ClipboardStep | undefined) {
  return Boolean(step && !step.action.trim() && !step.expected.trim());
}

// The scroll area is the scenario column on desktop, and the entire form on mobile.
function scrollArea(element: HTMLElement) {
  for (let node = element.parentElement; node; node = node.parentElement) {
    if (/^(auto|scroll)$/.test(getComputedStyle(node).overflowY)) return node;
  }
  return null;
}

function dropIndex(rows: NodeListOf<HTMLElement>, source: number, x: number, y: number) {
  const overText = document.elementFromPoint?.(x, y)?.closest("textarea");
  let low = 0;
  let high = rows.length;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    const rect = rows.item(mid).getBoundingClientRect();
    // Dropping on a number or caption targets that step, even for tall rows.
    if (!overText && y >= rect.top && y < rect.bottom) return mid;
    const distance = y - rect.top - rect.height / 2;
    if (distance < -1 || (distance <= 1 && mid < source)) high = mid;
    else low = mid + 1;
  }
  return low > source ? low - 1 : low;
}

function startDrag(
  event: ReactPointerEvent<HTMLDivElement>,
  group: HTMLElement,
  source: number,
  commit: (destination: number) => void
) {
  const { currentTarget: origin, target, pointerId, clientY: startY } = event;
  if (!(target instanceof Element) || origin.closest("fieldset[disabled]")) return;
  const grip = target.closest(".case-steps__grip");
  if (!grip && target.closest("textarea, button, input, select, a, [contenteditable], .case-files"))
    return;
  // Keep swipes on the form background available for native scrolling.
  if (event.pointerType === "touch" && !grip && !target.closest("label > span")) return;
  const rows = group.querySelectorAll<HTMLElement>(".case-editor__step");
  const viewport = scrollArea(group);
  const heading = group.querySelector<HTMLElement>(".case-editor__step-head");
  const preview = group.querySelector<HTMLElement>(".case-steps__preview");
  if (!preview || rows.length < 2 || event.button !== 0 || !event.isPrimary) return;
  if (grip) event.preventDefault();
  const controller = new AbortController();
  const { signal } = controller;
  let destination = source;
  let frame = 0;
  let x = event.clientX;
  let y = startY;

  const cancel = () => {
    controller.abort();
    if (frame) window.cancelAnimationFrame(frame);
    if (origin.hasPointerCapture?.(pointerId)) origin.releasePointerCapture(pointerId);
    delete origin.dataset.dragging;
    delete rows.item(destination).dataset.drop;
    preview.hidden = true;
  };

  // Only the marker moves during a drag. Textareas keep their DOM nodes and values.
  const draw = () => {
    if (frame) window.cancelAnimationFrame(frame);
    frame = 0;
    const bounds = group.getBoundingClientRect();
    const outside = x < bounds.left - 24 || x > bounds.right + 24;
    const next = outside ? source : dropIndex(rows, source, x, y);
    if (next !== destination) {
      delete rows.item(destination).dataset.drop;
      destination = next;
      if (next !== source) rows.item(next).dataset.drop = next < source ? "before" : "after";
    }
    origin.dataset.dragging = "true";
    preview.hidden = outside;
    if (outside) return;
    const label =
      next === source
        ? caseCommonText.step(source + 1)
        : caseEditorText.stepWithValue(source + 1, next + 1);
    if (preview.textContent !== label) preview.textContent = label;
    const left = Math.max(0, Math.min(x - bounds.left + 12, bounds.width - preview.offsetWidth));
    const top = Math.max(0, Math.min(y - bounds.top - 44, bounds.height - preview.offsetHeight));
    preview.style.transform = `translate(${left}px, ${top}px)`;

    if (!viewport || viewport.scrollHeight <= viewport.clientHeight) return;
    const rect = viewport.getBoundingClientRect();
    const edge = Math.min(64, rect.height / 5);
    const above = y - rect.top - (heading?.offsetHeight ?? 0) - edge;
    const below = y - rect.bottom + edge;
    const delta = Math.min(0, above) + Math.max(0, below);
    if (
      !delta ||
      (delta < 0 && bounds.top >= rect.top) ||
      (delta > 0 && bounds.bottom <= rect.bottom)
    )
      return;
    const before = viewport.scrollTop;
    viewport.scrollTop += Math.sign(delta) * Math.min(18, Math.ceil(Math.abs(delta) / 3));
    if (viewport.scrollTop !== before) frame = window.requestAnimationFrame(draw);
  };

  function move(event: PointerEvent) {
    if (event.pointerId !== pointerId) return;
    if (!origin.dataset.dragging) {
      if (Math.abs(event.clientY - startY) < 5) return;
      // Capture after the threshold so tapping a caption still focuses its textarea.
      origin.setPointerCapture?.(pointerId);
    }
    x = event.clientX;
    y = event.clientY;
    draw();
  }

  function end(event: PointerEvent) {
    if (event.pointerId !== pointerId) return;
    if (event.type === "lostpointercapture" && event.target !== origin) return;
    cancel();
    if (event.type === "pointerup" && destination !== source) commit(destination);
  }

  window.addEventListener("pointermove", move, { signal });
  window.addEventListener("pointerup", end, { signal });
  window.addEventListener("pointercancel", end, { signal });
  origin.addEventListener("lostpointercapture", end, { signal });
  window.addEventListener("blur", cancel, { signal });
  window.addEventListener(
    "keydown",
    (event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      cancel();
    },
    { signal, capture: true }
  );
  return cancel;
}

export const CaseSteps = memo(function CaseSteps({
  initial,
  files,
  library,
  onSaveStep,
  template,
  error,
  onChange,
  onFocusStep,
  onOutlineChange
}: {
  initial: Pick<CaseFormData, "manualSteps" | "scenario"> | undefined;
  files?: PickerState;
  library?: (args: { remaining: number; onInsert: (items: ClipboardStep[]) => void }) => ReactNode;
  onSaveStep?: (step: ClipboardStep, index: number) => void;
  template?: "steps" | "text" | "checklist" | undefined;
  error: StepError | undefined;
  onChange: () => void;
  onFocusStep: (index: number | undefined) => void;
  onOutlineChange: Dispatch<SetStateAction<string[]>>;
}) {
  const [steps, renderSteps] = useState(() => {
    const saved = initial?.manualSteps?.length
      ? initial.manualSteps
      : [{ action: initial?.scenario ?? "", expected: "" }];
    return saved.map((step, key) => ({ ...step, key }));
  });
  function setSteps(next: Step[]) {
    files?.setOrder(next.map((step) => step.key));
    renderSteps(next);
  }
  const nextKey = useRef(steps.length);
  const focusIndex = useRef<number | undefined>(undefined);
  const focusGrip = useRef(false);
  const groupRef = useRef<HTMLElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const cancelDrag = useRef<(() => void) | undefined>(undefined);
  const [removed, setRemoved] = useState<RemovedStep[]>([]);
  const [blankTail, setBlankTail] = useState(() => isBlank(steps.at(-1)));
  const lastRemoved = removed.at(-1);
  const canRestore = !lastRemoved || !files || files.canRestore(lastRemoved.step.key);
  const hasTailFiles = files?.entries.some(
    (entry) => entry.stepKey !== undefined && entry.stepKey === steps.at(-1)?.key
  );
  const remaining = stepLimit - steps.length + Number(blankTail && !hasTailFiles);
  const atLimit = steps.length >= stepLimit;
  const checklist = template === "checklist";
  const heading = checklist ? caseCommonText.checklist : caseEditorText.stepsInThisScenario;
  const actionLabel = checklist ? caseEditorText.check : caseCommonText.action;

  useEffect(
    () => () => {
      cancelDrag.current?.();
      cancelDrag.current = undefined;
    },
    [steps]
  );

  useEffect(() => {
    const actions = groupRef.current?.querySelectorAll<HTMLTextAreaElement>('[name="stepAction"]');
    setBlankTail(steps.length > 0 && isBlank(snapshot(steps.length - 1)));
    onOutlineChange(
      actions && steps.length >= 4 ? Array.from(actions, (item) => stepTitle(item.value)) : []
    );
    if (focusIndex.current === undefined) return;
    const fields = focusGrip.current
      ? groupRef.current?.querySelectorAll<HTMLButtonElement>(".case-steps__grip")
      : actions;
    (fields?.[focusIndex.current] ?? addRef.current)?.focus();
    focusGrip.current = false;
    focusIndex.current = undefined;
  }, [steps, onOutlineChange]);

  function snapshot(index: number) {
    const row = groupRef.current?.querySelectorAll<HTMLElement>(".case-editor__step")[index];
    return {
      action: row?.querySelector<HTMLTextAreaElement>('[name="stepAction"]')?.value ?? "",
      expected: row?.querySelector<HTMLTextAreaElement>('[name="stepExpected"]')?.value ?? ""
    };
  }

  function insert(index: number, step?: Step) {
    if (atLimit) return;
    onChange();
    focusIndex.current = index;
    const next = steps.slice();
    next.splice(index, 0, step ?? { key: nextKey.current++, action: "", expected: "" });
    setSteps(next);
  }

  function paste(items: ClipboardStep[]) {
    const replaceLast = !hasTailFiles && steps.length > 0 && isBlank(snapshot(steps.length - 1));
    const kept = replaceLast ? steps.slice(0, -1) : steps;
    if (!items.length || kept.length + items.length > stepLimit) return;
    onChange();
    focusIndex.current = kept.length;
    setSteps([...kept, ...items.map((item) => ({ ...item, key: nextKey.current++ }))]);
  }

  function remove(index: number) {
    const step = steps[index];
    if (!step) return;
    setRemoved([
      ...removed,
      { step: { ...step, ...snapshot(index) }, index, nextKey: steps[index + 1]?.key }
    ]);
    onChange();
    focusIndex.current = Math.min(index, steps.length - 2);
    setSteps(steps.filter((_, i) => i !== index));
  }

  function undo() {
    if (!lastRemoved || atLimit || !canRestore) return;
    const neighbour = steps.findIndex((step) => step.key === lastRemoved.nextKey);
    insert(
      neighbour === -1 ? Math.min(lastRemoved.index, steps.length) : neighbour,
      lastRemoved.step
    );
    setRemoved(removed.slice(0, -1));
  }

  function move(index: number, destination: number, keepGrip = false) {
    const step = steps[index];
    if (!step || !steps[destination] || index === destination) return;
    onChange();
    const next = steps.slice();
    next.splice(index, 1);
    next.splice(destination, 0, step);
    focusIndex.current = destination;
    focusGrip.current = keepGrip;
    setSteps(next);
  }

  return (
    <section
      className="case-editor__scenario case-steps"
      aria-label={heading}
      ref={groupRef}
      data-sortable={steps.length > 1 || undefined}
    >
      <div className="case-editor__step-head">
        <StepHeading heading={heading} checklist={checklist} sortable={steps.length > 1} />
        <div className="case-steps__tools">
          {lastRemoved && (
            <UndoStep
              index={lastRemoved.index}
              atLimit={atLimit}
              canRestore={canRestore}
              undo={undo}
            />
          )}
          {library?.({ remaining, onInsert: paste })}
          <CaseStepsPaste remaining={remaining} onInsert={paste} />
          <button
            ref={addRef}
            className="case-editor__add"
            type="button"
            aria-label={caseEditorText.addStep}
            title={caseEditorText.addStepEndScenario}
            onClick={() => insert(steps.length)}
            disabled={atLimit}
          >
            <Plus size={16} aria-hidden="true" />
            <span>{caseEditorText.addStep}</span>
          </button>
        </div>
      </div>
      {steps.map(({ key, action, expected }, index) => {
        const number = index + 1;
        const invalid = error?.index === index;
        return (
          <div
            className="case-editor__step"
            key={key}
            data-step-key={key}
            data-file-drag={files?.draggingStep === key || undefined}
            role="group"
            aria-label={caseCommonText.step(number)}
            onPointerDown={(event) => {
              if (!groupRef.current || !event.isPrimary || steps.length < 2) return;
              cancelDrag.current?.();
              cancelDrag.current = startDrag(event, groupRef.current, index, (target) =>
                move(index, target, true)
              );
            }}
            onFocus={() => onFocusStep(index)}
            onBlur={() => onFocusStep(undefined)}
            onInput={() => {
              onChange();
              if (number === steps.length) setBlankTail(isBlank(snapshot(index)));
            }}
            onKeyDown={(event) => {
              if (
                !(event.target instanceof HTMLTextAreaElement) ||
                event.nativeEvent.isComposing ||
                event.key !== "Enter" ||
                !(event.ctrlKey || event.metaKey)
              )
                return;
              event.preventDefault();
              event.stopPropagation();
              if (!event.repeat) insert(number);
            }}
          >
            <button
              type="button"
              className="case-steps__grip"
              aria-label={caseEditorText.dragStep(number)}
              aria-keyshortcuts="ArrowUp ArrowDown"
              title={caseEditorText.dragStepOrPressOr}
              disabled={steps.length === 1}
              onKeyDown={(event) => {
                if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
                event.preventDefault();
                move(index, index + (event.key === "ArrowUp" ? -1 : 1), true);
              }}
            >
              <GripVertical size={17} aria-hidden="true" />
              <span>{number}</span>
            </button>
            <label>
              <span>{actionLabel}</span>
              <textarea
                name="stepAction"
                rows={3}
                placeholder={caseEditorText.whatToDo}
                defaultValue={action}
                aria-label={caseEditorText.stepLabel(actionLabel, number)}
                aria-keyshortcuts="Control+Enter Meta+Enter"
                maxLength={maxScenarioLength}
                aria-invalid={invalid}
                aria-describedby={invalid ? "case-step-error" : undefined}
                onChange={(event) => {
                  if (steps.length < 4) return;
                  const title = stepTitle(event.currentTarget.value);
                  onOutlineChange((current) => {
                    if (current[index] === title) return current;
                    const next = current.slice();
                    next[index] = title;
                    return next;
                  });
                }}
              />
            </label>
            <label>
              <span>{caseCommonText.expectedResult}</span>
              <textarea
                name="stepExpected"
                rows={3}
                placeholder={caseEditorText.whatShouldHappen}
                defaultValue={expected}
                aria-label={caseEditorText.expectedResultStep(number)}
                aria-keyshortcuts="Control+Enter Meta+Enter"
                maxLength={50000}
              />
            </label>
            <div className="case-editor__step-actions">
              {files && (
                <button
                  type="button"
                  className="case-steps__attach"
                  aria-label={caseEditorText.attachFilesToStep(number)}
                  title={caseEditorText.attachFileOrScreenshotYou}
                  onClick={() => files.choose(key)}
                >
                  <Paperclip aria-hidden="true" size={16} />
                </button>
              )}
              {onSaveStep && (
                <button
                  type="button"
                  aria-label={caseEditorText.saveToLibraryStep(number)}
                  title={caseEditorText.saveStepToLibrary}
                  onClick={() => onSaveStep(snapshot(index), index)}
                >
                  <BookPlus aria-hidden="true" size={16} />
                </button>
              )}
              <button
                type="button"
                aria-label={caseEditorText.insertStepAfterStep(number)}
                title={caseEditorText.insertStepBelowCtrlEnter}
                disabled={atLimit}
                onClick={() => insert(number)}
              >
                <Plus aria-hidden="true" size={16} />
              </button>
              <button
                type="button"
                aria-label={caseEditorText.duplicateStep(number)}
                title={caseEditorText.duplicateStepText}
                disabled={atLimit}
                onClick={() => insert(number, { key: nextKey.current++, ...snapshot(index) })}
              >
                <Copy aria-hidden="true" size={16} />
              </button>
              <button
                type="button"
                aria-label={caseEditorText.moveStepUp(number)}
                title={caseEditorText.moveUpOneStep}
                disabled={index === 0}
                onClick={() => move(index, index - 1)}
              >
                <ArrowUp aria-hidden="true" size={16} />
              </button>
              <button
                type="button"
                aria-label={caseEditorText.moveStepDown(number)}
                title={caseEditorText.moveDownOneStep}
                disabled={number === steps.length}
                onClick={() => move(index, index + 1)}
              >
                <ArrowDown aria-hidden="true" size={16} />
              </button>
              <button
                type="button"
                aria-label={caseEditorText.deleteStepNumber(number)}
                title={caseEditorText.deleteStep}
                onClick={() => remove(index)}
              >
                <Trash2 aria-hidden="true" size={16} />
              </button>
            </div>
            {files && <StepFiles files={files} stepKey={key} number={number} />}
            {invalid ? (
              <small role="alert" id="case-step-error">
                {error.message}
              </small>
            ) : null}
          </div>
        );
      })}
      {atLimit ? <small>{caseEditorText.scenarioCanContainUp500}</small> : null}
      <span className="case-steps__preview" aria-hidden="true" hidden />
    </section>
  );
});

function UndoStep({
  index,
  atLimit,
  canRestore,
  undo
}: {
  index: number;
  atLimit: boolean;
  canRestore: boolean;
  undo: () => void;
}) {
  return (
    <button
      type="button"
      className="case-steps__undo"
      disabled={atLimit || !canRestore}
      onClick={undo}
      aria-label={caseEditorText.restoreStep(index + 1)}
      title={
        canRestore
          ? caseEditorText.restoreDeletedStep(index + 1)
          : caseEditorText.freeUpSpaceDeletedSteps
      }
    >
      <Undo2 size={16} aria-hidden="true" />{" "}
      <span>
        {commonText.restore}
        <span>
          {" "}
          {caseEditorText.stepOne} {index + 1}
        </span>
      </span>
    </button>
  );
}

function StepHeading({
  heading,
  checklist,
  sortable
}: {
  heading: string;
  checklist: boolean;
  sortable: boolean;
}) {
  return (
    <div className="case-steps__title">
      <h3 aria-label={heading}>
        {checklist ? (
          heading
        ) : (
          <>
            {commonText.steps}
            <span> {caseEditorText.inThisScenario}</span>
          </>
        )}
      </h3>
      {sortable ? (
        <small className="case-steps__hint">
          <GripVertical size={14} aria-hidden="true" />
          <span>
            {caseEditorText.dragByTheNumber}
            <span> {caseEditorText.orLabel}</span>
          </span>
        </small>
      ) : null}
    </div>
  );
}
