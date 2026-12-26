import { automationText } from "../i18n/automationText.js";
import { commonText } from "../i18n/commonText.js";
import { Plus } from "lucide-react";
import type { ReactNode } from "react";
import type { AutomationWorkspaceData } from "../automationApi.js";

export type AutomationPanelProps = {
  data: AutomationWorkspaceData;
  creating: boolean;
  setCreating: (value: boolean) => void;
  onChanged: () => Promise<void>;
};

export function AutomationFormError({ error }: { error: string | undefined }) {
  return error ? (
    <div className="automation-form-error" role="alert">
      {error}
    </div>
  ) : null;
}

export function StatusChip({ status }: { status: string }) {
  const labels: Record<string, string> = {
    active: commonText.enabled,
    disabled: automationText.disabled,
    archived: commonText.archive,
    queued: automationText.queued,
    running: automationText.running,
    succeeded: commonText.success,
    failed: commonText.error,
    canceled: automationText.canceled,
    pending: commonText.pending,
    processing: automationText.delivering,
    delivered: automationText.delivered,
    retrying: automationText.retrying,
    dead: automationText.deliveryFailed
  };
  return (
    <span className={`automation-status automation-status--${status}`}>
      {labels[status] ?? status}
    </span>
  );
}

export function EmptyAutomation({
  icon,
  title,
  copy,
  actionLabel,
  onAction
}: {
  icon: ReactNode;
  title: string;
  copy: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className={`automation-empty${onAction ? " automation-empty--actionable" : ""}`}>
      {icon}
      <strong>{title}</strong>
      <span>{copy}</span>
      {onAction && actionLabel ? (
        <button className="reference-primary-action" onClick={onAction} type="button">
          <Plus size={16} aria-hidden="true" /> {actionLabel}
        </button>
      ) : null}
    </div>
  );
}
