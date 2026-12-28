import { backupText } from "../i18n/backupText.js";
import { commonText } from "../i18n/commonText.js";
import { previewRun } from "./backupScheduleModel.js";
import type { CronPreview } from "./useCronPreview.js";

const example = "0 3 * * 1-5";

export function CronDetails({ preview, timeZone }: { preview: CronPreview; timeZone: string }) {
  return (
    <div className="backup-cron-details">
      <p className="operations-note" id="backup-cron-hint">
        {backupText.cronFields}
        <span>
          {backupText.forExample} <code>{example}</code> {backupText.cronExample}
        </span>
      </p>
      <section className="backup-cron-preview" aria-labelledby="backup-cron-heading">
        <h3 id="backup-cron-heading">{backupText.upcoming}</h3>
        <div className="backup-cron-result" aria-live="polite">
          {preview.expressionError || preview.zoneError ? (
            <p
              className="backup-cron-failure"
              id={preview.zoneError ? "backup-zone-error" : "backup-cron-error"}
              role="alert"
            >
              {preview.expressionError || preview.zoneError}
            </p>
          ) : preview.failed ? (
            <div className="backup-cron-failure">
              <span>{backupText.previewFailed}</span>
              <button type="button" className="management-action" onClick={preview.retry}>
                {commonText.retry}
              </button>
            </div>
          ) : preview.runs ? (
            <ol>
              {preview.runs.map((instant) => {
                const run = previewRun(instant, timeZone);
                return (
                  <li key={instant}>
                    <time dateTime={instant}>
                      <strong className="typography-role-heading">{run.time}</strong>
                      <span>{run.date}</span>
                    </time>
                  </li>
                );
              })}
            </ol>
          ) : (
            <p className="operations-note">{backupText.checking}</p>
          )}
        </div>
      </section>
    </div>
  );
}
