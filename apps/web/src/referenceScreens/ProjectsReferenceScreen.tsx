import { commonText } from "../i18n/commonText.js";
import { settingsText } from "../i18n/settingsText.js";
import { ArrowRight, BookOpen, RefreshCw } from "lucide-react";
import { useMemo, useState } from "react";

import type { ApiProjectReadModel } from "../m1WorkspaceApiTypes.js";
import type { ProjectListStatus } from "../projectSelection.js";

import { ManagementHeader, ManagementSearch } from "./ManagementHeader.js";
import "./ProjectsReferenceScreen.css";

export function ProjectsReferenceScreen({
  error,
  onRetry,
  onSelectProject,
  projects = [],
  selectedProjectId,
  status = "ready"
}: {
  error?: string | undefined;
  onRetry?: (() => void) | undefined;
  onSelectProject?: ((projectId: string) => void) | undefined;
  projects?: ApiProjectReadModel[] | undefined;
  selectedProjectId?: string | undefined;
  status?: ProjectListStatus | undefined;
}) {
  const [query, setQuery] = useState("");
  const visibleProjects = useMemo(() => filterProjects(projects, query), [projects, query]);
  const loading = status === "idle" || status === "loading";

  return (
    <main className="projects-reference management-page" aria-label={commonText.projects}>
      <section className="management-layout" aria-labelledby="projects-reference-title">
        <ManagementHeader
          icon={BookOpen}
          title={commonText.projects}
          titleId="projects-reference-title"
          badge={
            status === "ready" && <span className="management-badge">{visibleProjects.length}</span>
          }
          description={settingsText.selectProjectWorkTestsLaunches}
        >
          <ManagementSearch
            label={settingsText.searchProjects}
            placeholder={settingsText.nameKeyId}
            disabled={status !== "ready" || projects.length === 0}
            value={query}
            onChange={setQuery}
          />
          {status === "ready" && onRetry !== undefined ? (
            <button
              className="management-action"
              aria-label={commonText.refresh}
              title={settingsText.refreshProjects}
              onClick={onRetry}
              type="button"
            >
              <RefreshCw aria-hidden="true" size={16} />
              <span>{commonText.refresh}</span>
            </button>
          ) : null}
        </ManagementHeader>
        <section className="projects-reference__catalog" aria-label={settingsText.projectList}>
          {status === "ready" ? (
            <span className="management-sr-only" role="status" aria-live="polite">
              {query.trim()
                ? settingsText.foundOfProjects(visibleProjects.length, projects.length)
                : settingsText.totalProjects(projects.length)}
            </span>
          ) : null}

          <div className="projects-reference__grid" role="list" aria-busy={loading}>
            {loading ? (
              <ProjectListMessage
                title={settingsText.loadingProjects}
                body={settingsText.fetchingAvailableProjects}
              />
            ) : status === "error" ? (
              <ProjectListMessage
                title={settingsText.couldntLoadProjects}
                body={error ?? settingsText.checkConnectionTryAgain}
                onRetry={onRetry}
              />
            ) : projects.length === 0 ? (
              <ProjectListMessage
                title={settingsText.noProjectsAvailableYet}
                body={settingsText.createProjectOrAskAccess}
              />
            ) : visibleProjects.length === 0 ? (
              <ProjectListMessage
                title={settingsText.noProjectsFound}
                body={settingsText.noResultsFor(query.trim())}
                actionLabel={settingsText.clearSearch}
                onRetry={() => setQuery("")}
              />
            ) : (
              visibleProjects.map((project) => (
                <ProjectCard
                  key={project.id}
                  onSelectProject={onSelectProject}
                  project={project}
                  selected={project.id === selectedProjectId}
                />
              ))
            )}
          </div>
        </section>
      </section>
    </main>
  );
}

function ProjectCard({
  onSelectProject,
  project,
  selected
}: {
  onSelectProject?: ((projectId: string) => void) | undefined;
  project: ApiProjectReadModel;
  selected: boolean;
}) {
  const name = project.name?.trim() || project.key?.trim() || project.id;
  const key = project.key?.trim();

  return (
    <article
      aria-current={selected ? "true" : undefined}
      className="projects-reference__card"
      role="listitem"
    >
      <header className="projects-reference__project-cell">
        <span
          className="projects-reference__logo"
          aria-hidden="true"
          style={{ backgroundColor: projectColor(project.id) }}
        >
          {projectInitials(name, key)}
        </span>
        <span className="projects-reference__project-copy">
          <span className="projects-reference__project-title">
            <span>{name}</span>
            {selected ? (
              <span className="projects-reference__current">{settingsText.selected}</span>
            ) : null}
          </span>
          {key ? (
            <span className="projects-reference__project-key">
              {settingsText.key} {key}
            </span>
          ) : null}
        </span>
      </header>
      <div className="projects-reference__project-meta">
        <span>{settingsText.projectId}</span>
        <code title={project.id}>{project.id}</code>
      </div>
      <button
        className="projects-reference__open management-action"
        disabled={onSelectProject === undefined}
        onClick={() => onSelectProject?.(project.id)}
        type="button"
      >
        {selected ? settingsText.openDashboard : settingsText.selectProject}
        <ArrowRight aria-hidden="true" size={16} />
      </button>
    </article>
  );
}

function ProjectListMessage({
  actionLabel = commonText.retry,
  body,
  onRetry,
  title
}: {
  actionLabel?: string;
  body: string;
  onRetry?: (() => void) | undefined;
  title: string;
}) {
  return (
    <div className="projects-reference__empty management-empty" role="listitem">
      <BookOpen aria-hidden="true" />
      <strong>{title}</strong>
      <p>{body}</p>
      {onRetry !== undefined ? (
        <button className="management-action" onClick={onRetry} type="button">
          {actionLabel}
        </button>
      ) : null}
    </div>
  );
}

export function filterProjects(projectItems: ApiProjectReadModel[], query: string) {
  const normalizedQuery = query.trim().toLocaleLowerCase();
  if (normalizedQuery === "") {
    return projectItems;
  }

  return projectItems.filter((project) =>
    [project.id, project.key ?? "", project.name ?? ""]
      .join(" ")
      .toLocaleLowerCase()
      .includes(normalizedQuery)
  );
}

function projectInitials(name: string, key?: string): string {
  const source = key || name;
  const words = source.trim().split(/\s+/);
  return words.length > 1
    ? words
        .slice(0, 2)
        .map((word) => word[0] ?? "")
        .join("")
        .toUpperCase()
    : source.slice(0, 2).toUpperCase();
}

function projectColor(id: string): string {
  const colors = ["#2563eb", "#0f766e", "#7c3aed", "#b45309", "#be185d"];
  const hash = Array.from(id).reduce((value, character) => value + character.charCodeAt(0), 0);
  return colors[hash % colors.length] ?? colors[0] ?? "#2563eb";
}
