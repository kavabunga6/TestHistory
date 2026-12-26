import { commonText } from "../i18n/commonText.js";
import { defectsText } from "../i18n/defectsText.js";
import type { ReactNode } from "react";
import {
  AlertCircle,
  ArrowLeft,
  ArrowUpRight,
  Bug,
  CalendarDays,
  ChevronRight,
  ClipboardCheck,
  Clock3,
  ListChecks,
  Rocket,
  type LucideIcon,
  CheckCircle2,
  CircleDashed,
  CircleHelp,
  PauseCircle,
  Trash2,
  XCircle
} from "lucide-react";
import type { TestResult } from "../m1Workspace.js";
import { formatHistoryDate } from "../resultFormatters.js";
import { formatVerdict } from "../resultStatus.js";
import { CopyButton } from "../CopyButton.js";
import { DefectDescription } from "./DefectDescription.js";
import {
  getDefectDetails,
  formatCount,
  formatDefectStatus,
  type DefectSummary,
  type DefectReferenceLink,
  type DefectResultLink
} from "./DefectsReferenceModel.js";

export function DefectEmptyState({ requestedId }: { requestedId?: string | undefined }) {
  return (
    <section
      className="defects-reference-detail-panel empty"
      aria-label={defectsText.defectDetails}
    >
      <div className="defects-reference-empty-state">
        <Bug size={28} />
        <strong>{requestedId ? defectsText.defectNotFound : defectsText.selectDefectView}</strong>
        {requestedId ? <span>{defectsText.checkLinkOrSelectDefect}</span> : null}
      </div>
    </section>
  );
}

export function DefectDetails({
  defect,
  onBackToList,
  onDeleteDefect
}: {
  defect: DefectSummary;
  onBackToList: () => void;
  onDeleteDefect?: ((id: string) => void) | undefined;
}) {
  const {
    description,
    firstSeen,
    lastSeen,
    linkedResults,
    firstResult,
    launches,
    testCases,
    owners,
    highestSeverity,
    diagnostic
  } = getDefectDetails(defect);

  return (
    <section
      className="defects-reference-detail-panel"
      aria-label={defectsText.selectedDefectInformation}
      data-mobile-selected-detail
    >
      <button className="defects-reference-mobile-back" type="button" onClick={onBackToList}>
        <ArrowLeft aria-hidden="true" size={16} />
        {defectsText.backToDefects}
      </button>
      <header className="defects-reference-detail-header">
        <div className="defects-reference-detail-title">
          <div className="defects-reference-detail-meta">
            <span className={`defects-reference-status typography-role-meta ${defect.status}`}>
              {defect.status === "closed" ? <CheckCircle2 size={15} /> : <AlertCircle size={15} />}
              {formatDefectStatus(defect.status)}
            </span>
            <span className="defect-id">
              <code>#{defect.id.replace(/^defect:/i, "")}</code>
              <CopyButton label={defectsText.copyDefectId} value={defect.id} />
            </span>
          </div>
          <h2 className="typography-role-title">{defect.title}</h2>
        </div>
        {firstResult !== undefined || onDeleteDefect !== undefined ? (
          <div className="defects-reference-detail-actions">
            {firstResult && (
              <a href={firstResult.href}>
                {commonText.openResult}
                <ArrowUpRight aria-hidden="true" size={16} />
              </a>
            )}
            {onDeleteDefect && (
              <button
                className="danger"
                title={defectsText.removeDefectFromActiveLinks}
                type="button"
                onClick={() => onDeleteDefect(defect.id)}
              >
                <Trash2 aria-hidden="true" size={16} />
                {commonText.delete}
              </button>
            )}
          </div>
        ) : null}
      </header>

      {(firstSeen || lastSeen || owners.length > 0 || highestSeverity) && (
        <div className="defects-reference-triage">
          {firstSeen && (
            <span>
              <CalendarDays size={15} />
              {defectsText.firstSeen}{" "}
              <time dateTime={firstSeen}>{formatHistoryDate(firstSeen)}</time>
            </span>
          )}
          {lastSeen && lastSeen !== firstSeen && (
            <span>
              <Clock3 size={15} />
              {defectsText.lastSeen} <time dateTime={lastSeen}>{formatHistoryDate(lastSeen)}</time>
            </span>
          )}
          {owners.length > 0 && (
            <span>
              {defectsText.testOwners} <strong>{owners.join(", ")}</strong>
            </span>
          )}
          {highestSeverity && (
            <span>
              {defectsText.highestTestSeverity}{" "}
              <strong>
                {
                  {
                    critical: defectsText.critical,
                    normal: defectsText.normal,
                    minor: defectsText.low
                  }[highestSeverity]
                }
              </strong>
            </span>
          )}
        </div>
      )}

      <div className="defects-reference-detail-grid">
        <div className="defect-evidence">
          {description && <DefectDescription text={description} title={defect.title} />}
          {diagnostic && diagnostic !== description && (
            <DefectDescription text={diagnostic} title={defect.title} diagnostic />
          )}
          <DefectSection
            title={commonText.testResults}
            icon={ListChecks}
            count={linkedResults.length}
          >
            <DefectResultList linkedResults={linkedResults} title={defect.title} />
          </DefectSection>
        </div>

        <div className="defect-links">
          <DefectSection title={commonText.launches} icon={Rocket} count={launches.length}>
            <DefectSimpleList
              empty={defectsText.noLaunchInformation}
              items={launches}
              label={commonText.launch}
            />
          </DefectSection>
          <DefectSection
            title={commonText.testCases}
            icon={ClipboardCheck}
            count={testCases.length}
          >
            <DefectSimpleList
              empty={commonText.noTestCases}
              items={testCases}
              label={commonText.testCase}
            />
          </DefectSection>
        </div>
      </div>
    </section>
  );
}

function DefectSection({
  children,
  icon: Icon,
  title,
  count
}: {
  children: ReactNode;
  icon: LucideIcon;
  title: string;
  count: number;
}) {
  return (
    <section className="defects-reference-section">
      <header>
        <h3>
          <Icon size={18} aria-hidden="true" />
          {title} ({formatCount(count)})
        </h3>
      </header>
      {children}
    </section>
  );
}

function DefectSimpleList({
  empty,
  items,
  label
}: {
  empty: string;
  items: DefectReferenceLink[];
  label: string;
}) {
  if (items.length === 0) return <p>{empty}</p>;
  return (
    <div className="defects-reference-simple-list">
      {items.map((item, index) => (
        <div key={item.id}>
          <a href={item.href} title={item.copyId ? item.id : item.label}>
            <small>
              {label} {index + 1}
            </small>
            <strong>{item.label}</strong>
            <ChevronRight size={16} aria-hidden="true" />
          </a>
          {item.copyId && <CopyButton label={defectsText.copyTestCaseId} value={item.id} />}
        </div>
      ))}
    </div>
  );
}

function DefectResultList({
  linkedResults,
  title
}: {
  linkedResults: DefectResultLink[];
  title: string;
}) {
  if (linkedResults.length === 0) return <p>{defectsText.noTestResults}</p>;

  const hasContext = linkedResults.some((result) => result.tags.length || result.owner);
  const hasDuration = linkedResults.some((result) => result.duration && result.duration !== "—");
  return (
    <div
      className="defects-reference-result-list"
      data-context={hasContext}
      data-duration={hasDuration}
    >
      <div className="defects-reference-result-head typography-role-meta" aria-hidden="true">
        <span>{commonText.status}</span>
        <span>{commonText.result}</span>
        {hasContext && <span>{defectsText.ownerTags}</span>}
        {hasDuration && <span>{commonText.duration}</span>}
      </div>
      {linkedResults.map((result) => {
        const showLaunchAsTitle = title === result.name && Boolean(result.launchName);
        return (
          <a className="defects-reference-result-row" href={result.href} key={result.id}>
            <span
              className={`defects-reference-result-status typography-role-meta ${result.status}`}
            >
              <DefectResultStatusIcon status={result.status} />
              {formatVerdict(result.status)}
            </span>
            <span className="defect-result-name">
              <strong>{showLaunchAsTitle ? result.launchName : result.name}</strong>
              {!showLaunchAsTitle && result.launchName && <small>{result.launchName}</small>}
              {result.startedAt && (
                <time dateTime={result.startedAt}>{formatHistoryDate(result.startedAt)}</time>
              )}
            </span>
            {hasContext && (
              <span className="defects-reference-result-context">
                <strong>{result.owner || commonText.unassigned}</strong>
                {result.tags.length > 0 && (
                  <span className="defects-reference-result-tags">
                    {result.tags.map((tag) => (
                      <small key={tag}>{tag}</small>
                    ))}
                  </span>
                )}
              </span>
            )}
            {hasDuration && <time className="defect-duration">{result.duration || "—"}</time>}
            <ArrowUpRight size={16} aria-hidden="true" />
          </a>
        );
      })}
    </div>
  );
}

function DefectResultStatusIcon({ status }: { status: TestResult["status"] }) {
  if (status === "passed") return <CheckCircle2 aria-hidden="true" size={17} />;
  if (status === "failed") return <XCircle aria-hidden="true" size={17} />;
  if (status === "broken") return <AlertCircle aria-hidden="true" size={17} />;
  if (status === "unknown") return <CircleHelp aria-hidden="true" size={17} />;
  if (status === "muted") return <PauseCircle aria-hidden="true" size={17} />;
  return <CircleDashed aria-hidden="true" size={17} />;
}
