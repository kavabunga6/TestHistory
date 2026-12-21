import type { Verdict } from "./runApi.js";
import type { runProgress } from "./runFilters.js";
import "./RunOverview.css";

type Stats = ReturnType<typeof runProgress>;
export type ResultFilter = Verdict | "all";

const labels = {
  passed: "Пройдено",
  failed: "Провалено",
  blocked: "Блокировано",
  retest: "На ретест",
  skipped: "Пропущено",
  untested: "Без проверки"
};
const outcomes = Object.keys(labels) as Verdict[];

export function Progress({ stats, primary = false }: { stats: Stats; primary?: boolean }) {
  return (
    <div className="runs-progress">
      <div>
        <strong className={primary ? "typography-role-title" : "typography-role-heading"}>
          {stats.percent}%
        </strong>
        <span>
          Отмечено {stats.done} из {stats.total}
        </span>
      </div>
      <div className="runs-track" aria-hidden="true">
        {outcomes.map((key) => (
          <i className={key} key={key} style={{ flexGrow: stats.counts[key] }} />
        ))}
      </div>
    </div>
  );
}

export function RunOverview({
  stats,
  filter
}: {
  stats: Stats;
  filter?: { value: ResultFilter; onChange: (value: ResultFilter) => void };
}) {
  return (
    <section
      className="runs-overview"
      aria-label={filter ? "Итоги прогона" : "Итоги выбранных прогонов"}
    >
      <Progress stats={stats} primary />
      <div
        className="runs-outcomes"
        role={filter ? "group" : undefined}
        aria-label={filter ? "Результат проверки" : undefined}
      >
        {outcomes.map((key) => {
          const value = (
            <>
              <strong className="typography-role-heading">{stats.counts[key]}</strong>
              <span className="typography-role-meta">{labels[key]}</span>
            </>
          );
          return filter ? (
            <button
              type="button"
              key={key}
              className={key}
              aria-label={labels[key] + " · " + stats.counts[key]}
              aria-pressed={filter.value === key}
              title={filter.value === key ? "Все результаты" : "Фильтр по результату"}
              onClick={() => filter.onChange(filter.value === key ? "all" : key)}
            >
              {value}
            </button>
          ) : (
            <div className={key} key={key}>
              {value}
            </div>
          );
        })}
      </div>
    </section>
  );
}
