import { useMemo, useRef, useState, type RefObject } from "react";
import type { CaseFormData } from "./CaseEditor.js";
import type { CaseTemplate } from "./CaseProperties.js";
import { maxScenarioLength } from "./CaseSteps.js";

type Steps = NonNullable<CaseFormData["manualSteps"]>;
function hasContent(step: Steps[number]) {
  return Boolean(step.action.trim() || step.expected.trim());
}

function asText(steps: Steps) {
  return steps
    .filter(hasContent)
    .map(({ action, expected }) => (expected ? action + "\nОжидание — " + expected : action))
    .join("\n\n");
}

function snapshot(form: HTMLFormElement) {
  const values = new FormData(form);
  const expected = values.getAll("stepExpected");
  return values
    .getAll("stepAction")
    .map((action, i) => ({ action: String(action), expected: String(expected[i] ?? "") }));
}

export function useCaseTemplate(
  form: RefObject<HTMLFormElement | null>,
  initial: CaseFormData | undefined
) {
  const [template, setTemplate] = useState<CaseTemplate>(
    initial?.caseProperties?.template ?? "steps"
  );
  const [savedSteps, setSavedSteps] = useState<Steps>(
    initial?.manualSteps?.length
      ? initial.manualSteps
      : [{ action: initial?.scenario ?? "", expected: "" }]
  );
  const steps = useMemo(() => ({ manualSteps: savedSteps, scenario: "" }), [savedSteps]);
  const prompt = useRef<HTMLDialogElement>(null);
  const [tooLong, setTooLong] = useState(false);

  function choose(next: CaseTemplate, restoreFiles: (unchanged: boolean) => void) {
    if (!form.current || next === template) return;
    if (next === "text") {
      // Retain blank rows too. File positions refer to the unfiltered editor.
      const rows = snapshot(form.current);
      const current = rows.filter(hasContent);
      setSavedSteps(rows);
      if (current.length > 1 || current.some((step) => step.expected)) {
        setTooLong(asText(current).length > maxScenarioLength);
        prompt.current?.showModal();
        return;
      }
    } else if (template === "text") {
      // Switching back without editing the text restores the original pairs.
      const current = snapshot(form.current);
      const unchanged = current[0]?.action === asText(savedSteps);
      if (!unchanged) setSavedSteps(current);
      restoreFiles(unchanged);
    }
    setTemplate(next);
  }

  return {
    template,
    choose,
    steps,
    text: template === "text" ? asText(savedSteps) : "",
    prompt: (
      <dialog
        ref={prompt}
        className="case-editor__discard case-template-dialog"
        aria-labelledby="case-template-title"
        onKeyDown={(event) => event.stopPropagation()}
      >
        <h3 id="case-template-title">
          {tooLong ? "Сценарий слишком длинный" : "Объединить шаги в текст?"}
        </h3>
        <p>
          {tooLong
            ? "Вместе с ожиданиями текст превышает 50 000 символов. Сократите сценарий или оставьте пошаговый шаблон."
            : "Действия и ожидания станут одним текстовым блоком. До изменения текста можно переключиться обратно и вернуть отдельные шаги."}
        </p>
        <div>
          <button type="button" onClick={() => prompt.current?.close()}>
            Оставить шаги
          </button>
          {!tooLong && (
            <button
              type="button"
              onClick={() => {
                prompt.current?.close();
                setTemplate("text");
              }}
            >
              Объединить в текст
            </button>
          )}
        </div>
      </dialog>
    )
  };
}
