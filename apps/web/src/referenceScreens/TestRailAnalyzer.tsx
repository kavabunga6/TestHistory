import { useEffect, useRef, useState } from "react";
import { ClipboardList, Download, ChevronDown } from "lucide-react";
import type {
  TestRailConnection,
  TestRailProject,
  TestRailReport,
  TestRailJobStage as Stage
} from "@testhistory/contracts";
import { requestJson } from "../apiHttp.js";
import { toUserErrorMessage, UserFacingRequestError } from "../userFacingErrors.js";
import { Badge, PanelTitle } from "./ProjectSettingsReferenceCommon.js";
import { TestRailFields } from "./TestRailFields.js";
import { useTestRailActor, useTestRailMigrationLog } from "./TestRailMigrationLog.js";
import { TestRailDirectory } from "./TestRailDirectory.js";
import { jobStages, StageSelector, previewEstimates } from "./TestRailProjectImport.js";
import { JobPanel, TestRailEncryptionRequired, useTestRailJobs } from "./TestRailJobs.js";
import { TestRailArchive } from "./TestRailArchive.js";
import { downloadReport } from "./TestRailDownload.js";
import "./TestRailAnalyzer.css";

const labels: Record<string, string> = {
  suites: "Наборы",
  baselines: "Базовые версии",
  sections: "Разделы",
  cases: "Кейсы",
  deletedCases: "Удалённые кейсы",
  shared_steps: "Общие шаги",
  templates: "Шаблоны",
  case_types: "Типы кейсов",
  priorities: "Приоритеты",
  users: "Пользователи",
  milestones: "Майлстоуны",
  plans: "Планы",
  planEntries: "Группы прогонов",
  runs: "Все прогоны",
  standaloneRuns: "Вне планов",
  closedRuns: "Завершённые",
  configurationGroups: "Группы конфигураций",
  configurations: "Конфигурации",
  tests: "Проверки",
  results: "Записи результатов",
  repeatResults: "Повторные оценки",
  notes: "Записи без оценки",
  changes: "Изменения кейсов",
  attachments: "Вложения",
  attachmentBytes: "Объём в байтах"
};
const warnings: Record<string, string> = {
  largeRuns: "Прогоны свыше 10 000 проверок",
  missingCases: "Проверки без доступного кейса",
  orphanResults: "Записи без доступной проверки",
  unknownStatuses: "Записи с неизвестным статусом",
  typedFields: "Поля со специальным типом данных",
  customStatuses: "Пользовательские статусы",
  linkedSteps: "Кейсы с общими блоками шагов",
  longScenarios: "Сценарии длиннее 500 шагов",
  manyFields: "Кейсы с более чем 100 полями",
  largeGroups: "Группы с более чем 200 конфигурациями",
  largeResultFiles: "Файлы проверок больше 2 МиБ",
  largeCaseFiles: "Файлы кейсов больше 5 МиБ",
  nestedMilestones: "Вложенные майлстоуны"
};
function Report({ report }: { report: TestRailReport }) {
  const partial = report.status === "partial";
  return (
    <section className="rail-report" aria-label="Отчёт TestRail">
      <div className="rail-row">
        <strong>{report.project.name}</strong>
        <Badge tone={partial ? "amber" : "green"}>
          {partial ? "Частичный отчёт" : "Проверка завершена"}
        </Badge>
        <button
          className="project-settings__button"
          type="button"
          onClick={() => downloadReport("testrail-" + report.project.id, report)}
        >
          <Download size={16} />
          Скачать JSON
        </button>
      </div>
      {partial && (
        <div role="status">
          Данные неполные. Числа отражают только полученные записи.
          <ul>
            {report.issues.map((i) => (
              <li key={i.endpoint + i.reason}>
                {i.endpoint} · {i.reason} × {i.count}
              </li>
            ))}
          </ul>
        </div>
      )}
      <dl>
        {Object.entries(labels).map(
          ([key, label]) =>
            report.counts[key] !== undefined && (
              <div key={key}>
                <dt>{label}</dt>
                <dd>{report.counts[key].toLocaleString("ru-RU")}</dd>
              </div>
            )
        )}
      </dl>
      <p>
        Запросы к TestRail ({report.requests}).{" "}
        {report.detailed
          ? "Проверены доступные метаданные файлов, без скачивания содержимого."
          : "История правок и вложения исключены из проверки."}
      </p>
      {Object.keys(report.findings).length > 0 && (
        <div>
          <strong>Требуют проверки перед переносом</strong>
          <ul>
            {Object.entries(report.findings).map(([key, value]) => (
              <li key={key}>
                {warnings[key] ?? key} ({value})
              </li>
            ))}
          </ul>
        </div>
      )}
      {!!report.statuses.length && (
        <details>
          <summary>Статусы и число оценок ({report.statuses.length})</summary>
          <ul>
            {report.statuses.map((s) => (
              <li key={s.id}>
                {s.name} ({s.results})
              </li>
            ))}
          </ul>
        </details>
      )}
      {!!report.fields.length && (
        <details>
          <summary>Поля проекта ({report.fields.length})</summary>
          <ul>
            {report.fields.map((f, i) => (
              <li key={i}>
                {f.scope === "case" ? "Кейс" : "Результат"} · {f.name} · тип {f.typeId}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
function railMessage(error: unknown, deployment: string, project: boolean) {
  if (error instanceof TestRailEncryptionRequired)
    return "На сервере TestHistory не настроено шифрование подключений. Попросите администратора задать TESTHISTORY_INTEGRATION_MASTER_KEY длиной не менее 32 случайных символов и повторите попытку.";
  if (error instanceof UserFacingRequestError) {
    if (project && error.status === 500)
      return "Не удалось обработать пакет в TestHistory. Проверьте журнал API и доступность хранилища.";
    if (project && error.status === 409)
      return "Проверьте, что выбрана та же установка TestRail и нет другого запущенного задания.";
    if (project && error.status === 413)
      return "Проект превышает лимит памяти предпросмотра. Выберите меньше разделов.";
    if (error.status === 422) return "Проверьте логин, ключ API и права чтения в TestRail.";
    if (error.status === 400)
      return deployment === "server"
        ? "Проверьте HTTPS-адрес и разрешение хоста в TESTHISTORY_OUTBOUND_HOST_ALLOWLIST."
        : "Укажите HTTPS-адрес проекта на testrail.io, testrail.com или testrail.net без параметров.";
    if (error.status === 409) return "Другая операция уже выполняется. Дождитесь её завершения.";
    if (error.status === 429)
      return "TestRail ограничил частоту запросов. Повторите проверку позже.";
    if (error.status === 502)
      return "Нет ответа от API TestRail. Проверьте адрес, сертификат и доступ к API.";
  }
  return toUserErrorMessage(error, "Не удалось проверить источник.");
}

export function TestRailAnalyzer({ projectId }: { projectId: string }) {
  const actor = useTestRailActor();
  return <TestRailPanel key={JSON.stringify([projectId, actor])} projectId={projectId} />;
}

type Operation = "analyze" | "preview" | "apply" | "pause" | "resume";

function TestRailPanel({ projectId }: { projectId: string }) {
  const [open, setOpen] = useState(false);
  const [deployment, setDeployment] = useState<TestRailConnection["deployment"]>("cloud");
  const [projects, setProjects] = useState<TestRailProject[]>();
  const [report, setReport] = useState<TestRailReport>();
  const [stages, setStages] = useState<Stage[]>(jobStages);
  const [selectedProjectId, setSelectedProjectId] = useState<number>();
  const [baseUrl, setBaseUrl] = useState<string>();
  const [operation, setOperation] = useState<Operation>();
  const [error, setError] = useState("");
  const endpoint = "/api/v1/projects/" + encodeURIComponent(projectId) + "/integrations/testrail/";
  const jobs = useTestRailJobs(endpoint + "jobs");
  const { job } = jobs;
  const running = job?.status === "running";
  const importing = running && job.mode === "apply";
  const loading = operation !== undefined || running;
  const controller = useRef<AbortController | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const legacyLog = useTestRailMigrationLog(projectId, {
    busy: loading,
    baseUrl,
    deployment,
    sourceProjectId: selectedProjectId,
    onRetry: (items) => {
      clearResults();
      setStages(items);
      formRef.current?.querySelector(".rail-stages")?.scrollIntoView({ block: "center" });
    }
  });
  function clearResults() {
    setReport(undefined);
    setError("");
    jobs.hide();
  }
  function reset() {
    setReport(undefined);
    setError("");
    setProjects(undefined);
    setBaseUrl(undefined);
    setStages(jobStages);
    setSelectedProjectId(undefined);
  }
  function stopAnalysis() {
    if (operation !== "analyze") return;
    controller.current?.abort();
    controller.current = null;
    setOperation(undefined);
  }
  useEffect(() => () => controller.current?.abort(), []);

  function fromJob(action: "pause" | "resume" | "preview" | "apply", chosen = job?.stages) {
    if (!job || !chosen) return;
    const form = formRef.current;
    const needsForm = action !== "pause" && (action !== "resume" || job.needsConnection);
    if (needsForm && (!form || deployment !== job.deployment || !form.reportValidity())) {
      if (!form || deployment !== job.deployment) {
        reset();
        setDeployment(job.deployment);
        setOpen(true);
      }
      setError(
        "Введите адрес той же установки TestRail, логин и ключ API, затем повторите действие для проекта #" +
          job.sourceProjectId +
          "."
      );
      requestAnimationFrame(() =>
        formRef.current?.querySelector<HTMLInputElement>("input[name=baseUrl]")?.focus()
      );
      return;
    }
    void submit(form, action, chosen, true);
  }

  async function submit(
    form: HTMLFormElement | null,
    action: Operation = "analyze",
    chosen: Stage[] = stages,
    fromPrevious = false
  ) {
    if (
      controller.current ||
      (running && action !== "pause") ||
      (action !== "analyze" && !chosen.length)
    )
      return;
    const data = form ? new FormData(form) : new FormData();
    const sourceProjectId =
      fromPrevious && job ? job.sourceProjectId : Number(data.get("sourceProjectId"));
    const connection = {
      deployment,
      baseUrl: data.get("baseUrl"),
      email: data.get("email"),
      apiKey: data.get("apiKey")
    };
    const request = new AbortController();
    controller.current = request;
    setOperation(action);
    setError("");
    setReport(undefined);
    try {
      if (action === "pause" || action === "resume") {
        const sendKey = action === "resume" && job?.needsConnection;
        await jobs.change(action, sendKey ? connection : {}, request.signal);
        return;
      }
      if (action !== "analyze") {
        const estimates = fromPrevious && job ? previewEstimates(job) : undefined;
        const body = {
          ...connection,
          sourceProjectId,
          mode: action,
          stages: chosen,
          previousJobId: fromPrevious ? job?.id : undefined,
          estimates:
            estimates &&
            Object.fromEntries(
              chosen.filter((k) => estimates[k] !== undefined).map((k) => [k, estimates[k]])
            )
        };
        if (fromPrevious && projects?.some((item) => item.id === sourceProjectId)) {
          setSelectedProjectId(sourceProjectId);
          setStages(chosen);
        }
        await jobs.change("start", body, request.signal);
        return;
      }
      const result = await requestJson<
        { projects: TestRailProject[] } | { report: TestRailReport }
      >(endpoint + "analyze", {
        method: "POST",
        headers: { "content-type": "application/json" },
        signal: request.signal,
        body: JSON.stringify({
          ...connection,
          ...(projects?.length ? { sourceProjectId, detailed: data.has("detailed") } : {})
        })
      });
      if (request.signal.aborted) return;
      if ("report" in result) setReport(result.report);
      else {
        setProjects(result.projects);
        setBaseUrl(String(connection.baseUrl));
        setSelectedProjectId(result.projects[0]?.id);
      }
    } catch (error) {
      if (!request.signal.aborted) {
        const message = railMessage(error, deployment, action !== "analyze");
        if (action === "resume" && !form && !(error instanceof TestRailEncryptionRequired)) {
          setOpen(true);
          if (job) setDeployment(job.deployment);
        }
        setError(message);
      }
    } finally {
      if (controller.current === request) {
        controller.current = null;
        setOperation(undefined);
      }
    }
  }
  return (
    <section className="project-settings__panel rail-panel">
      <div className="project-settings__panel-row">
        <PanelTitle title="Анализ и импорт TestRail" icon={<ClipboardList size={18} />} />
        <button
          type="button"
          className="project-settings__button"
          aria-expanded={open}
          onClick={() => {
            stopAnalysis();
            reset();
            setOpen(!open);
          }}
        >
          {open ? "Закрыть" : "Подключить TestRail"}
        </button>
      </div>
      {open && (
        <form
          ref={formRef}
          className="rail-form"
          autoComplete="off"
          onSubmit={(e) => {
            e.preventDefault();
            void submit(e.currentTarget);
          }}
        >
          <p>
            Анализ и предпросмотр не меняют данные проекта. Вложения кейсов скачиваются для
            сравнения. При постоянном хранении сервер сохраняет прогресс и журнал, а ключ API хранит
            в зашифрованном виде до завершения задания. После перезапуска сервера активные задания
            продолжатся автоматически, приостановленные останутся на паузе.
          </p>
          <fieldset
            disabled={loading}
            onChange={() => {
              if (projects && job?.status !== "paused" && job?.status !== "failed") jobs.hide();
              reset();
            }}
            className="rail-connection"
          >
            <legend>Подключение к TestRail</legend>
            <label>
              Размещение
              <span className="rail-select">
                <select
                  value={deployment}
                  onChange={(e) => setDeployment(e.target.value === "server" ? "server" : "cloud")}
                >
                  <option value="cloud">Cloud</option>
                  <option value="server">Server</option>
                </select>
                <ChevronDown size={16} aria-hidden="true" />
              </span>
            </label>
            <label>
              Адрес TestRail
              <input
                name="baseUrl"
                key={deployment}
                type="url"
                required
                maxLength={2048}
                pattern="https://.+"
                placeholder={
                  deployment === "cloud"
                    ? "https://team.testrail.io"
                    : "https://qa.example.org/testrail"
                }
              />
            </label>
            <label>
              Электронная почта или логин
              <input name="email" required maxLength={320} autoComplete="off" spellCheck={false} />
            </label>
            <label>
              Ключ API
              <input
                name="apiKey"
                key={deployment}
                type="password"
                autoComplete="new-password"
                maxLength={2048}
                required
              />
            </label>
          </fieldset>
          {deployment === "server" && (
            <p>
              Для Server разрешите хост в переменной TESTHISTORY_OUTBOUND_HOST_ALLOWLIST на сервере
              TestHistory. Укажите адрес установки без index.php.
            </p>
          )}
          {projects?.length === 0 && (
            <p role="status">У этой учётной записи нет доступных проектов.</p>
          )}
          {!!projects?.length && (
            <div className="rail-source" onChange={clearResults}>
              <fieldset disabled={loading} className="rail-connection">
                <legend>Проект и состав переноса</legend>
                <label>
                  Проект TestRail
                  <span className="rail-select">
                    <select
                      name="sourceProjectId"
                      value={selectedProjectId}
                      onChange={(event) => setSelectedProjectId(Number(event.target.value))}
                    >
                      {projects.map((p) => (
                        <option key={p.id} value={p.id}>
                          #{p.id} · {p.name}
                          {p.completed ? " · Завершён" : ""}
                        </option>
                      ))}
                    </select>
                    <ChevronDown size={16} aria-hidden="true" />
                  </span>
                </label>
              </fieldset>
              <StageSelector
                stages={stages}
                disabled={loading}
                onSelect={(items) => {
                  clearResults();
                  setStages(items);
                }}
              />
              <label className="rail-check">
                <input name="detailed" type="checkbox" disabled={loading} />
                Проверить также историю правок и вложения при анализе. Это займёт больше времени.
              </label>
            </div>
          )}
          {error && <div role="alert">{error}</div>}
          <div className="rail-row">
            <button
              type="submit"
              className={
                projects?.length
                  ? "project-settings__button"
                  : "project-settings__button project-settings__button--primary"
              }
              disabled={loading}
            >
              {projects?.length ? "Анализировать" : "Получить проекты"}
            </button>
            {!!projects?.length && (
              <button
                type="button"
                className="project-settings__button project-settings__button--primary"
                disabled={loading || jobs.reading || !stages.length}
                onClick={(event) => {
                  const form = event.currentTarget.form;
                  if (form?.reportValidity()) void submit(form, "preview");
                }}
              >
                Предпросмотр импорта
              </button>
            )}
            {operation === "analyze" && (
              <>
                <button type="button" className="project-settings__button" onClick={stopAnalysis}>
                  Остановить
                </button>
                <span role="status">
                  {projects?.length ? "Анализируем проект…" : "Проверяем доступ…"}
                </span>
              </>
            )}
            {operation && operation !== "analyze" && <span role="status">Обновляем задание…</span>}
          </div>
          {report && <Report report={report} />}
        </form>
      )}
      {!open && error && (
        <div className="rail-form">
          <div role="alert">{error}</div>
        </div>
      )}
      <JobPanel
        jobs={jobs}
        busy={operation !== undefined}
        onPause={() => fromJob("pause")}
        onResume={() => fromJob("resume")}
        onApply={() => fromJob("apply")}
        onRetry={(items) => job && fromJob(job.mode, items)}
      />
      {legacyLog}
      {open && !(importing && job.stages.includes("extras")) && (
        <TestRailArchive endpoint={endpoint + "archive"} />
      )}

      {open && !(importing && job.stages.includes("details")) && (
        <TestRailDirectory projectId={projectId} />
      )}
      {open && !(importing && job.stages.includes("authoring")) && (
        <div className="rail-form rail-fields-directory">
          <TestRailFields projectId={projectId} />
        </div>
      )}
    </section>
  );
}
