import { uiExamples, uiTerms } from "./i18n/interfaceTerms.js";
import { statusText } from "./i18n/statusText.js";
import { accountText } from "./i18n/accountText.js";
import { commonText } from "./i18n/commonText.js";
import { ALargeSmall, Minus, RotateCcw, Plus } from "lucide-react";
import { useEffect, useState } from "react";

import { ModalCloseButton, ModalDialog } from "./ModalDialog.js";
import {
  defaultTypographyPreferences,
  normalizeTypographyPreferences,
  typographyCategories,
  type TypographyCategory,
  type TypographyPreferences
} from "./typographyPreferences.js";
import "./TypographySettingsDialog.css";

export function TypographySettingsDialog({
  onCancel,
  onPreview,
  onSave,
  open,
  value
}: {
  onCancel: () => void;
  onPreview: (value: TypographyPreferences) => void;
  onSave: (value: TypographyPreferences) => void;
  open: boolean;
  value: TypographyPreferences;
}) {
  const [draft, setDraft] = useState(value);

  useEffect(() => {
    if (open) {
      setDraft(value);
    }
  }, [open, value]);

  if (!open) {
    return null;
  }

  const updateCategory = (category: TypographyCategory, size: number) => {
    const next = normalizeTypographyPreferences({ ...draft, [category]: size });
    setDraft(next);
    onPreview(next);
  };

  const reset = () => {
    const next = { ...defaultTypographyPreferences };
    setDraft(next);
    onPreview(next);
  };

  return (
    <ModalDialog
      className="typography-dialog"
      backdropClassName="typography-dialog-backdrop"
      labelledBy="typography-dialog-title"
      describedBy="typography-dialog-description"
      onClose={onCancel}
    >
      <header className="typography-dialog__header">
        <span className="typography-dialog__header-icon" aria-hidden="true">
          <ALargeSmall size={20} />
        </span>
        <h2 id="typography-dialog-title">{accountText.textSize}</h2>
        <ModalCloseButton label={accountText.closeTextSettings} onClose={onCancel} />
      </header>

      <div className="modal-dialog__body typography-dialog__body">
        <p id="typography-dialog-description">{accountText.theseFourTextSizesApply}</p>
        {typographyCategories.map((category) => (
          <section className="typography-dialog__category" key={category.id}>
            <div className="typography-dialog__control">
              <div>
                <h3>{category.label}</h3>
                <p>{category.description}</p>
              </div>
              <div className="typography-dialog__stepper">
                <button
                  aria-label={accountText.decreaseSize(category.label)}
                  disabled={draft[category.id] <= category.min}
                  type="button"
                  onClick={() => updateCategory(category.id, draft[category.id] - 1)}
                >
                  <Minus size={15} />
                </button>
                <output aria-live="polite">
                  {draft[category.id]} {uiTerms.pixels}
                </output>
                <button
                  aria-label={accountText.increaseSize(category.label)}
                  disabled={draft[category.id] >= category.max}
                  type="button"
                  onClick={() => updateCategory(category.id, draft[category.id] + 1)}
                >
                  <Plus size={15} />
                </button>
              </div>
              <input
                aria-label={accountText.textSizeWithValue(category.label)}
                max={category.max}
                min={category.min}
                step={1}
                type="range"
                value={draft[category.id]}
                onChange={(event) => updateCategory(category.id, Number(event.target.value))}
              />
            </div>
            <TypographyPreview category={category.id} />
          </section>
        ))}
      </div>

      <footer className="typography-dialog__footer">
        <button className="typography-dialog__reset" type="button" onClick={reset}>
          <RotateCcw size={15} />
          {commonText.resetToDefaults}
        </button>
        <button className="typography-dialog__cancel" type="button" onClick={onCancel}>
          {commonText.cancel}
        </button>
        <button className="typography-dialog__save" type="button" onClick={() => onSave(draft)}>
          {commonText.save}
        </button>
      </footer>
    </ModalDialog>
  );
}

function TypographyPreview({ category }: { category: TypographyCategory }) {
  if (category === "title") {
    return (
      <div className="typography-preview typography-preview--title">
        <small>{uiExamples.testClass}</small>
        <strong className="typography-role-title">{accountText.checkout}</strong>
      </div>
    );
  }
  if (category === "heading") {
    return (
      <div className="typography-preview typography-preview--heading">
        <span className="typography-preview__tab typography-role-heading">
          {commonText.testResults}
        </span>
        <strong className="typography-role-heading">{commonText.resultHistory}</strong>
        <span>{accountText.sectionContent}</span>
      </div>
    );
  }
  if (category === "body") {
    return (
      <div className="typography-preview typography-preview--body">
        <span aria-hidden="true">✓</span>
        <strong className="typography-role-body">{accountText.checkSignForm}</strong>
        <button className="typography-role-body" tabIndex={-1} type="button">
          {commonText.openResult}
        </button>
      </div>
    );
  }
  return (
    <div className="typography-preview typography-preview--meta">
      <span className="typography-role-meta">{accountText.value27Tests}</span>
      <span className="typography-role-meta">{statusText.failed.label}</span>
      <small className="typography-role-meta">09.08 · 12:17</small>
      <code className="typography-role-meta">{uiTerms.endToEnd}</code>
    </div>
  );
}
