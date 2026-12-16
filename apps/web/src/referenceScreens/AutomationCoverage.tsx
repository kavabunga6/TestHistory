import type { AutomationCoverageReadModel } from "@testhistory/contracts";
import {
  Bot,
  ChevronRight,
  Flag,
  Link2,
  ListChecks,
  RefreshCw,
  Search,
  Unlink2,
  UserRound
} from "lucide-react";
import { getHashFromRoute } from "../workspaceRouting.js";
import { formatCount } from "./AnalyticsReferenceModel.js";
import { priorityLabels } from "./casePropertyOptions.js";
import { CoverageDelta, CoverageTrend } from "./CoverageTrend.js";
import { formatted } from "./qualityMetrics.js";
import { ReferenceListPagination } from "./ReferenceListPagination.js";
import { useAutomationCoverage } from "./useAutomationCoverage.js";
import { useBoardWidget, type BoardWidgetConfig } from "./WidgetSettings.js";
import "./AutomationCoverage.css";

const filters = [
  { id: "all", label: "Все", field: "total" },
  { id: "linked", label: "С АТ", field: "linked" },
  { id: "unlinked", label: "Без АТ", field: "unlinked" }
] as const;

export function AutomationCoverage({ projectId, scope }: { projectId: string; scope: string }) {
  const summary = useBoardWidget({
    id: "coverage-current",
    title: "Покрытие автотестами",
    source: "cases",
    options: [
      {
        key: "metric",
        label: "Показатель в центре",
        initial: "rate",
        choices: [
          ["rate", "Доля кейсов с АТ"],
          ["linked", "Количество с АТ"],
          ["unlinked", "Количество без АТ"]
        ]
      }
    ]
  });
  const trend = useBoardWidget({
    id: "coverage-trend",
    title: "Динамика покрытия",
    source: "cases",
    options: [
      {
        key: "curve",
        label: "Вид графика",
        initial: "step",
        choices: [
          ["step", "Ступенчатый"],
          ["line", "Линейный"]
        ]
      }
    ]
  });
  const list = useBoardWidget({
    id: "coverage-cases",
    title: "Ручные кейсы",
    source: "cases",
    options: [
      {
        key: "sort",
        label: "Сортировать по",
        initial: "name",
        choices: [
          ["name", "Названию"],
          ["id", "ID кейса"],
          ["priority", "Приоритету"],
          ["section", "Разделу"],
          ["assignee", "Ответственному"],
          ["automationCount", "Количеству АТ"]
        ]
      },
      {
        key: "order",
        label: "Порядок",
        initial: "asc",
        choices: [
          ["asc", "По возрастанию"],
          ["desc", "По убыванию"]
        ]
      }
    ],
    columns: [
      { key: "id", label: "ID кейса" },
      { key: "section", label: "Раздел" },
      { key: "priority", label: "Приоритет" },
      { key: "assignee", label: "Ответственный" }
    ]
  });
  const {
    options,
    update,
    refresh,
    data: reports,
    loading,
    error
  } = useAutomationCoverage(projectId, scope, summary, trend, list);
  if (!reports)
    return (
      <div
        role={error ? "alert" : "status"}
        className={"dashboard-reference-data-state" + (error ? " is-error" : "")}
      >
        {error === "denied"
          ? "Нет доступа к тест-кейсам проекта."
          : error
            ? "Не удалось загрузить данные об автоматизации."
            : "Загружаем покрытие автотестами…"}
        {error === "failed" && (
          <div className="board-recover">
            {[summary, trend, list].map((c, index) => (
              <span key={index}>
                {c.title}
                {c.settings}
              </span>
            ))}
          </div>
        )}
        {error === "failed" && (
          <button className="dashboard-reference-secondary-button" type="button" onClick={refresh}>
            Повторить
          </button>
        )}
      </div>
    );
  const { summary: data } = reports;
  const { page, items } = reports.list;
  const metric = summary.value("metric");
  const rate = data.total ? (100 * data.linked) / data.total : null;
  const hasFilters = options.filter !== "all" || !!options.q.trim();
  return (
    <>
      <div className="coverage-top" aria-busy={loading}>
        <section className="board-panel quality-distribution coverage-current">
          <div className="board-section-head">
            <h2>
              <Bot aria-hidden size={19} />
              <span>{summary.title}</span>
              {summary.settings}
            </h2>
            <button
              type="button"
              className="board-refresh"
              aria-label="Обновить покрытие"
              title="Обновить покрытие"
              disabled={loading}
              onClick={refresh}
            >
              <RefreshCw aria-hidden size={16} />
            </button>
          </div>
          <div className="quality-share">
            <div
              className="quality-ring"
              style={{
                background: "conic-gradient(var(--board-passed) " + (rate ?? 0) + "%, #e3eaf5 0)"
              }}
            >
              <div>
                <strong className="quality-number">
                  {metric === "rate"
                    ? formatted(rate, "rate")
                    : formatCount(metric === "linked" ? data.linked : data.unlinked)}
                </strong>
                <span>{metric === "unlinked" ? "без АТ" : "с АТ"}</span>
              </div>
            </div>
            <div className="coverage-counts">
              {filters.map(({ id, label, field }) => (
                <button
                  key={id}
                  type="button"
                  data-filter={id}
                  aria-pressed={options.filter === id && list.thql === summary.thql}
                  disabled={list.thql !== summary.thql}
                  title={
                    list.thql !== summary.thql ? "У списка и сводки разные запросы" : undefined
                  }
                  onClick={() => update({ filter: id })}
                >
                  <span>{id === "all" ? "Всего кейсов" : label}</span>
                  <strong>{formatCount(data[field])}</strong>
                </button>
              ))}
            </div>
          </div>
          <footer className="quality-focus">
            <span title={summary.thql}>
              {summary.thql ? "По фильтру THQL" : "Активные и черновики"}
            </span>
            <CoverageDelta series={data.series} />
          </footer>
        </section>
        <CoverageTrend
          config={trend}
          data={reports.trend}
          key={reports.trend.days + trend.thql}
          onDays={(days) => update({ days })}
        />
      </div>
      {reports.trend.historyPartial && (
        <p className="coverage-info">
          До первой сохранённой версии некоторых кейсов история неполная. Эти дни пропущены на
          графике.
        </p>
      )}
      <section className="board-panel coverage-cases">
        <div className="board-section-head">
          <h2>
            <ListChecks aria-hidden size={18} />
            <span>{list.title}</span>
            {list.settings}
          </h2>
          <div role="group" aria-label="Связь с автотестами" className="boards-switch">
            {filters.map(({ id, label }) => (
              <button
                type="button"
                key={id}
                aria-pressed={options.filter === id}
                onClick={() => update({ filter: id })}
              >
                {label}
              </button>
            ))}
          </div>
          <label className="coverage-search">
            <Search size={16} aria-hidden />
            <input
              type="search"
              maxLength={2048}
              value={options.q}
              onChange={(event) => update({ q: event.target.value })}
              aria-label="Поиск по названию кейса, ID кейса или автотеста"
              placeholder="Название, ID кейса или АТ"
            />
          </label>
        </div>
        {list.thql && (
          <p className="coverage-query">
            <b>THQL</b> <code>{list.thql}</code> · Найдено {loading ? "…" : formatCount(page.total)}
          </p>
        )}
        <div className="coverage-rows" aria-busy={loading}>
          {loading ? (
            <p role="status">Обновляем список…</p>
          ) : items.length ? (
            items.map((item) => <CoverageRow config={list} item={item} key={item.id} />)
          ) : (
            <p role="status">
              {list.thql
                ? "Нет кейсов по выбранным условиям."
                : !reports.list.total
                  ? "В проекте пока нет активных ручных кейсов или черновиков."
                  : options.q.trim()
                    ? "По вашему запросу ничего не найдено."
                    : options.filter === "unlinked"
                      ? "У всех ручных кейсов есть автотесты."
                      : "У ручных кейсов пока нет привязанных автотестов."}
              {hasFilters && (
                <button
                  type="button"
                  className="quality-more"
                  onClick={() => update({ filter: "all", q: "" })}
                >
                  Сбросить фильтры
                </button>
              )}
            </p>
          )}
          {!loading && page.total > 25 && (
            <ReferenceListPagination
              label="Ручные кейсы"
              count={page.total}
              offset={page.offset}
              returned={page.returned}
              page={Math.floor(page.offset / options.limit)}
              pageSize={options.limit}
              onPageChange={(index) => update({ offset: index * options.limit })}
              onPageSizeChange={(limit) => update({ limit })}
            />
          )}
        </div>
      </section>
    </>
  );
}

function CoverageRow({
  item,
  config
}: {
  config: BoardWidgetConfig;
  item: AutomationCoverageReadModel["items"][number];
}) {
  const count = item.automationIds.length;
  const Icon = count ? Link2 : Unlink2;
  const priority = item.priority && priorityLabels[item.priority as keyof typeof priorityLabels];
  const href = getHashFromRoute({
    mode: "case",
    testCaseId: item.id,
    testCaseTab: "overview",
    caseFromCoverage: true
  });
  return (
    <a
      className={"coverage-row" + (config.shown("assignee") ? "" : " without-owner")}
      href={href}
      data-linked={!!count}
    >
      <span className="coverage-row-main">
        <strong>{item.name}</strong>
        <span className="coverage-meta">
          {config.shown("id") && (
            <span className="coverage-id" title={item.id}>
              {item.id}
            </span>
          )}
          {config.shown("section") && item.section && <span>{item.section}</span>}
          {config.shown("priority") && priority && (
            <span data-priority={item.priority}>
              <Flag size={12} aria-hidden />
              {priority}
            </span>
          )}
        </span>
      </span>
      {config.shown("assignee") && (
        <span className="coverage-owner">
          {item.assignee && (
            <>
              <UserRound size={14} aria-hidden />
              {item.assignee}
            </>
          )}
        </span>
      )}
      <span className="coverage-state" title={count ? item.automationIds.join(", ") : undefined}>
        <Icon aria-hidden size={15} />
        {count ? count + " АТ" : "Без АТ"}
      </span>
      <ChevronRight className="coverage-open" aria-hidden size={17} />
    </a>
  );
}
