import { formatFileSize } from "./unitFormatters.js";
import { commonText } from "./i18n/commonText.js";
import { locale } from "./i18n/language.js";
import { workspaceText } from "./i18n/workspaceText.js";
import { statusLabels } from "./resultStatus.js";
import React from "react";

import type { ResultStatus } from "./m1Workspace.js";

export function EmptyState({ title, copy }: { title: string; copy: string }) {
  return (
    <div className="empty-state">
      <strong>{title}</strong>
      <span>{copy}</span>
    </div>
  );
}

export function ReadOnlyAction({
  icon,
  label,
  title = workspaceText.useApiOrWorkerAction
}: {
  icon?: React.ReactNode;
  label: string;
  title?: string;
}) {
  return (
    <span className="readonly-action" title={title}>
      {icon}
      {label}
      <small>{commonText.readOnlyLowercase}</small>
    </span>
  );
}

export function formatListCount(value: number): string {
  return value.toLocaleString(locale);
}

export { formatFileSize as formatBytes };
export function StatusBadge({ status }: { status: ResultStatus }) {
  return <span className={`status ${status}`}>{statusLabels[status]}</span>;
}

export function ProjectionStateMessage({
  copy,
  icon,
  title
}: {
  copy: string;
  icon: React.ReactNode;
  title: string;
}) {
  return (
    <div className="projection-state-message">
      {icon}
      <span>
        <strong>{title}</strong>
        <small>{copy}</small>
      </span>
    </div>
  );
}
