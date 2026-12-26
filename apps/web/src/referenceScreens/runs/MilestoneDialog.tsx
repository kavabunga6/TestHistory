import { commonText } from "../../i18n/commonText.js";
import { runsText } from "../../i18n/runsText.js";
import { useState } from "react";
import { toUserErrorMessage } from "../../userFacingErrors.js";
import { RunDialog } from "./RunDialog.js";
import { saveMilestone, type Milestone } from "./runApi.js";

export function MilestoneDialog({
  projectId,
  value,
  onSaved,
  onClose
}: {
  projectId: string;
  value: Milestone | null;
  onSaved: (m: Milestone) => void;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const save = async (form: FormData) => {
    const name = String(form.get("name")).trim();
    if (!name) return setError(runsText.enterAMilestoneName);
    const date = String(form.get("date"));
    setBusy(true);
    try {
      const changed = await saveMilestone(
        projectId,
        {
          name,
          description: String(form.get("description")).trim(),
          ...(date ? { dueDate: date } : value?.dueDate ? { dueDate: null } : {}),
          ...(value ? { status: form.get("status") === "closed" ? "closed" : "open" } : {})
        },
        value?.id
      );
      onSaved(changed);
      onClose();
    } catch (e) {
      setError(toUserErrorMessage(e, runsText.cannotSaveMilestone));
      setBusy(false);
    }
  };
  return (
    <RunDialog
      busy={busy}
      title={value ? runsText.editMilestone : runsText.newMilestone}
      error={error}
      onClose={onClose}
      onSubmit={(e) => void save(new FormData(e.currentTarget))}
      actions={
        <button type="submit" className="runs-primary" disabled={busy}>
          {commonText.save}
        </button>
      }
    >
      <label>
        {commonText.title}
        <input
          name="name"
          required
          maxLength={200}
          defaultValue={value?.name ?? ""}
          placeholder={runsText.release24}
        />
      </label>
      <div className="runs-pair">
        <label>
          {runsText.dueDate}
          <input type="date" name="date" defaultValue={value?.dueDate ?? ""} />
        </label>
        {value && (
          <label>
            {commonText.status}
            <select name="status" defaultValue={value.status}>
              <option value="open">{commonText.inProgress}</option>
              <option value="closed">{commonText.completed}</option>
            </select>
          </label>
        )}
      </div>
      <label>
        {commonText.description}
        <textarea
          name="description"
          rows={4}
          maxLength={10000}
          defaultValue={value?.description ?? ""}
        />
      </label>
      {value && <p>{runsText.youCannotCreateNewTest}</p>}
    </RunDialog>
  );
}
