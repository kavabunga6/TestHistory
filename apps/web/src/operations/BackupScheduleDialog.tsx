import { backupScheduleLimits, type BackupSchedule } from "@testhistory/contracts";
import { CalendarClock, Info } from "lucide-react";
import { useState } from "react";
import { ModalCloseButton, ModalDialog } from "../ModalDialog.js";
import { backupText } from "../i18n/backupText.js";
import { commonText } from "../i18n/commonText.js";
import {
  chooseFrequency,
  draftErrors,
  frequency,
  scheduleDraft,
  toSchedule,
  units,
  weekdays,
  zones,
  type ScheduleDraft
} from "./backupScheduleModel.js";
import { CronDetails } from "./BackupCron.js";
import { useCronPreview, type CronPreview } from "./useCronPreview.js";
import { operationsBase, useOperationAction } from "./operationsApi.js";
import "./BackupSchedule.css";

type Fields = {
  draft: ScheduleDraft;
  update: (changes: Partial<ScheduleDraft>) => void;
  errors: ReturnType<typeof draftErrors>;
};

function IntervalFields({ draft, update, errors }: Fields) {
  return (
    <div className="operations-controls backup-fields">
      <label>
        <span>{backupText.repeat}</span>
        <input
          type="number"
          name="interval"
          min={1}
          max={Math.floor(backupScheduleLimits.maxIntervalMinutes / draft.factor)}
          required
          value={draft.interval}
          aria-invalid={!!errors.interval}
          aria-describedby={errors.interval ? "interval-error" : undefined}
          onChange={(event) => update({ interval: event.currentTarget.value })}
        />
        {errors.interval && (
          <small id="interval-error" role="alert">
            {errors.interval}
          </small>
        )}
      </label>
      <label>
        <span>{backupText.unit}</span>
        <select
          className="th-select"
          name="unit"
          value={draft.factor}
          onChange={(event) => update({ factor: Number(event.currentTarget.value) })}
        >
          {units.map((unit) => (
            <option key={unit.factor} value={unit.factor}>
              {unit.label}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

function CalendarFields({ draft, update, errors, preview }: Fields & { preview: CronPreview }) {
  const cron = draft.kind === "cron";
  const [available] = useState(() => zones(draft.timeZone));
  return (
    <>
      <div className="operations-controls backup-fields">
        {cron ? (
          <label>
            <span>{backupText.expression}</span>
            <input
              type="text"
              name="expression"
              className="backup-expression"
              dir="ltr"
              spellCheck={false}
              autoComplete="off"
              autoCapitalize="off"
              required
              value={draft.expression ?? ""}
              aria-invalid={!!preview.expressionError}
              aria-describedby={
                preview.expressionError ? "backup-cron-error backup-cron-hint" : "backup-cron-hint"
              }
              onChange={(event) => update({ expression: event.currentTarget.value })}
            />
          </label>
        ) : (
          <label>
            <span>{backupText.time}</span>
            <input
              type="time"
              name="time"
              value={draft.time}
              required
              aria-invalid={!!errors.time}
              aria-describedby={errors.time ? "time-error" : undefined}
              onChange={(event) => update({ time: event.currentTarget.value })}
            />
            {errors.time && (
              <small id="time-error" role="alert">
                {errors.time}
              </small>
            )}
          </label>
        )}
        <label>
          <span>{backupText.zone}</span>
          <select
            className="th-select"
            name="timeZone"
            value={draft.timeZone}
            title={draft.timeZone}
            aria-invalid={!!preview.zoneError}
            aria-describedby={preview.zoneError ? "backup-zone-error" : undefined}
            onChange={(event) => update({ timeZone: event.currentTarget.value })}
          >
            {available.map((zone) => (
              <option key={zone} value={zone}>
                {zone}
              </option>
            ))}
          </select>
        </label>
      </div>
      {cron && <CronDetails preview={preview} timeZone={draft.timeZone} />}
      {draft.kind === "weekly" && (
        <fieldset className="backup-week">
          <legend>{backupText.weekday}</legend>
          <div>
            {weekdays.map((day) => (
              <label key={day.number} title={day.name}>
                <input
                  name="weekday"
                  type="radio"
                  value={day.number}
                  aria-label={day.name}
                  checked={draft.weekday === day.number}
                  onChange={() => update({ weekday: day.number })}
                />
                <span>{day.short}</span>
              </label>
            ))}
          </div>
        </fieldset>
      )}
    </>
  );
}

export function BackupScheduleDialog({
  schedule,
  onClose,
  onSaved
}: {
  schedule: BackupSchedule;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [initial] = useState(() => scheduleDraft(schedule));
  const [draft, setDraft] = useState(initial);
  const { busy, error, submit, clear } = useOperationAction();
  const update = (changes: Partial<ScheduleDraft>) => {
    clear();
    setDraft((old) => ({ ...old, ...changes }));
  };
  const errors = draftErrors(draft);
  const manual = draft.kind === "manual";
  const valid = !Object.values(errors).some(Boolean);
  const updated = toSchedule(schedule, draft);
  const changed = JSON.stringify(updated) !== JSON.stringify(toSchedule(schedule, initial));
  const preview = useCronPreview(updated.timing);
  const canSave = changed && valid && preview.ready && !busy;
  return (
    <ModalDialog
      labelledBy="backup-dialog-title"
      className="operations-dialog backup-dialog"
      onClose={onClose}
      busy={busy}
    >
      <form
        className="modal-dialog__form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (canSave) void submit(operationsBase + "backups/schedule", updated, onSaved, "PUT");
        }}
      >
        <header>
          <h2 id="backup-dialog-title">
            <CalendarClock size={19} aria-hidden="true" />
            {backupText.title}
          </h2>
          <ModalCloseButton onClose={onClose} label={commonText.close} disabled={busy} />
        </header>
        <div className="modal-dialog__body">
          <fieldset className="backup-editor" disabled={busy}>
            <div className="operations-controls backup-fields">
              <label>
                <span>{backupText.frequency}</span>
                <select
                  className="th-select"
                  name="frequency"
                  value={draft.kind}
                  data-dialog-initial-focus
                  onChange={(event) =>
                    update(
                      chooseFrequency(draft, event.currentTarget.value as ScheduleDraft["kind"])
                    )
                  }
                >
                  {Object.entries(frequency).map(([id, label]) => (
                    <option value={id} key={id}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>{backupText.retentionDays}</span>
                <input
                  type="number"
                  name="retentionDays"
                  min={1}
                  max={backupScheduleLimits.maxRetentionDays}
                  placeholder={backupText.unlimited}
                  value={manual ? "" : draft.days}
                  disabled={manual}
                  aria-invalid={!!errors.days}
                  aria-describedby={errors.days ? "retention-error" : "backup-policy-note"}
                  onChange={(event) => update({ days: event.currentTarget.value })}
                />
                {errors.days && (
                  <small role="alert" id="retention-error">
                    {errors.days}
                  </small>
                )}
              </label>
            </div>
            {draft.kind === "interval" && (
              <IntervalFields draft={draft} update={update} errors={errors} />
            )}
            {(draft.kind === "daily" || draft.kind === "weekly" || draft.kind === "cron") && (
              <CalendarFields draft={draft} update={update} errors={errors} preview={preview} />
            )}
          </fieldset>
          <p className="backup-policy-note" id="backup-policy-note">
            <Info size={16} aria-hidden="true" />
            {manual ? backupText.manualHint : draft.days ? backupText.expires : backupText.keepAll}
          </p>
          {error && (
            <p role="alert" className="operations-alert">
              {error}
            </p>
          )}
        </div>
        <footer>
          <button type="button" className="management-action" onClick={onClose} disabled={busy}>
            {commonText.cancel}
          </button>
          <button
            type="submit"
            className="management-action operations-primary"
            disabled={!canSave}
          >
            {commonText.save}
          </button>
        </footer>
      </form>
    </ModalDialog>
  );
}
