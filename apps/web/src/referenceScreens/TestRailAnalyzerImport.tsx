import { useState } from "react";
import type {
  TestRailAuthoringImportReport as AuthoringReport,
  TestRailCaseImportReport as CaseReport,
  TestRailDetailsImportReport as DetailsReport,
  TestRailRunImportReport as RunReport,
  TestRailExtrasReport,
  TestRailImportCounts,
  TestRailJobStage,
  TestRailJobIssue
} from "@testhistory/contracts";

type GroupedReport = RunReport | DetailsReport | AuthoringReport;
export type ImportReport = CaseReport | GroupedReport;
export type ImportIssue = Omit<TestRailJobIssue, "stage" | "batch"> & {
  stage?: TestRailJobStage;
  batch?: number;
};

export const stageNames: Record<TestRailJobStage, string> = {
  cases: "Кейсы, папки, шаги и вложения",
  authoring: "Пользовательские поля, шаблоны и общие шаги",
  runs: "Планы, прогоны и история результатов",
  details: "Майлстоуны, пользователи и вложения результатов",
  extras:
    "Наборы, конфигурации, справочники, поля результатов, история правок и дополнительные вложения"
};

const caseCounts = {
  processed: "Проверено кейсов",
  created: "Создано",
  updated: "Обновлено",
  unchanged: "Без изменений",
  conflicts: "Конфликты",
  failed: "Ошибки",
  skipped: "Пропущено",
  files: "Вложения"
};
export function groups(
  report: GroupedReport | TestRailExtrasReport
): Record<string, TestRailImportCounts> {
  if ("suites" in report)
    return {
      Наборы: report.suites,
      "Базовые версии": report.baselines,
      Разделы: report.sections,
      "Группы прогонов": report.planEntries,
      Конфигурации: report.configurations,
      "Типы кейсов": report.caseTypes,
      Приоритеты: report.priorities,
      Статусы: report.statuses,
      "Поля результатов": report.resultFields,
      "Значения полей результатов": report.resultValues,
      "Свойства кейсов": report.caseMetadata,
      "Свойства прогонов": report.runMetadata,
      "История правок кейсов": report.changes,
      "Дополнительные вложения": report.files
    };
  if ("sharedSteps" in report)
    return {
      Поля: report.fields,
      Шаблоны: report.templates,
      "Общие шаги": report.sharedSteps,
      Кейсы: report.cases
    };
  return "milestones" in report
    ? {
        Майлстоуны: report.milestones,
        Пользователи: report.users,
        "Вложения результатов": report.files
      }
    : { "Тест-планы": report.plans, Прогоны: report.runs, "Записи результатов": report.results };
}
export const issues: Record<string, string> = {
  paused: "Задание приостановлено по запросу пользователя.",
  interrupted: "Задание прервано. Данные подключения для него не сохранены.",
  recovered: "Сервер автоматически продолжил задание с сохранённой позиции.",
  access_revoked: "Доступ к проекту изменился. Для продолжения проверьте права на импорт.",
  connection_unavailable:
    "Не удалось расшифровать или проверить сохранённые данные подключения к TestRail.",
  source_changed: "Состав проекта в TestRail изменился. Запустите новый предпросмотр.",
  invalid_history: "Не удалось разобрать историю изменений кейса.",
  invalid_suite: "Проверьте настройки набора в TestRail.",
  invalid_configuration: "Проверьте конфигурации в TestRail.",
  missing_suite: "Связанный набор не найден.",
  missing_configuration: "Связанная конфигурация не найдена.",
  "http-401": "Проверьте логин и ключ API в TestRail.",
  local_changes: "Есть локальные изменения.",
  invalid_case: "Проверьте поля кейса в TestRail.",
  invalid_field: "Проверьте настройки поля в TestRail.",
  catalog_changed: "Справочник изменился в ходе импорта. Повторите импорт с начала.",
  authoring_unavailable:
    "Эта версия TestRail или права доступа не позволяют прочитать справочники полей, шаблонов и общих шагов. Остальные данные обрабатываются отдельно.",
  invalid_field_value: "Проверьте значение поля в TestRail.",
  unsupported_field: "Тип поля не поддерживается.",
  invalid_template: "Проверьте шаблон в TestRail.",
  invalid_shared_step: "Проверьте общий шаг в TestRail.",
  missing_template: "Шаблон кейса не найден.",
  missing_field: "Поле кейса не найдено в справочнике.",
  missing_shared_step: "Общий шаг не найден.",
  scenario_changed: "Сценарий изменился. Сначала повторите импорт кейсов.",
  ambiguous_step: "Не удалось однозначно определить место общего шага в сценарии.",
  field_limit: "Превышено ограничение на количество полей.",
  unsupported_steps: "Общие шаги недоступны. Проверьте версию TestRail и права доступа.",
  invalid_section: "Не найден раздел кейса.",
  shared_step_unavailable: "Не удалось получить общий шаг.",
  save_failed: "Не удалось сохранить данные. Повторите импорт.",
  deleted: "Кейс удалён в TestRail.",
  duplicate: "Повторный ID в источнике.",
  project_mismatch: "Запись относится к другому проекту.",
  missing_case: "Кейс ещё не импортирован из этого проекта TestRail.",
  no_linked_cases: "Нет связанных кейсов для переноса.",
  source_removed: "В источнике отсутствуют ранее импортированные данные.",
  unsupported_status: "Для статуса TestRail нет соответствующей оценки.",
  custom_status: "Статус TestRail сохранён. Локальная оценка «Пропущен».",
  active_filter: "Эта версия TestRail Server не позволяет отдельно проверить открытые прогоны.",
  invalid_run: "Проверьте состав и данные прогона.",
  invalid_result: "Проверьте данные результата в TestRail.",
  invalid_plan: "Проверьте состав и данные тест-плана.",
  invalid_user: "Проверьте данные пользователя в TestRail.",
  invalid_milestone: "Проверьте данные и вложенность майлстоунов в TestRail.",
  missing_milestone: "Связанный майлстоун не найден.",
  missing_result: "Не удалось однозначно определить результат для вложения.",
  attachments_skipped: "Остальные вложения теста пропущены из-за ошибки загрузки одного из файлов.",
  unsupported_users:
    "Справочник пользователей недоступен. Проверьте версию TestRail и права доступа.",
  unsupported_attachments:
    "Вложения результатов недоступны. Проверьте версию TestRail и права доступа.",
  "attachment-conflict": "Вложение уже связано с другой записью.",
  import_limit: "Превышено ограничение объёма импорта.",
  "invalid-folder": "Проверьте названия и структуру разделов.",
  "folder-too-long": "Путь к папке длиннее 200 символов.",
  "invalid-step": "Проверьте заполнение шагов сценария.",
  "missing-shared-step": "Не удалось раскрыть общий шаг.",
  "scenario-too-long": "Сценарий превышает лимит шагов или длины текста.",
  "invalid-attachment": "Проверьте данные вложения.",
  "missing-attachment": "Вложение из шага отсутствует в списке файлов.",
  "attachment-size": "Размер вложения не совпадает с заявленным или превышает 5 МиБ.",
  "attachment-limit": "Допускается до 10 вложений, не более 5 МиБ на файл и 10 МиБ суммарно.",
  "request-limit": "Превышен лимит обращений к TestRail.",
  "row-limit": "Превышен лимит записей TestRail.",
  "oversized-page": "Ответ TestRail слишком большой.",
  "invalid-response": "Проверьте формат ответа TestRail.",
  "http-403": "Нет доступа к данным в TestRail.",
  "http-404": "Запись не найдена в TestRail.",
  "http-429": "TestRail ограничил частоту запросов. Повторите позже.",
  pagination: "Нарушена последовательность страниц TestRail.",
  deadline: "Истекло время обработки. Повторите позже.",
  timeout: "Истекло время ожидания ответа TestRail.",
  connection: "Проверьте подключение к API TestRail."
};

export function GroupedCounts({ report }: { report: GroupedReport }) {
  const preview = report.mode === "preview";
  const details = "milestones" in report;
  const authoring = "sharedSteps" in report;
  const counts: Record<string, number> = {
    ...(details
      ? {
          [preview ? "Привязать планов" : "Привязано планов"]: report.linkedPlans,
          [preview ? "Привязать прогонов" : "Привязано прогонов"]: report.linkedRuns,
          "Без связи": report.unlinked
        }
      : { "Кейсы без связи": report.missingCases }),
    Конфликты: report.conflicts,
    Ошибки: report.failed,
    Пропущено: report.skipped
  };
  return (
    <>
      <div className={authoring ? "rail-run-totals rail-authoring-totals" : "rail-run-totals"}>
        {Object.entries(groups(report)).map(([title, changes]) => (
          <div key={title}>
            <strong>{title}</strong>
            <dl aria-label={title}>
              <div>
                <dt>{preview ? "К созданию" : "Создано"}</dt>
                <dd>{changes.created.toLocaleString("ru-RU")}</dd>
              </div>
              <div>
                <dt>{preview ? "К обновлению" : "Обновлено"}</dt>
                <dd>{changes.updated.toLocaleString("ru-RU")}</dd>
              </div>
              <div>
                <dt>Без изменений</dt>
                <dd>{changes.unchanged.toLocaleString("ru-RU")}</dd>
              </div>
            </dl>
          </div>
        ))}
      </div>
      <dl className={details ? "rail-detail-issues" : "rail-run-issues"}>
        {Object.entries(counts).map(([label, count]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{count.toLocaleString("ru-RU")}</dd>
          </div>
        ))}
      </dl>
      {details && report.unlinked > 0 && (
        <p>
          Проверьте, все ли планы, прогоны и результаты перенесены из этого проекта TestRail.
          Повторите импорт после восстановления недостающих связей.
        </p>
      )}
      {!details && report.missingCases > 0 && (
        <p>
          {!authoring && "Проверки без связи с кейсом пропускаются. "}Импортируйте недостающие кейсы
          из этого же проекта TestRail и повторите перенос.
        </p>
      )}
    </>
  );
}

export function CaseCounts({ report }: { report: CaseReport }) {
  const preview = report.mode === "preview";
  const labels = preview
    ? { ...caseCounts, created: "К созданию", updated: "К обновлению" }
    : caseCounts;
  return (
    <dl>
      {(Object.keys(labels) as (keyof typeof caseCounts)[]).map((key) => (
        <div key={key}>
          <dt>{labels[key]}</dt>
          <dd>{report[key].toLocaleString("ru-RU")}</dd>
        </div>
      ))}
      <div>
        <dt>{preview ? "Папки к изменению" : "Изменено папок"}</dt>
        <dd>{(report.folders ?? 0).toLocaleString("ru-RU")}</dd>
      </div>
    </dl>
  );
}

function issueLabel({
  planId,
  runId,
  caseId,
  userId,
  milestoneId,
  testId,
  resultId,
  fieldId,
  templateId,
  sharedStepId,
  suiteId,
  sectionId,
  groupId
}: ImportIssue) {
  const parts = [];
  if (suiteId) parts.push("Набор #" + suiteId);
  if (sectionId) parts.push("Раздел #" + sectionId);
  if (groupId) parts.push("Конфигурации #" + groupId);
  if (fieldId) parts.push("Поле #" + fieldId);
  if (templateId) parts.push("Шаблон #" + templateId);
  if (sharedStepId) parts.push("Общий шаг #" + sharedStepId);
  if (userId) parts.push("Пользователь #" + userId);
  if (milestoneId) parts.push("Майлстоун #" + milestoneId);
  if (planId) parts.push("План #" + planId);
  if (runId) parts.push("Прогон #" + runId);
  if (caseId) parts.push("C" + caseId);
  if (testId) parts.push("T" + testId);
  if (resultId) parts.push("Результат #" + resultId);
  return parts.length ? <strong>{parts.join(" · ")} · </strong> : null;
}

export function issueMessage(reason: string, details: boolean) {
  if (details && reason === "attachment-size")
    return "Размер вложения не совпадает с заявленным или превышает 2 МиБ.";
  if (details && reason === "attachment-limit")
    return "Превышено ограничение на число или объём вложений результата.";
  return Object.hasOwn(issues, reason)
    ? issues[reason]
    : "Не удалось обработать данные. Проверьте доступ к TestRail и повторите попытку.";
}

const pageSize = 25;

export function IssueList({
  items,
  stage,
  toggleId
}: {
  items: ImportIssue[];
  stage?: TestRailJobStage;
  toggleId?: string;
}) {
  const [limit, setLimit] = useState(pageSize);
  if (!items.length) return null;
  return (
    <>
      <ul
        className="rail-issues"
        aria-labelledby={toggleId}
        aria-label={stage && !toggleId ? "Замечания · " + stageNames[stage] : undefined}
        tabIndex={items.length > 1 ? 0 : undefined}
      >
        {items.slice(0, limit).map((issue, i) => (
          <li key={i}>
            {issueLabel(issue)}
            {issueMessage(issue.reason, (stage ?? issue.stage) === "details")}
            <p>
              {!stage && issue.stage && <>{stageNames[issue.stage]} · </>}
              {issue.batch !== undefined && <>Пакет {issue.batch} · </>}
              <code>{issue.reason}</code>
            </p>
          </li>
        ))}
      </ul>
      {limit < items.length && (
        <button
          type="button"
          className={toggleId ? "rail-scope-toggle" : "project-settings__button"}
          onClick={() => setLimit((current) => current + pageSize)}
        >
          Показать ещё {Math.min(pageSize, items.length - limit)}
        </button>
      )}
    </>
  );
}

export function hasChanges(report: ImportReport | TestRailExtrasReport) {
  if ("created" in report) return report.created + report.updated + (report.folders ?? 0) > 0;
  if ("linkedPlans" in report && (report.linkedPlans || report.linkedRuns)) return true;
  return Object.values(groups(report)).some((group) => group.created > 0 || group.updated > 0);
}
