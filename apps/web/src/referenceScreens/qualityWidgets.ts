import { commonText } from "../i18n/commonText.js";
import { qualityText } from "../i18n/qualityText.js";
import { useBoardWidgets, type BoardWidget, type BoardWidgetConfig } from "./WidgetSettings.js";
import { projectSlice } from "./qualityMetrics.js";
import { useProjectLaunchTrends } from "./useProjectLaunchTrend.js";

type Option = NonNullable<BoardWidget["options"]>[number];

const launchWindow: Option = {
  key: "window",
  label: qualityText.launchesOnSelectedBranches,
  initial: "global",
  choices: [
    ["global", qualityText.useDashboardSetting],
    ["1", qualityText.latestLaunch],
    ["5", qualityText.last5],
    ["10", qualityText.last10],
    ["20", qualityText.last20]
  ]
};

const display: Option = {
  key: "display",
  label: qualityText.format,
  initial: "count",
  choices: [
    ["count", commonText.count],
    ["percent", qualityText.share]
  ]
};

function widget(
  id: string,
  title: string,
  option: Option,
  columns?: BoardWidget["columns"]
): BoardWidget {
  return {
    id: "quality-" + id,
    title,
    source: "results",
    options: [launchWindow, option],
    ...(columns ? { columns } : {})
  };
}

const specs = {
  rate: widget("rate", commonText.passRate, {
    key: "denominator",
    label: qualityText.passRateCalculation,
    initial: "all",
    choices: [
      ["all", qualityText.allResults],
      ["executed", qualityText.excludeSkippedUnknownResults]
    ]
  }),
  issues: widget("issues", qualityText.failures, {
    key: "kind",
    label: qualityText.resultsToInclude,
    initial: "all",
    choices: [
      ["all", qualityText.failedAndBroken],
      ["failed", qualityText.failedOnly],
      ["broken", qualityText.brokenOnly]
    ]
  }),
  affected: widget("launches", qualityText.launchesWithFailures, display),
  duration: widget("duration", qualityText.p95Duration, {
    key: "measure",
    label: qualityText.p95Duration,
    initial: "latest",
    choices: [
      ["latest", qualityText.inTheLatestLaunch],
      ["maximum", qualityText.highestInPeriod]
    ]
  }),
  chart: widget("chart", qualityText.projectTrends, {
    key: "metric",
    label: qualityText.defaultMetric,
    initial: "rate",
    choices: [
      ["rate", commonText.passRate],
      ["issues", qualityText.failures],
      ["duration", qualityText.p95Duration]
    ]
  }),
  distribution: widget("distribution", commonText.resultStatuses, display),
  queue: widget(
    "queue",
    qualityText.recentLaunches,
    {
      key: "rows",
      label: qualityText.rowsBeforeExpanding,
      initial: "5",
      choices: [
        ["3", "3"],
        ["5", "5"],
        ["10", "10"],
        ["20", "20"]
      ]
    },
    [
      { key: "branch", label: commonText.branch },
      { key: "rate", label: commonText.passRate },
      { key: "duration", label: qualityText.p95Duration }
    ]
  )
};

const widgets = Object.values(specs);
export type QualityView = {
  config: BoardWidgetConfig;
  slice: ReturnType<typeof projectSlice>;
  notice: string | null;
};

export function useQualityWidgets(projectId: string, branch: string, limit: number) {
  const configs = useBoardWidgets(widgets);
  const trends = useProjectLaunchTrends(
    projectId,
    configs.map((config) => config.thql)
  );
  const base = trends.get();
  const all = base.read?.series ?? [];
  const branches = Array.from(
    new Set(all.map((point) => point.branch).filter((value): value is string => !!value))
  ).sort((a, b) => a.localeCompare(b));
  const selected = branches.includes(branch) ? branch : "";
  const timeline = selected ? all.filter((point) => point.branch === selected) : all;
  const launches = timeline.slice(-limit);
  const slices = new Map<string, QualityView["slice"]>();

  function view(key: keyof typeof specs): QualityView {
    const config = configs[widgets.indexOf(specs[key])]!;
    const size = Number(config.value("window")) || limit;
    const trend = trends.get(config.thql);
    const sliceKey = size + ":" + trend.key;
    let slice = slices.get(sliceKey);
    if (!slice) {
      // Apply the window before THQL so a sparse match cannot pull in older launches.
      let points = size === limit ? launches : timeline.slice(-size);
      if (config.thql) {
        const ids = new Set(points.map((point) => point.id));
        points = trend.read?.series.filter((point) => ids.has(point.id)) ?? [];
      }
      slice = projectSlice(points, "", size);
      slices.set(sliceKey, slice);
    }
    const status = base.status === "ready" ? trend.status : base.status;
    const notice =
      status === "denied"
        ? qualityText.accessToAnalyticsDenied
        : status === "error"
          ? qualityText.couldntLoadData
          : status !== "ready"
            ? qualityText.loading
            : !slice.launches.length
              ? qualityText.noResultsPeriod
              : null;
    return { config, slice, notice };
  }

  return { trend: { ...base, retry: trends.retry }, branches, selected, launches, view };
}
