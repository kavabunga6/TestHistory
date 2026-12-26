import { commonText } from "./i18n/commonText.js";
import { workspaceText } from "./i18n/workspaceText.js";
import { ChevronRight, CircleDot, GitBranch, ShieldCheck } from "lucide-react";

import { getDeniedUiModel, type ApiState, type PermissionDeniedError } from "./api.js";

import { type Launch } from "./m1Workspace.js";

import { StatusBadge } from "./workspaceCommon.js";

import { modeLabels, type WorkspaceMode } from "./workspaceRouting.js";
export function WorkspaceHeader({
  apiState,
  launch,
  mode,
  projectName
}: {
  apiState: ApiState;
  launch: Launch;
  mode: WorkspaceMode;
  projectName?: string | undefined;
}) {
  const denied = apiState.denied !== undefined;
  const apiLabel = apiState.loading
    ? workspaceText.connectingToTheApi
    : denied
      ? workspaceText.accessDenied
      : apiState.error
        ? commonText.apiUnavailable
        : workspaceText.apiConnected;
  const title = denied ? workspaceText.accessDenied : modeLabels[mode];

  return (
    <header className="workspace-header">
      <div className="header-copy">
        <div className="breadcrumbs" aria-label={workspaceText.breadcrumb}>
          <span>{projectName ?? commonText.projects}</span>
          <ChevronRight size={14} />
          <span>{modeLabels[mode]}</span>
          {title !== modeLabels[mode] ? (
            <>
              <ChevronRight size={14} />
              <span>{title}</span>
            </>
          ) : null}
        </div>
        <div className="title-row">
          <h1>{title}</h1>
          {denied ? <span className="denied-pill">{workspaceText.accessDenied}</span> : null}
          {!denied && mode !== "launch" ? <StatusBadge status="passed" /> : null}
        </div>
        {!denied ? (
          <div className="header-meta">
            <span>
              <GitBranch size={14} /> {launch.branch}
            </span>
            <span>{launch.build}</span>
            <span>{launch.environment}</span>
            <span>{launch.started}</span>
          </div>
        ) : null}
      </div>

      <div className="header-actions">
        <span className={`live-pill ${apiState.error || denied ? "offline" : "online"}`}>
          <CircleDot size={13} /> {apiLabel}
        </span>
      </div>
    </header>
  );
}

export function DeniedWorkspaceShell({
  denied,
  requestedMode
}: {
  denied: PermissionDeniedError;
  requestedMode: WorkspaceMode;
}) {
  const model = getDeniedUiModel(denied);

  return (
    <section className="denied-shell" aria-label={workspaceText.accessRestrictions}>
      <div className="denied-hero">
        <ShieldCheck size={22} />
        <div>
          <span className="eyebrow">{commonText.accessPermissions}</span>
          <h2>{model.title}</h2>
          <p>{model.message}</p>
        </div>
        <span className="denied-pill">{workspaceText.accessDenied}</span>
      </div>

      <div className="denied-contract" aria-label={workspaceText.accessSummary}>
        <span>
          {commonText.section} <strong>{modeLabels[requestedMode]}</strong>
        </span>
        <span>
          {commonText.reason} <strong>{model.reason}</strong>
        </span>
        <span>
          {workspaceText.resource} <strong>{model.resource}</strong>
        </span>
      </div>

      <section className="denied-grid" aria-label={workspaceText.unavailableAreas}>
        {model.surfaces.map((surface) => (
          <article className="denied-card" key={surface.id}>
            <div>
              <span className="ready-pill">{surface.badge}</span>
              <h3>{surface.title}</h3>
              <p>{surface.copy}</p>
            </div>
            <span
              className="denied-readonly-action"
              title={workspaceText.contactAccessAdministratorPerformAction}
            >
              {surface.actionLabel}
            </span>
          </article>
        ))}
      </section>
    </section>
  );
}
