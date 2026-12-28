import { stabilityPolicy, type StabilityPage, type StabilitySignal } from "@testhistory/contracts";
import {
  Activity,
  BarChart3,
  ChartNoAxesColumn,
  CheckCircle2,
  ChevronDown,
  CircleHelp,
  GitBranch,
  Layers,
  Play,
  Shuffle,
  Timer,
  UsersRound
} from "lucide-react";
import { useEffect, useState } from "react";
import { ScreenTabs } from "../ScreenTabs.js";
import { analyticsText } from "../i18n/analyticsText.js";
import { locale } from "../i18n/language.js";
import { commonText } from "../i18n/commonText.js";
import { stabilityText } from "../i18n/stabilityText.js";
import { operationsText } from "../i18n/operationsText.js";
import { ManagementHeader, ManagementSearch } from "../referenceScreens/ManagementHeader.js";
import { MetricTile } from "../referenceScreens/AnalyticsMetric.js";
import { formatDurationSeconds } from "../unitFormatters.js";
import { getHashFromRoute } from "../workspaceRouting.js";
import {
  EmptyPanel,
  ListToolbar,
  OperationsFilter,
  RefreshAction,
  ReadMessage,
  useOperationsPage
} from "./OperationsCommon.js";
import { projectApi, useOperationsRead } from "./operationsApi.js";
import "./Stability.css";

export function AnalyticsTabs({ active }: { active: "overview" | "stability" }) {
  return (
    <ScreenTabs
      className="operations-tabs"
      label={commonText.analytics}
      activeId={active}
      items={[
        { id: "overview", icon: BarChart3, label: stabilityText.overview, href: "#analytics" },
        {
          id: "stability",
          icon: Activity,
          label: stabilityText.title,
          href: "#analytics/stability"
        }
      ]}
    />
  );
}

function StabilitySummary({ data }: { data?: StabilityPage | undefined }) {
  const missing = commonText.unspecified;
  return (
    <div className="stability-summary" aria-label={analyticsText.analyticsSummary}>
      <div>
        <MetricTile
          icon={<Play size={19} />}
          tone="accent"
          label={stabilityText.launches}
          value={data?.launches ?? missing}
        />
        <MetricTile
          icon={<Layers size={19} />}
          tone="accent"
          label={stabilityText.variants}
          value={data?.variants ?? missing}
        />
      </div>
      <div>
        <MetricTile
          icon={<Shuffle size={19} />}
          tone="broken"
          label={stabilityText.flaky}
          value={data?.flaky ?? missing}
        />
        <MetricTile
          icon={<Timer size={19} />}
          tone="failed"
          label={stabilityText.slow}
          value={data?.slow ?? missing}
        />
        <MetricTile
          icon={<CheckCircle2 size={19} />}
          tone="passed"
          label={stabilityText.recovered}
          value={data?.recovered ?? missing}
        />
      </div>
    </div>
  );
}

function SignalRow({ signal: item }: { signal: StabilitySignal }) {
  const name = item.name || item.caseId;
  const owners = item.owners.join(", ");
  const href = getHashFromRoute({
    mode: "launch",
    launchId: item.launchId,
    resultId: item.resultId
  });
  return (
    <tr>
      <th scope="row">
        <a className="operations-result typography-role-body" href={href} title={name}>
          {name}
        </a>
        {(item.branch || owners) && (
          <div className="stability-context">
            {item.branch && (
              <small title={item.branch}>
                <GitBranch size={13} aria-hidden="true" />
                <span>{item.branch}</span>
              </small>
            )}
            {owners && (
              <small title={owners}>
                <UsersRound size={13} aria-hidden="true" />
                <span>{owners}</span>
              </small>
            )}
          </div>
        )}
      </th>
      <td>
        {item.flaky && (
          <span className="operations-state is-partial">{stabilityText.flakyResult}</span>
        )}
        {item.slow && (
          <span className="operations-state is-failed">{stabilityText.slowerResult}</span>
        )}
      </td>
      <td data-label={stabilityText.failures}>
        <strong>{item.failures}</strong> / {item.observations}
        <small>{stabilityText.changes(item.transitions)}</small>
      </td>
      <td data-label={stabilityText.attempts}>
        <strong>{item.retries}</strong>
        {item.recoveries > 0 && <small>{stabilityText.recoveries(item.recoveries)}</small>}
      </td>
      <td data-label={stabilityText.latest} className={item.slow ? "stability-delay" : undefined}>
        {item.latestMs === undefined
          ? commonText.unspecified
          : formatDurationSeconds(item.latestMs / 1000)}
      </td>
      <td data-label={stabilityText.median}>
        {item.medianMs === undefined
          ? commonText.unspecified
          : formatDurationSeconds(item.medianMs / 1000)}
        <small>{stabilityText.basis(item.samples)}</small>
      </td>
    </tr>
  );
}

const kinds = {
  flaky: stabilityText.flaky,
  slow: stabilityText.slow,
  recovered: stabilityText.recovered
};
function StabilityPanel({ projectId }: { projectId: string }) {
  const [kind, setKind] = useState<keyof typeof kinds | "">("");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const { query: params, reset, controls } = useOperationsPage();
  useEffect(() => {
    if (search.trim() === query) return;
    const timeout = setTimeout(() => {
      setQuery(search.trim());
      reset();
    }, 250);
    return () => clearTimeout(timeout);
  }, [search, query, reset]);
  if (kind) params.set("kind", kind);
  if (query) params.set("query", query);
  const { data, loading, refresh, error } = useOperationsRead<StabilityPage>(
    projectApi(projectId) + "analytics/stability?" + params.toString()
  );
  function clear() {
    setKind("");
    setSearch("");
    setQuery("");
    reset();
  }
  return (
    <>
      <StabilitySummary data={data} />
      <section className="operations-panel" aria-label={stabilityText.title}>
        <ListToolbar title={stabilityText.results} icon={ChartNoAxesColumn} total={data?.total}>
          <ManagementSearch
            label={stabilityText.query}
            placeholder={stabilityText.query}
            maxLength={200}
            value={search}
            onChange={setSearch}
          />
          <OperationsFilter
            label={stabilityText.signal}
            all={stabilityText.allSignals}
            choices={kinds}
            value={kind}
            onChange={(value) => {
              setKind(value);
              reset();
            }}
          />
          <RefreshAction loading={loading} refresh={refresh} />
        </ListToolbar>
        {!data ? (
          <ReadMessage error={error} refresh={refresh} />
        ) : (
          <>
            {!data.items.length ? (
              <EmptyPanel reset={kind || query || data.offset ? clear : undefined}>
                {data.variants ? stabilityText.healthy : stabilityText.noData}
              </EmptyPanel>
            ) : (
              <div className="operations-scroll">
                <table className="operations-table operations-summary-table stability-table">
                  <thead>
                    <tr>
                      <th>{stabilityText.test}</th>
                      <th>{stabilityText.signal}</th>
                      <th>{stabilityText.failures}</th>
                      <th>{stabilityText.attempts}</th>
                      <th>{stabilityText.latest}</th>
                      <th>{stabilityText.median}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.items.map((item) => (
                      <SignalRow
                        key={JSON.stringify([item.launchId, item.resultId])}
                        signal={item}
                      />
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {controls(stabilityText.title, data)}
          </>
        )}
      </section>
      <details className="stability-explanation">
        <summary>
          <CircleHelp size={17} aria-hidden="true" />
          {stabilityText.explanation}
          <ChevronDown size={16} aria-hidden="true" />
        </summary>
        <div>
          <section>
            <h3>
              <Shuffle size={16} aria-hidden="true" />
              {stabilityText.flaky}
            </h3>
            <p>{stabilityText.rule(stabilityPolicy.failureTransitions)}</p>
          </section>
          <section>
            <h3>
              <Timer size={16} aria-hidden="true" />
              {stabilityText.slowerResult}
            </h3>
            <p>
              {stabilityText.durationRule(
                stabilityPolicy.durationRatio.toLocaleString(locale),
                stabilityPolicy.durationDeltaMs,
                stabilityPolicy.baselineSamples
              )}
            </p>
          </section>
        </div>
      </details>
    </>
  );
}

export function StabilityScreen({ projectId }: { projectId?: string | undefined }) {
  return (
    <section
      className="management-page management-layout stability-screen"
      aria-label={commonText.analytics}
    >
      <ManagementHeader
        icon={BarChart3}
        title={commonText.analytics}
        description={stabilityText.scope(stabilityPolicy.launchLimit)}
      />
      <AnalyticsTabs active="stability" />
      {projectId ? (
        <StabilityPanel key={projectId} projectId={projectId} />
      ) : (
        <EmptyPanel>{operationsText.noProject}</EmptyPanel>
      )}
    </section>
  );
}
