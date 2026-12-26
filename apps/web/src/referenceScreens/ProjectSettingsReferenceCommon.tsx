import { commonText } from "../i18n/commonText.js";
import { locale } from "../i18n/language.js";
import { settingsText } from "../i18n/settingsText.js";
import type { ReactNode } from "react";
import { ShieldCheck } from "lucide-react";

import type { ProjectSettingsAccess } from "../projectSettings.js";

export function SummaryMetric({ label, value }: { label: string; value: string }) {
  return (
    <span className="project-settings__summary-item">
      <strong>{value}</strong>
      <span>{label}</span>
    </span>
  );
}

export function formatSettingsDate(value: string | undefined, empty = settingsText.neverUsed) {
  if (value === undefined || value.trim() === "") {
    return empty;
  }
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) {
    return value;
  }
  return new Intl.DateTimeFormat(locale, {
    dateStyle: "short",
    timeStyle: "short"
  }).format(date);
}

export function SettingsErrorState({
  message,
  onRetry
}: {
  message: string;
  onRetry?: (() => void) | undefined;
}) {
  return (
    <section className="project-settings__panel project-settings__error-state" role="alert">
      <div>
        <strong>{settingsText.requestFailed}</strong>
        <p>{message}</p>
      </div>
      {onRetry ? (
        <button className="project-settings__button" type="button" onClick={onRetry}>
          {commonText.retryLoading}
        </button>
      ) : null}
    </section>
  );
}

export function SettingsAccessState({ access }: { access: ProjectSettingsAccess }) {
  const message =
    access.state === "read-only"
      ? settingsText.youHaveReadOnlyAccess
      : settingsText.roleDoesntAllowYouAccess;

  return (
    <section
      className={`project-settings__panel project-settings__access-state project-settings__access-state--${access.state}`}
      role={access.state === "denied" ? "alert" : "status"}
    >
      <PanelTitle icon={<ShieldCheck size={18} />} title={settingsText.settingsAccess} />
      <p>{message}</p>
    </section>
  );
}

export function SwitchControl({
  accessibleName,
  checked,
  label,
  onChange
}: {
  accessibleName?: string;
  checked: boolean;
  label: string;
  onChange: () => void;
}) {
  return (
    <button
      aria-label={accessibleName}
      aria-checked={checked}
      className="project-settings__switch"
      role="switch"
      type="button"
      onClick={onChange}
    >
      <span className="project-settings__switch-track" aria-hidden="true">
        <span />
      </span>
      <span>{label}</span>
    </button>
  );
}

export function PanelTitle({ icon, title }: { icon: ReactNode; title: string }) {
  return (
    <div className="project-settings__panel-title">
      {icon}
      <h2>{title}</h2>
    </div>
  );
}

export function Badge({
  children,
  tone = "blue"
}: {
  children: ReactNode;
  tone?: "amber" | "blue" | "gray" | "green" | "red";
}) {
  return (
    <span className={`project-settings__badge project-settings__badge--${tone}`}>{children}</span>
  );
}
