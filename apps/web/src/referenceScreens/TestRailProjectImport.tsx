import { useId } from "react";
import type {
  TestRailImportCounts,
  TestRailJobStage as JobStage,
  TestRailJob,
  TestRailExtrasReport,
  TestRailJobIssue
} from "@testhistory/contracts";
import { stageIssueGroups, StageStatus } from "./TestRailStageIssues.js";
import { Badge } from "./ProjectSettingsReferenceCommon.js";
import {
  CaseCounts,
  GroupedCounts,
  groups,
  hasChanges,
  stageNames,
  type ImportReport
} from "./TestRailAnalyzerImport.js";

export const jobStages: JobStage[] = ["cases", "authoring", "runs", "details", "extras"];
type Report = ImportReport | TestRailExtrasReport;

export function StageSelector({
  stages,
  disabled,
  onSelect
}: {
  stages: readonly JobStage[];
  disabled: boolean;
  onSelect: (items: JobStage[]) => void;
}) {
  const dependsOnCases =
    !stages.includes("cases") && (stages.includes("authoring") || stages.includes("runs"));
  const dependsOnRuns = stages.includes("details") && !stages.includes("runs");
  const all = stages.length === jobStages.length;
  return (
    <fieldset disabled={disabled} className="rail-stages">
      <legend>Данные для импорта</legend>
      <div className="rail-stage-heading">
        <strong>Данные для импорта</strong>
        <button
          type="button"
          className="rail-scope-toggle"
          onClick={() => onSelect(all ? [] : jobStages)}
        >
          {all ? "Снять выбор" : "Выбрать всё"}
        </button>
      </div>
      <div className="rail-stage-options">
        {jobStages.map((stage) => (
          <label key={stage} className="rail-check">
            <input
              name="stages"
              type="checkbox"
              value={stage}
              checked={stages.includes(stage)}
              onChange={(event) =>
                onSelect(
                  jobStages.filter((key) =>
                    key === stage ? event.target.checked : stages.includes(key)
                  )
                )
              }
            />
            <span>{stageNames[stage]}</span>
          </label>
        ))}
      </div>
      {!stages.length && <p role="alert">Выберите хотя бы один раздел для импорта.</p>}
      {dependsOnCases && (
        <p>
          Поля, шаблоны, общие шаги и прогоны смогут связаться только с уже перенесёнными кейсами
          этого проекта.
        </p>
      )}
      {dependsOnRuns && (
        <p>
          Вложения результатов будут добавлены только к ранее перенесённым прогонам и результатам
          этого проекта.
        </p>
      )}
      {stages.includes("details") && <p>Пользователи появятся в справочнике без права входа.</p>}
      {stages.includes("extras") && (
        <p>
          История правок и дополнительные файлы появятся в архиве TestRail. Для привязки данных
          выберите кейсы и прогоны или импортируйте их заранее.
        </p>
      )}
    </fieldset>
  );
}
type Reports = TestRailJob["reports"];
export type ProjectProgress = {
  mode: ImportReport["mode"];
  stage: JobStage;
  stages: readonly JobStage[];
  reports: Reports;
  batches?: number;
  estimates?: Partial<Record<JobStage, number>>;
};

// Cases and independent plans/runs are windowed. The authoring and details
// stages also process their catalogs once, even when their first window is empty.
export function projectUnits(report: Report) {
  const total = (item: TestRailImportCounts) => item.created + item.updated + item.unchanged;
  if ("sharedSteps" in report)
    return (
      report.processed + total(report.fields) + total(report.templates) + total(report.sharedSteps)
    );
  if ("milestones" in report)
    return report.processed + total(report.users) + total(report.milestones);
  return report.processed;
}

export function previewEstimates(progress: ProjectProgress) {
  if (progress.mode === "apply") return progress.estimates;
  const estimates: Partial<Record<JobStage, number>> = {};
  for (const key of progress.stages) {
    const report = progress.reports[key];
    if (report && report.nextOffset === undefined) estimates[key] = projectUnits(report);
  }
  return estimates;
}

function countText(progress: ProjectProgress, stage: JobStage) {
  const report = progress.reports[stage];
  const current = report ? projectUnits(report) : 0;
  const estimate = progress.estimates?.[stage];
  const n = current.toLocaleString("ru-RU");
  if (
    estimate &&
    (current === estimate || (current < estimate && (!report || report.nextOffset !== undefined)))
  )
    return n + " из " + estimate.toLocaleString("ru-RU");
  return report ? n : undefined;
}

export function projectStatus(progress: ProjectProgress) {
  const { stage, stages } = progress;
  const count = countText(progress, stage);
  return (
    "Этап " +
    (stages.indexOf(stage) + 1) +
    " из " +
    stages.length +
    " · " +
    stageNames[stage] +
    (count ? " · Обработано (" + count + ")" : "")
  );
}

function Totals({ reports, preview }: { reports: Reports; preview: boolean }) {
  const rows: [string, TestRailImportCounts][] = [];
  for (const key of jobStages) {
    const report = reports[key];
    if (!report) continue;
    if ("created" in report) rows.push(["Кейсы", report]);
    else
      for (const [name, counts] of Object.entries(groups(report)))
        rows.push([
          key === "authoring" && name === "Кейсы" ? "Связи кейсов с библиотекой и полями" : name,
          counts
        ]);
  }
  if (!rows.length) return null;
  const labels = {
    created: preview ? "Создать" : "Создано",
    updated: preview ? "Обновить" : "Обновлено",
    unchanged: "Без изменений"
  };
  return (
    <table className="rail-project-table" aria-label="Сводка по данным проекта">
      <thead>
        <tr>
          <th scope="col">Данные</th>
          {Object.values(labels).map((label) => (
            <th key={label} scope="col">
              {label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map(([name, counts]) => (
          <tr key={name}>
            <th scope="row">{name}</th>
            {(["created", "updated", "unchanged"] as const).map((key) => (
              <td key={key}>
                <span aria-hidden="true">{labels[key]}</span>
                {counts[key].toLocaleString("ru-RU")}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

type StageResult = { stage: JobStage; groups: ReturnType<typeof stageIssueGroups> };

function StageProgress({
  progress,
  results,
  loading,
  interrupted,
  onRetry
}: {
  progress: ProjectProgress;
  results: StageResult[];
  loading: boolean;
  interrupted: boolean;
  onRetry: (stages: JobStage[]) => void;
}) {
  const { stages, reports, mode } = progress;
  const listId = useId();
  const preview = mode === "preview";
  return (
    <ol className="rail-progress" aria-label="Ход переноса">
      {results.map(({ stage, groups }, index) => {
        const report = reports[stage];
        const count = countText(progress, stage);
        const pending = !report || report.nextOffset !== undefined;
        const problem = groups.length > 0;
        let state: string | undefined;
        if (pending && stage !== progress.stage) state = "Ожидает";
        else if (pending) state = interrupted ? "Остановлен" : "В работе";
        else if (!problem) state = preview ? "Проверено" : "Завершён";
        const retry = !preview && !loading && !interrupted && !pending && problem;
        return (
          <li key={stage}>
            <span id={listId + stage}>{stageNames[stage]}</span>
            <span className="rail-progress-count">
              {count ? "Обработано (" + count + ")" : "—"}
            </span>
            <StageStatus stage={stage} labelId={listId + stage} groups={groups} status={state} />
            {retry && (
              <button
                className="project-settings__button"
                type="button"
                title="Повторить этот и следующие выбранные этапы"
                onClick={() => onRetry(stages.slice(index))}
              >
                Повторить импорт
              </button>
            )}
          </li>
        );
      })}
    </ol>
  );
}

export function ProjectSummary({
  progress,
  journal = [],
  loading,
  interrupted,
  onApply,
  onRetry
}: {
  progress: ProjectProgress;
  loading: boolean;
  interrupted: boolean;
  journal?: TestRailJobIssue[];
  onApply: () => void;
  onRetry: (stages: JobStage[]) => void;
}) {
  const { reports, mode, stages } = progress;
  const { cases, details } = reports;
  const results = stages.map((stage) => ({
    stage,
    groups: stageIssueGroups(stage, reports[stage], journal, progress.batches)
  }));
  const preview = mode === "preview";
  const complete =
    stages.every((key) => reports[key] && reports[key]!.nextOffset === undefined) &&
    !interrupted &&
    !loading;
  const partial = results.some(({ groups }) => groups.length);
  const changes = Object.values(reports).some(hasChanges);
  const single = stages.length === 1 ? reports[stages[0]!] : undefined;
  return (
    <section className="rail-report" aria-label="Результаты импорта проекта">
      <div className="rail-row">
        <strong>{preview ? "Предпросмотр импорта проекта" : "Импорт проекта"}</strong>
        {!loading && (
          <span role="status">
            <Badge tone={partial || !complete ? "amber" : "green"}>
              {!complete ? "Прервано" : partial ? "Есть замечания" : "Готово"}
            </Badge>
          </span>
        )}
      </div>
      <StageProgress
        progress={progress}
        results={results}
        loading={loading}
        interrupted={interrupted}
        onRetry={onRetry}
      />
      {preview && complete && partial && (
        <div className="rail-row rail-preview-retry">
          <p>Повторная проверка охватит все выбранные разделы и связи между ними.</p>
          <button
            type="button"
            className="project-settings__button"
            onClick={() => onRetry(stages.slice())}
          >
            Повторить проверку
          </button>
        </div>
      )}
      {!preview && !loading && partial && !interrupted && (
        <p>
          Повтор начнётся с выбранного этапа и затронет следующие отмеченные разделы. Уже
          перенесённые записи не дублируются.
        </p>
      )}
      {single && !("suites" in single) ? (
        "created" in single ? (
          <CaseCounts report={single} />
        ) : (
          <GroupedCounts report={single} />
        )
      ) : (
        <Totals reports={reports} preview={preview} />
      )}
      {cases && !single && (
        <p>
          {preview ? "Папки к изменению" : "Изменено папок"} ({cases.folders ?? 0}). Вложения кейсов
          ({cases.files}).
        </p>
      )}
      {details && !single && (
        <p>
          {preview ? "Связать с майлстоунами" : "Связано с майлстоунами"} — планов{" "}
          {details.linkedPlans}, прогонов {details.linkedRuns}.
        </p>
      )}
      {interrupted && (
        <p>
          Остановлено на этапе «{stageNames[progress.stage]}». Показаны данные полученных пакетов.
        </p>
      )}
      {preview && complete && !partial && !changes && (
        <p>
          {stages.length === jobStages.length
            ? "Все данные проекта уже перенесены."
            : "Все выбранные данные уже перенесены."}
        </p>
      )}
      {preview && complete && changes && (
        <>
          <p>
            После подтверждения TestHistory повторно прочитает источник и перенесёт выбранные данные
            в текущий проект. Локальные правки сохранятся.
          </p>
          <div className="rail-row">
            <button
              type="button"
              className="project-settings__button project-settings__button--primary"
              onClick={onApply}
            >
              Импортировать проект
            </button>
          </div>
        </>
      )}
    </section>
  );
}
