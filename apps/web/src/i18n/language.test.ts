// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const key = "testhistory.language.v1";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  vi.resetModules();
});

describe("language preferences", () => {
  it("translates known statuses and preserves new API values in both languages", async () => {
    for (const [language, passed] of [
      ["ru", "Успешный"],
      ["en", "Passed"]
    ] as const) {
      localStorage.setItem(key, language);
      vi.resetModules();
      const { formatStatus } = await import("../resultStatus.js");
      expect(formatStatus("passed")).toBe(passed);
      for (const external of ["retryable", "constructor", "toString", "__proto__"]) {
        expect(formatStatus(external)).toBe(external);
      }
    }
  });
  it("uses Russian on a new profile and ignores values other than the two supported codes", async () => {
    for (const raw of [undefined, "", "fr", "EN", "en-US", '{"language":"en"}']) {
      if (raw === undefined) localStorage.removeItem(key);
      else localStorage.setItem(key, raw);
      vi.resetModules();
      const { language, locale } = await import("./language.js");
      expect([language, locale]).toEqual(["ru", "ru-RU"]);
    }
  });

  it("changes just the language preference before reloading the same route", async () => {
    const setItem = vi.fn();
    const location = { hash: "#case/A-12/history", search: "?tab=run", reload: vi.fn() };
    vi.stubGlobal("window", { localStorage: { getItem: () => null, setItem }, location });
    const { changeLanguage } = await import("./language.js");
    expect(changeLanguage("en")).toBe(true);
    expect(setItem.mock.calls).toEqual([[key, "en"]]);
    expect(location).toMatchObject({ hash: "#case/A-12/history", search: "?tab=run" });
    expect(location.reload).toHaveBeenCalledOnce();
  });

  it("does not reload or lose the page when storage is disabled", async () => {
    const reload = vi.fn();
    vi.stubGlobal("window", {
      get localStorage() {
        throw new Error("blocked");
      },
      location: { reload }
    });
    const { changeLanguage, language } = await import("./language.js");
    expect(language).toBe("ru");
    expect(changeLanguage("en")).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });

  it.each(["ru", "en"])("formats counts, dates and durations consistently in %s", async (code) => {
    localStorage.setItem(key, code);
    const { locale, message } = await import("./language.js");
    const { formatDayCount, formatResultCount } = await import("../localizedCounts.js");
    const { formatHistoryDate } = await import("../resultFormatters.js");
    const { formatDurationSeconds, formatFileSize } = await import("../unitFormatters.js");
    const { formatResultDuration } = await import("../referenceScreens/LaunchesResultDuration.js");
    const english = code === "en";
    expect(locale).toBe(english ? "en-US" : "ru-RU");
    const time = "2026-03-19T13:22:00Z";
    const options = {
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit"
    } as const;
    expect(formatHistoryDate(time)).toBe(
      new Intl.DateTimeFormat(locale, options).format(new Date(time))
    );
    expect(formatHistoryDate("bad")).toBe("bad");
    expect(formatFileSize(1.5 * 1024 ** 2)).toBe(english ? "1.5 MB" : "1,5 МБ");
    expect(formatResultDuration("0,25s")).toBe(english ? "0.25 s" : "0,25 с");
    expect(formatResultDuration("1.20s")).toBe(english ? "1.20 s" : "1,20 с");
    expect(formatDurationSeconds(1.25)).toBe(english ? "1.25 s" : "1,25 с");
    expect(formatDurationSeconds(0.618)).toBe(english ? "618 ms" : "618 мс");
    expect(formatDurationSeconds(61)).toBe(english ? "1 min 1 s" : "1 мин 1 с");
    expect(formatDurationSeconds(65, "padded")).toBe(english ? "1 min 05 s" : "1 мин 05 с");
    expect(formatDurationSeconds(119.6, "padded")).toBe(english ? "2 min 00 s" : "2 мин 00 с");
    for (const n of [
      0,
      1,
      2,
      4,
      5,
      11,
      12,
      14,
      21,
      22,
      25,
      101,
      111,
      121,
      10000,
      ...Array.from({ length: 200 }, (_, i) => (i * 7187) % 18903)
    ]) {
      const last = n % 10,
        teens = n % 100 >= 11 && n % 100 <= 14;
      const one = english ? n === 1 : last === 1 && !teens;
      const few = !english && !teens && last >= 2 && last <= 4;
      const prefix = n.toLocaleString(locale) + " ";
      expect(formatResultCount(n)).toEqual(
        prefix +
          (english
            ? one
              ? "result"
              : "results"
            : one
              ? "результат"
              : few
                ? "результата"
                : "результатов")
      );
      expect(formatDayCount(n)).toEqual(
        prefix + (english ? (one ? "day" : "days") : one ? "день" : few ? "дня" : "дней")
      );
    }
    const label = message("От {0} до {1}", "To {1} from {0}");
    expect(label("{1}", "$&")).toBe(english ? "To $& from {1}" : "От {1} до $&");
  });

  it.each(["en", "ru"])("renders translated authentication controls in %s", async (code) => {
    localStorage.setItem(key, code);
    const { AuthPanel } = await import("../AuthPanel.js");
    const markup = renderToStaticMarkup(createElement(AuthPanel));
    expect(markup).toContain(code === "ru" ? "Войти" : "Sign in");
    expect(markup).toContain(code === "ru" ? "Язык интерфейса" : "Interface language");
    expect(markup).toContain(code === "ru" ? "Показать пароль" : "Show password");
    expect(markup).toContain('lang="ru"');
    expect(markup).toContain('lang="en"');
  });

  it("keeps the v1 widget identifiers, custom titles and queries stable across generated edits", async () => {
    const storageKey = "testhistory.dashboard.widgets.v1";
    const base = {
      id: "dashboard-default-pass-rate",
      title: "Успешность среза",
      kind: "metric",
      groupBy: "status",
      entity: "Результаты тестов",
      metric: "Количество",
      thql: "from results measure count()"
    };
    const saved = [base, { ...base, id: "user", title: "Успешность запуска" }];
    localStorage.setItem(storageKey, JSON.stringify(saved));
    const outputs: string[] = [];
    for (const code of ["ru", "en", "ru"]) {
      localStorage.setItem(key, code);
      vi.resetModules();
      const { loadSavedDashboardWidgets } =
        await import("../referenceScreens/DashboardReferenceStorage.js");
      const { widgetTitle, metricLabel, entityLabel } =
        await import("../referenceScreens/dashboardDisplay.js");
      const { widgetUnavailableReason, updateWidgetDraft } =
        await import("../referenceScreens/DashboardReferenceQuery.js");
      const [migrated, user] = loadSavedDashboardWidgets();
      expect(migrated?.title).toBe("Успешность запуска");
      expect(widgetTitle(migrated!)).toBe(
        code === "en" ? "Launch pass rate" : "Успешность запуска"
      );
      expect(widgetTitle(user!)).toBe(user!.title);
      expect(entityLabel(migrated!.entity)).toBe(
        code === "en" ? "Test results" : "Результаты тестов"
      );
      expect(metricLabel(migrated!.metric)).toBe(code === "en" ? "Count" : "Количество");
      const metrics = ["Количество", "Доля успешных", "Средняя длительность"];
      const outputsForLanguage = [];
      let draft = updateWidgetDraft(migrated!, {});
      for (let i = 0; i < 48; i++) {
        const thql = 'from results where name = "measure count() ' + i + '" measure count()';
        draft = updateWidgetDraft(
          { ...draft, thql },
          { metric: metrics[(i * 7) % metrics.length]! }
        );
        expect(draft.thql).toContain('"measure count() ' + i + '"');
        expect(draft.entity).toBe("Результаты тестов");
        expect(widgetUnavailableReason({ ...draft, kind: "metric" })).toBeUndefined();
        outputsForLanguage.push(draft);
      }
      outputs.push(JSON.stringify(outputsForLanguage));
      expect(JSON.parse(localStorage.getItem(storageKey)!)).toEqual(saved);
    }
    expect(new Set(outputs).size).toBe(1);
  });

  it("matches the same statuses and durations in both languages without changing test data", async () => {
    const outputs = [];
    for (const code of ["ru", "en"]) {
      vi.resetModules();
      localStorage.setItem(key, code);
      const { demoM1Workspace } = await import("../testSupport/m1WorkspaceMock.js");
      const { filterResults, filterLaunchItems } =
        await import("../referenceScreens/LaunchesReferenceModel.js");
      const results = demoM1Workspace.results.map((r, i) => ({
        ...r,
        duration: i % 2 ? "618ms" : "2.00s"
      }));
      const original = JSON.stringify(results);
      outputs.push([
        ...[
          "Провален",
          "Failed",
          "Карантин",
          "Quarantine",
          'status = "failed"',
          "durationMs = 618"
        ].map((query) => filterResults(results, query).map((r) => r.id)),
        ...["Закрыт", "Closed"].map((query) =>
          filterLaunchItems(demoM1Workspace.launchItems, query).map((r) => r.id)
        )
      ]);
      expect(JSON.stringify(results)).toBe(original);
    }
    expect(outputs[0]).toEqual(outputs[1]);
    expect(outputs[0]?.[0]?.length).toBeGreaterThan(0);
    expect(outputs[0]?.[5]?.length).toBeGreaterThan(0);
  });
});
