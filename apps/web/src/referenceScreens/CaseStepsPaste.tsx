import { ClipboardPaste } from "lucide-react";
import { useRef, useState } from "react";
import { parseSteps, type ClipboardStep } from "./caseStepClipboard.js";
import "./CaseStepsPaste.css";

export function CaseStepsPaste({
  remaining,
  onInsert
}: {
  remaining: number;
  onInsert: (steps: ClipboardStep[]) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState("");
  const parsed = parseSteps(text, remaining);
  const steps = Array.isArray(parsed) ? parsed : [];
  const plural = new Intl.PluralRules("ru-RU").select(steps.length);
  const unit = plural === "one" ? "шаг" : plural === "few" ? "шага" : "шагов";
  return (
    <>
      <button
        className="case-paste-button"
        type="button"
        aria-label="Вставить список шагов"
        title="Вставить список шагов из текста или таблицы"
        disabled={remaining <= 0}
        onClick={() => {
          dialog.current?.showModal();
          input.current?.focus();
        }}
      >
        <ClipboardPaste size={16} aria-hidden="true" />
        <span>Вставить список</span>
      </button>
      <dialog
        ref={dialog}
        className="case-paste"
        aria-labelledby="case-paste-title"
        onKeyDown={(event) => {
          event.stopPropagation();
          if ((event.ctrlKey || event.metaKey) && event.code === "KeyS") event.preventDefault();
        }}
        onPaste={(event) => {
          // Spreadsheets may also supply a bitmap of the selected cells.
          if (event.clipboardData.getData("text/plain")) event.stopPropagation();
        }}
      >
        <h3 id="case-paste-title">Вставить список шагов</h3>
        <p>
          Одна строка — один шаг. Из таблицы скопируйте два столбца без заголовков, сначала
          действие, затем ожидаемый результат.
        </p>
        <textarea
          ref={input}
          rows={5}
          aria-label="Текст или строки таблицы"
          placeholder={"Выбрать товар\nДобавить в корзину\nПерейти к оплате"}
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        <div className="case-paste__preview">
          {typeof parsed === "string" && <small role="alert">{parsed}</small>}
          {Array.isArray(parsed) && !steps.length && <p>Здесь появится предпросмотр шагов.</p>}
          {steps.length > 0 && (
            <>
              <strong role="status">
                Добавим {steps.length} {unit} в конец
              </strong>
              <ol>
                {steps.map(({ action, expected }, index) => (
                  <li key={index}>
                    {action}
                    {expected && <span>{expected}</span>}
                  </li>
                ))}
              </ol>
            </>
          )}
        </div>
        <div className="case-paste__actions">
          <button type="button" onClick={() => dialog.current?.close()}>
            Отмена
          </button>
          <button
            type="button"
            disabled={!steps.length}
            onClick={() => {
              dialog.current?.close();
              setText("");
              onInsert(steps);
            }}
          >
            Вставить шаги
          </button>
        </div>
      </dialog>
    </>
  );
}
