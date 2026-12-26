import { useState } from "react";
import { ChevronDown, Languages } from "lucide-react";
import { changeLanguage, language, type Language } from "./i18n/language.js";
import { languageText } from "./i18n/languageText.js";
import "./LanguagePicker.css";

export function LanguagePicker({ disabled = false }: { disabled?: boolean }) {
  const [next, setNext] = useState<Language>(language);
  const [failed, setFailed] = useState(false);
  return (
    <div className="language-picker">
      <label className="language-picker__label">
        <span>
          <Languages size={16} aria-hidden="true" />
          {languageText.label}
        </span>
        <span className="language-picker__control">
          <select
            value={next}
            disabled={disabled}
            onChange={(event) => {
              setNext(event.currentTarget.value === "en" ? "en" : "ru");
              setFailed(false);
            }}
          >
            <option value="ru" lang="ru">
              {languageText.russian}
            </option>
            <option value="en" lang="en">
              {languageText.english}
            </option>
          </select>
          <ChevronDown size={16} aria-hidden="true" />
        </span>
      </label>
      {next !== language && (
        <div className="language-picker__apply">
          <small role={failed ? "alert" : "status"}>
            {failed ? languageText.unavailable : languageText.reload}
          </small>
          <button
            type="button"
            disabled={disabled}
            onClick={() => setFailed(!changeLanguage(next))}
          >
            {languageText.apply}
          </button>
        </div>
      )}
    </div>
  );
}
