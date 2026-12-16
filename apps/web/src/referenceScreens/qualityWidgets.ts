import { useBoardWidgets, type BoardWidget, type BoardWidgetConfig } from "./WidgetSettings.js";
import { projectSlice } from "./qualityMetrics.js";
import { useProjectLaunchTrends } from "./useProjectLaunchTrend.js";

type Option = NonNullable<BoardWidget["options"]>[number];

const launchWindow: Option = {
  key: "window",
  label: "Запуски в выбранных ветках",
  initial: "global",
  choices: [
    ["global", "Как на дашборде"],
    ["1", "Последний запуск"],
    ["5", "Последние 5"],
    ["10", "Последние 10"],
    ["20", "Последние 20"]
  ]
};

const display: Option = {
  key: "display",
  label: "Формат",
  initial: "count",
  choices: [
    ["count", "Количество"],
    ["percent", "Доля, %"]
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
  rate: widget("rate", "Успешность", {
    key: "denominator",
    label: "Расчёт доли успешных",
    initial: "all",
    choices: [
      ["all", "Среди всех результатов"],
      ["executed", "Без пропущенных и неизвестных"]
    ]
  }),
  issues: widget("issues", "Сбои", {
    key: "kind",
    label: "Учитывать результаты",
    initial: "all",
    choices: [
      ["all", "Проваленные и сломанные"],
      ["failed", "Только проваленные"],
      ["broken", "Только сломанные"]
    ]
  }),
  affected: widget("launches", "Запуски со сбоями", display),
  duration: widget("duration", "Время p95", {
    key: "measure",
    label: "Время p95",
    initial: "latest",
    choices: [
      ["latest", "В последнем запуске"],
      ["maximum", "Максимум за период"]
    ]
  }),
  chart: widget("chart", "Динамика проекта", {
    key: "metric",
    label: "Метрика по умолчанию",
    initial: "rate",
    choices: [
      ["rate", "Успешность"],
      ["issues", "Сбои"],
      ["duration", "Время p95"]
    ]
  }),
  distribution: widget("distribution", "Статусы результатов", display),
  queue: widget(
    "queue",
    "Последние запуски",
    {
      key: "rows",
      label: "Строк до раскрытия",
      initial: "5",
      choices: [
        ["3", "3"],
        ["5", "5"],
        ["10", "10"],
        ["20", "20"]
      ]
    },
    [
      { key: "branch", label: "Ветка" },
      { key: "rate", label: "Успешность" },
      { key: "duration", label: "Время p95" }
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
        ? "Нет доступа к аналитике"
        : status === "error"
          ? "Не удалось загрузить данные"
          : status !== "ready"
            ? "Загрузка…"
            : !slice.launches.length
              ? "Нет результатов за период"
              : null;
    return { config, slice, notice };
  }

  return { trend: { ...base, retry: trends.retry }, branches, selected, launches, view };
}
