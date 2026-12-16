import { describe, expect, it } from "vitest";

import { defaultDashboardWidgets } from "./DashboardReferenceModel.js";
import { updateWidgetDraft, widgetUnavailableReason } from "./DashboardReferenceQuery.js";

describe("dashboard widget capabilities", () => {
  const metric = defaultDashboardWidgets[0]!;

  it("keeps widget controls and explicit THQL clauses in sync without editing filters", () => {
    const updated = updateWidgetDraft(metric, { metric: "Средняя длительность" });
    expect(updated.thql).toBe("from results where muted = false measure averageDuration()");
    expect(updateWidgetDraft(updated, { thql: "from results measure passRate()" }).metric).toBe(
      "Доля успешных"
    );
    const bar = updateWidgetDraft(defaultDashboardWidgets[1]!, { groupBy: "owner" });
    expect(bar.thql).toContain("group by owner measure count()");
    const quoted = 'from results where name = "group by status measure count()"';
    expect(
      updateWidgetDraft({ ...bar, thql: quoted }, { groupBy: "tag", metric: "Доля успешных" }).thql
    ).toBe(quoted);
  });

  it("accepts the supported status metric and rejects silently ignored filters", () => {
    expect(widgetUnavailableReason(metric)).toBeUndefined();
    expect(
      widgetUnavailableReason({
        ...metric,
        kind: "bar",
        groupBy: "owner",
        thql: 'status in ["failed", "broken"] and muted = false'
      })
    ).toBeUndefined();
    expect(
      widgetUnavailableReason({ ...metric, thql: "from results where branch = main" })
    ).toContain("не поддерживается");
    expect(widgetUnavailableReason({ ...metric, thql: "from results surprise" })).toContain(
      "неподдерживаемое выражение"
    );
    expect(widgetUnavailableReason({ ...metric, thql: "from results where" })).toContain(
      "Укажите условие"
    );
  });

  it("does not present missing history or retry data as a computed value", () => {
    expect(widgetUnavailableReason({ ...metric, kind: "line" })).toContain("история");
    expect(widgetUnavailableReason({ ...metric, metric: "Количество ретраев" })).toContain(
      "повторных попыток"
    );
  });
});
