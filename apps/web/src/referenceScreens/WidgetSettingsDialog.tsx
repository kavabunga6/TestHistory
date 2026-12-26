import { commonText } from "../i18n/commonText.js";
import { qualityText } from "../i18n/qualityText.js";
import { useDashboardStorage } from "./useDashboardPreferences.js";
import type { AutomationCoverageReadModel } from "@testhistory/contracts";
import { RotateCcw } from "lucide-react";
import { ModalCloseButton } from "../ModalDialog.js";
import { useEffect, useRef, useState } from "react";
import { getJson } from "../apiHttp.js";
import { toUserErrorMessage, UserFacingRequestError } from "../userFacingErrors.js";
import { formatCount } from "./AnalyticsReferenceModel.js";
import { DashboardDialogShell } from "./DashboardDialogShell.js";
import { loadLaunchDashboardAggregate } from "./DashboardReferenceAggregateData.js";
import type { ProjectLaunchTrendRead } from "./useProjectLaunchTrend.js";
import type { BoardWidget, WidgetDraft } from "./WidgetSettings.js";

const sources = {
  results: {
    title: qualityText.projectResults,
    unit: commonText.resultsCount,
    fields: "status, name, testCaseId, durationMs, historyId, launchId, projectId, uuid",
    examples: ['status in ["failed", "broken"]', "durationMs >= 10000", qualityText.nameSignIn]
  },
  cases: {
    title: commonText.manualTestCases,
    unit: qualityText.testCases,
    fields:
      "priority, folder, section, tag, assignee, workflowStatus, automationStatus, automationId, linked, name, id, cf",
    examples: ['priority in ["critical", "high"]', "linked = false", 'tag = "smoke"']
  },
  launch: {
    title: commonText.launchResults,
    unit: commonText.resultsCount,
    fields: "status, muted, owner, tag, suite, layer, severity, durationMs, name, testCaseId",
    examples: [
      'status in ["failed", "broken"] and muted = false',
      'tag = "smoke"',
      "durationMs > 5000"
    ]
  }
};

async function preview(
  spec: BoardWidget,
  projectId: string | undefined,
  thql: string,
  signal: AbortSignal
) {
  if (spec.source === "launch") {
    if (!spec.launchId) throw new Error("Missing launch");
    const { widgets, totalResults } = await loadLaunchDashboardAggregate(
      spec.launchId,
      [
        {
          id: "settings-preview",
          title: spec.title,
          kind: "bar",
          entity: commonText.testResults,
          metric: commonText.count,
          groupBy: "status",
          thql: "from results" + (thql ? " where " + thql : "") + " group by status measure count()"
        }
      ],
      signal
    );
    const widget = widgets[0];
    if (widget?.status !== "ready") throw new UserFacingRequestError("http", 400);
    return !thql && spec.includeMutedByDefault ? totalResults : widget.filteredCount;
  }
  if (!projectId) throw new Error("Missing project");
  if (spec.source === "cases") {
    const query = new URLSearchParams({ limit: "1", days: "7" });
    if (thql) query.set("thql", thql);
    const data = await getJson<AutomationCoverageReadModel>(
      "/api/v1/projects/" + encodeURIComponent(projectId) + "/automation-coverage?" + query,
      { signal }
    );
    if (data.kind !== "automation-coverage" || data.projectId !== projectId)
      throw new UserFacingRequestError("invalid-response");
    return data.total;
  }
  const read = await getJson<ProjectLaunchTrendRead>("/api/v1/analytics/run", {
    method: "POST",
    signal,
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ query: { entity: "results", projectId, thql, groupBy: ["status"] } })
  });
  return read.result.metrics.count;
}

export function WidgetSettingsDialog({
  initial,
  defaults,
  projectId,
  spec,
  onSave,
  onClose
}: {
  initial: WidgetDraft;
  defaults: WidgetDraft;
  projectId?: string | undefined;
  spec: BoardWidget;
  onSave: (value: WidgetDraft) => Promise<void>;
  onClose: () => void;
}) {
  const storage = useDashboardStorage();
  const [draft, setDraft] = useState(initial);
  const [result, setResult] = useState<{ status: "pending" | "ok" | "error"; text: string }>();
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const source = sources[spec.source];
  const pending = result?.status === "pending";
  const valid = !!draft.title.trim() && (!spec.columns?.length || draft.columns.length > 0);
  const limit = spec.source === "cases" ? 4000 : spec.source === "results" ? 2000 : 1900;
  function change(patch: Partial<WidgetDraft>) {
    request.current?.abort();
    setResult(undefined);
    setDraft((current) => {
      const next = { ...current, ...patch };
      if (
        spec.customTitle &&
        patch.title === undefined &&
        current.title === spec.customTitle(current)
      )
        next.title = spec.customTitle(next);
      return next;
    });
  }
  async function submit(save: boolean) {
    if (pending || (save && !valid) || !storage.checkSession()) return;
    const value = { ...draft, title: draft.title.trim(), thql: draft.thql.trim() };
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    if (!save || (result?.status !== "ok" && value.thql && value.thql !== defaults.thql)) {
      setResult({ status: "pending", text: commonText.checkingQuery });
      try {
        if (
          spec.source === "launch" &&
          /\b(from\s+results|order\s+by|group\s+by|limit\s+\d+|measure\s+\w+\s*\()/i.test(
            value.thql.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g, "")
          )
        )
          throw new UserFacingRequestError("http", 400);
        const count = await preview(spec, projectId, value.thql, controller.signal);
        if (controller.signal.aborted) return;
        if (!Number.isSafeInteger(count) || count < 0)
          throw new UserFacingRequestError("invalid-response");
        setResult({
          status: "ok",
          text: source.unit + (" " + qualityText.matchingTheQuery + " ") + formatCount(count)
        });
      } catch (error) {
        if (!controller.signal.aborted)
          setResult({
            status: "error",
            text:
              error instanceof UserFacingRequestError && error.status === 400
                ? qualityText.checkFieldsThqlSyntaxEnter
                : toUserErrorMessage(error, qualityText.couldntValidateQueryTryAgain)
          });
        return;
      }
    }
    if (save) await onSave(value);
  }
  return (
    <DashboardDialogShell labelledBy="board-edit-title" className="board-edit" onClose={onClose}>
      <header className="dashboard-reference-modal-head">
        <div>
          <span>{source.title}</span>
          <h2 id="board-edit-title">{commonText.configureWidget}</h2>
        </div>
        <ModalCloseButton label={qualityText.closeSettings} onClose={onClose} />
      </header>
      <div className="modal-dialog__body dashboard-reference-modal-body board-edit-body">
        <label>
          {commonText.title}
          <input
            data-dialog-initial-focus
            value={draft.title}
            maxLength={120}
            onChange={(event) => change({ title: event.target.value })}
          />
        </label>
        <div className="board-edit-query">
          <label>
            {qualityText.thqlFilter}
            <textarea
              placeholder={
                spec.source === "launch" && !spec.includeMutedByDefault
                  ? qualityText.noConditionAllResultsOutside
                  : qualityText.noConditionAllRecords
              }
              spellCheck={false}
              aria-describedby="board-edit-help"
              value={draft.thql}
              maxLength={limit}
              onChange={(event) => change({ thql: event.target.value })}
            />
          </label>
          <div className="board-edit-actions">
            <button
              type="button"
              className="dashboard-reference-secondary-button"
              disabled={pending}
              onClick={() => void submit(false)}
            >
              {commonText.checkQuery}
            </button>
            {result && (
              <span role={result.status === "error" ? "alert" : "status"}>{result.text}</span>
            )}
          </div>
          <p id="board-edit-help">
            {qualityText.availableFields} {source.fields}
            {qualityText.combineConditionsOrOr}
          </p>
          <div className="board-examples" aria-label={qualityText.exampleConditions}>
            {source.examples.map((example) => (
              <button
                type="button"
                key={example}
                title={qualityText.insertCondition}
                onClick={() => change({ thql: example })}
              >
                {example}
              </button>
            ))}
          </div>
        </div>
        {spec.options?.length ? (
          <div className="board-edit-options">
            {spec.options.map(({ key, label, choices }) => (
              <label key={key}>
                {label}
                <select
                  value={draft.options[key]}
                  onChange={(event) => {
                    const value = event.target.value;
                    change({ options: { ...draft.options, [key]: value } });
                  }}
                >
                  {choices.map(([id, text]) => (
                    <option key={id} value={id}>
                      {text}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
        ) : null}
        {spec.columns?.length ? (
          <fieldset>
            <legend>{qualityText.showInWidget}</legend>
            {spec.columns.map(({ key, label }) => (
              <label key={key}>
                <input
                  type="checkbox"
                  checked={draft.columns.includes(key)}
                  onChange={(event) =>
                    change({
                      columns: event.target.checked
                        ? [...draft.columns, key]
                        : draft.columns.filter((c) => c !== key)
                    })
                  }
                />
                {label}
              </label>
            ))}
            {!draft.columns.length && <span role="alert">{qualityText.selectLeastOneItem}</span>}
          </fieldset>
        ) : null}
      </div>
      <footer className="dashboard-reference-modal-footer">
        <button
          type="button"
          className="board-edit-reset"
          aria-label={qualityText.reset}
          title={qualityText.restoreOriginalSettings}
          onClick={() => change(defaults)}
        >
          <RotateCcw size={15} aria-hidden />
          <span>{qualityText.reset}</span>
        </button>
        <button type="button" className="dashboard-reference-secondary-button" onClick={onClose}>
          {commonText.cancel}
        </button>
        <button
          type="button"
          className="dashboard-reference-primary-button"
          disabled={!valid || pending}
          onClick={() => void submit(true)}
        >
          {commonText.save}
        </button>
      </footer>
    </DashboardDialogShell>
  );
}
