import { historyPoint, project, testCase, testCases } from "./ui-api-fixture-data.mjs";

// Keep the original automated case IDs (and the launch evidence they refer to)
// intact. The manual case is deliberately a separate, linked entity.
const projectId = project.id;
const projectBase = "/api/v1/projects/" + projectId;
const caseBase = "/api/v1/test-cases";
const outcomes = [
  "failed",
  "passed",
  "passed",
  "passed",
  "broken",
  "passed",
  "passed",
  "passed",
  "passed",
  "failed",
  "passed",
  "passed"
];
const history = outcomes.map((status, i) => ({
  ...historyPoint,
  status,
  ...(i
    ? {
        launchId: "L-" + (1289 - i),
        launchName:
          i % 3 === 0 ? "Nightly · Checkout" : "PR-" + (1289 - i) + " Checkout Regression",
        launchCreatedAt: new Date(
          Date.parse(historyPoint.launchCreatedAt) - i * 86400000
        ).toISOString(),
        resultUuid: historyPoint.resultUuid + "-" + i,
        durationMs: 950 + ((i * 177) % 617)
      }
    : {}),
  parameters: [{ name: "browser", value: i % 3 === 1 ? "Firefox" : "Chrome" }]
}));
const primary = {
  ...testCase,
  projectId,
  history,
  totalResults: history.length,
  passRate: history.filter((item) => item.status === "passed").length / history.length,
  firstSeenAt: history.at(-1).launchCreatedAt
};
// Two linked tests can share the same launch without being retries of one another.
const targets = [primary, ...testCases.slice(1, 9)].map((item) => ({
  ...item,
  history: item.history
    .slice()
    .reverse()
    .map((point) => ({
      ...point,
      attemptKey: point.launchId + "::historyId:" + point.historyId
    }))
}));
const descriptions = [
  ["Оплата картой после повторного входа", "Оплата/Банковские карты", "critical", 0, 3],
  ["Поиск по части названия товара", "Каталог/Поиск", "high", 1],
  ["Оформление заказа с доставкой", "Заказы/Оформление", "high", 2],
  ["Оплата с мобильного устройства", "Оплата/Банковские карты", "medium", 3],
  ["Возврат заказа с промокодом", "Заказы/Возвраты", "medium", 8],
  ["Удаление сохранённой карты", "Оплата/Банковские карты", "low"],
  ["Доступ к истории заказов без авторизации", "Личный кабинет/Доступ", "high", 6],
  ["Навигация по корзине с клавиатуры", "Корзина/Доступность", "medium", 7],
  ["Повторная отправка кода подтверждения", "Личный кабинет/Доступ", "high"],
  ["Закрытие заказа после возврата", "Заказы/Возвраты", "medium"],
  ["Синхронизация цен с витриной", "Каталог/Цены", "high", 4],
  ["Скорость поиска при смене региона", "Каталог/Поиск", "low", 5],
  ["Изменение количества товара", "Корзина", "medium"],
  ["Отклонение просроченной карты", "Оплата/Банковские карты", "high"],
  ["Частичный возврат покупки", "Заказы/Возвраты", "high"],
  ["Выбор пункта самовывоза", "Заказы/Оформление", "medium"],
  ["Оплата по QR-коду", "Оплата/СБП", "high"],
  ["Восстановление пароля по телефону", "Личный кабинет/Доступ", "high"]
];
const manualSteps = [
  {
    action: "Добавить товар в корзину и перейти к оформлению.",
    expected: "В корзине один товар. Сумма заказа совпадает с ценой на витрине."
  },
  {
    action: "Завершить сеанс и повторно войти в тот же аккаунт.",
    expected: "Корзина сохранилась, выбранная карта доступна для оплаты."
  },
  {
    action: "Выбрать сохранённую карту и нажать «Оплатить».",
    expected: "Банк запрашивает подтверждение операции."
  },
  {
    action: "Подтвердить списание в приложении банка.",
    expected: "На экране появились номер оплаченного заказа и ссылка на чек."
  }
];
const specification = {
  description:
    "Проверяем, что после повторной авторизации покупатель может завершить оплату без повторного ввода реквизитов.",
  precondition: "У покупателя есть сохранённая карта. Товар доступен для заказа.",
  manualSteps,
  expectedResult: "Заказ отмечен как оплаченный. Сумма списана один раз.",
  issues: ["PAY-337"],
  testKeys: ["PAY-1042"],
  layer: "E2E"
};
const manual = descriptions.map(([name, section, priority, ...indices], i) => {
  const id = "TC-" + (1042 + i);
  const linked = indices.map((index) => targets[index]);
  const target = linked[0];
  const automation = target && { id: target.id, name: target.name, workflowStatus: "active" };
  const automations = linked.map((item) => ({
    id: item.id,
    name: item.name,
    workflowStatus: item.testCase.workflowStatus,
    totalResults: item.totalResults,
    lastStatus: item.lastStatus,
    passRate: item.passRate,
    lastSeenAt: item.lastSeenAt
  }));
  const points = linked
    .flatMap((item) => item.history)
    .sort(
      (a, b) =>
        a.launchCreatedAt.localeCompare(b.launchCreatedAt) ||
        a.resultUuid.localeCompare(b.resultUuid)
    );
  return {
    ...target,
    history: points,
    historyIds: linked.flatMap((item) => item.historyIds),
    totalResults: points.length,
    lastStatus: points.at(-1)?.status ?? "unknown",
    passRate: points.length
      ? points.filter((point) => point.status === "passed").length / points.length
      : 0,
    flakyScore: 0,
    projectId,
    id,
    name,
    canEdit: true,
    ...(automation ? { automation, automations } : {}),
    testCase: {
      id,
      name,
      projectId,
      manual: true,
      workflowStatus: i === 5 ? "draft" : "active",
      members: [["Анна Волкова", "Илья Серов", "Мария Орлова"][i % 3]],
      tags: [
        ["checkout", "regression"],
        ["smoke", "web"],
        ["api", "orders"],
        ["mobile"],
        ["refund", "promo"],
        ["cards"]
      ][i % 6],
      updatedAt: "2026-06-03T08:30:00Z",
      ...(automation
        ? { automationId: automation.id, automationIds: automations.map((item) => item.id) }
        : {}),
      ...(i === 0 ? specification : {}),
      caseProperties: {
        section,
        priority,
        template: "steps",
        type: "Функциональный",
        ...(i === 0
          ? {
              assignee: "Анна Волкова",
              estimate: "5 мин",
              references: ["PAY-337"],
              automationType: "UI",
              automationStatus: "automated"
            }
          : {})
      }
    }
  };
});
const payment = manual[0];
const catalog = [
  ...manual,
  ...targets.map((target) => ({
    ...target,
    linkedCases: manual
      .filter((item) => item.testCase.automationIds?.includes(target.id))
      .map(({ id, name, testCase }) => ({ id, name, workflowStatus: testCase.workflowStatus }))
  }))
];
const folders = new Map();
for (const item of catalog) {
  const path = item.testCase.caseProperties?.section ?? "";
  const parts = path.split("/");
  for (let i = 1; i <= parts.length; i++) {
    const parent = parts.slice(0, i).join("/");
    folders.set(parent, (folders.get(parent) ?? 0) + 1);
  }
}
const snapshot = {
  name: payment.name,
  automationIds: payment.testCase.automationIds,
  precondition: specification.precondition,
  manualSteps,
  expectedResult: specification.expectedResult,
  caseProperties: payment.testCase.caseProperties,
  tags: payment.testCase.tags
};
const previous = {
  ...snapshot,
  precondition: "У покупателя есть сохранённая карта.",
  manualSteps: manualSteps.map((step, i) =>
    i === 1
      ? { ...step, expected: "Корзина сохранилась." }
      : i === 3
        ? { ...step, expected: "На экране появился номер заказа." }
        : step
  ),
  expectedResult: "Заказ отмечен как оплаченный.",
  caseProperties: { ...snapshot.caseProperties, priority: "high", estimate: "3 мин" },
  tags: ["checkout"]
};
const revisions = [
  {
    id: "revision-3",
    action: "edited",
    actorId: "Анна Волкова",
    createdAt: payment.testCase.updatedAt,
    snapshot
  },
  {
    id: "revision-2",
    action: "edited",
    actorId: "Илья Серов",
    createdAt: "2026-06-02T13:15:00Z",
    snapshot: previous
  },
  {
    id: "revision-1",
    action: "created",
    actorId: "Анна Волкова",
    createdAt: "2026-06-01T10:00:00Z",
    snapshot: { name: payment.name }
  }
];
const milestones = [
  ["Релиз 4.8 · Оплата", "Регрессия оформления заказа и подтверждения платежа.", "2026-06-12"],
  ["Мобильное приложение 3.2", "Проверки на Android и iOS перед публикацией.", "2026-06-19"],
  ["Летняя витрина", "Поиск, цены и специальные предложения.", "2026-06-24"],
  ["Релиз 4.7 · Возвраты", "Возвраты и сверка статусов заказов.", "2026-05-29"]
].map(([name, description, dueDate], i) => ({
  id: "milestone-" + i,
  projectId,
  name,
  description,
  dueDate,
  status: i === 3 ? "closed" : "open"
}));
const plans = [
  ["Критический путь покупки", { testCaseIds: manual.slice(0, 9).map((item) => item.id) }],
  ["Банковские карты", { thql: 'folder = "Оплата/Банковские карты"' }],
  ["Мобильное приложение", { tags: ["mobile"] }],
  ["Корзина и каталог", { thql: 'folder = "Корзина" or folder = "Каталог"' }],
  [
    "Возвраты",
    {
      testCaseIds: manual
        .filter((item) => item.testCase.caseProperties.section === "Заказы/Возвраты")
        .map((item) => item.id)
    }
  ]
].map(([name, selector], i) => ({
  id: "plan-" + i,
  projectId,
  name,
  selector,
  status: "active",
  updatedAt: "2026-06-02T09:00:00Z"
}));
const verdicts = { p: "passed", f: "failed", b: "blocked", s: "skipped", u: "untested" };
const runs = [
  ["Регрессия перед релизом 4.8", 0, 0, "fpppbpuuu"],
  ["Оплата картой · Chrome", 0, 1, "ppuu"],
  ["Android · Проверка сборки 812", 1, 2, "pbu"],
  ["iOS · Проверка сборки 810", 1, 2, "ppu"],
  ["Новая витрина · Проверка цен", 2, 3, "ppspu"],
  ["Базовый сценарий заказа", 0, 0, "ppppppppp"],
  ["Возврат средств · Итоговая проверка", 3, 4, "ppp"]
].map(([name, milestoneIndex, planIndex, marks], i) => {
  const plan = plans[planIndex];
  const selected = manual.filter(
    (item) =>
      plan.selector.testCaseIds?.includes(item.id) ||
      plan.selector.tags?.some((tag) => item.testCase.tags.includes(tag)) ||
      (planIndex === 1 && item.testCase.caseProperties.section === "Оплата/Банковские карты") ||
      (planIndex === 3 && /^(Корзина|Каталог)/.test(item.testCase.caseProperties.section))
  );
  return {
    id: "run-" + (48 - i),
    name,
    projectId,
    status: i >= 5 ? "closed" : "open",
    createdAt: new Date(Date.parse("2026-06-03T08:00:00Z") - i * 86400000).toISOString(),
    milestoneId: milestones[milestoneIndex].id,
    testPlanId: plan.id,
    cases: selected.map(({ id, name, automation, testCase }, index) => ({
      id,
      name,
      result: verdicts[marks[index]] ?? "untested",
      ...(automation ? { automationId: automation.id, automationIds: testCase.automationIds } : {}),
      ...(marks[index] === "f"
        ? { comment: "После подтверждения оплаты нет ссылки на чек. Дефект PAY-337." }
        : {})
    }))
  };
});

export function createTmsFixtureResponse(pathname, search, screen, paged) {
  if (
    ![
      "test-cases",
      "test-case-editor",
      "test-runs",
      "test-run",
      "test-plans",
      "milestones"
    ].includes(screen) &&
    !screen.startsWith("selected-test-case")
  )
    return;
  if (pathname === caseBase) {
    const params = new URLSearchParams(search);
    const cases = params.get("view") === "automation-targets" ? targets : catalog;
    return paged(
      "test-case-list",
      cases,
      {
        projectId,
        canWrite: true,
        ...(params.get("includeFolders") === "true"
          ? {
              folders: Array.from(folders, ([path, count]) => ({ path, count })).sort((a, b) =>
                a.path.localeCompare(b.path, "ru")
              )
            }
          : {})
      },
      search
    );
  }
  if (pathname.startsWith(caseBase + "/")) {
    const id = decodeURIComponent(pathname.slice(caseBase.length + 1));
    return catalog.find((item) => item.id === id);
  }
  const base = projectBase + "/test-cases/" + payment.id + "/revisions";
  if (pathname === base) return { items: revisions.map(({ snapshot, ...meta }) => meta) };
  if (pathname.startsWith(base + "/"))
    return revisions.find((record) => record.id === pathname.slice(base.length + 1));
  if (pathname === projectBase + "/test-plans") return { items: plans, canWrite: true };
  if (pathname === projectBase + "/milestones") return { items: milestones, canWrite: true };
  if (pathname === projectBase + "/test-runs") return { items: runs, canWrite: true };
}
