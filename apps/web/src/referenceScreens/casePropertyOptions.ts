import type { CaseProperties } from "../m1WorkspaceTypes.js";

type Labels<K extends keyof CaseProperties> = Record<Extract<CaseProperties[K], string>, string>;

export const templateLabels: Labels<"template"> = {
  steps: "Шаги с ожиданиями",
  checklist: "Чек-лист",
  text: "Текстовый сценарий"
};

export const priorityLabels: Labels<"priority"> = {
  low: "Низкий",
  medium: "Средний",
  high: "Высокий",
  critical: "Критический"
};

export const automationStatusLabels: Labels<"automationStatus"> = {
  evaluate: "На оценке",
  planned: "Запланирована",
  in_progress: "В работе",
  automated: "Автоматизирован",
  not_planned: "Не планируется"
};

export const casePropertyLabels = {
  section: "Раздел",
  template: "Шаблон",
  type: "Тип теста",
  priority: "Приоритет",
  assignee: "Исполнитель",
  estimate: "Оценка времени",
  references: "Ссылки и задачи",
  automationType: "Тип автоматизации",
  automationStatus: "Статус автоматизации"
} satisfies Record<keyof CaseProperties, string>;
