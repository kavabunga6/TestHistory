import { useDashboardStorage } from "./useDashboardPreferences.js";
import { type ReactNode, useEffect } from "react";
import { ModalDialog } from "../ModalDialog.js";

export function DashboardDialogShell({
  children,
  className = "",
  describedBy,
  labelledBy,
  onClose
}: {
  children: ReactNode;
  className?: string;
  describedBy?: string;
  labelledBy: string;
  onClose: () => void;
}) {
  const { saving, saveError, registerDialog } = useDashboardStorage();
  useEffect(registerDialog, [registerDialog]);
  return (
    <ModalDialog
      className={("dashboard-reference-modal " + className).trim()}
      labelledBy={labelledBy}
      describedBy={describedBy}
      busy={saving}
      onClose={onClose}
      closeOnBackdrop
    >
      {saveError && (
        <div className="dashboard-sync-error" role="alert">
          {saveError}
        </div>
      )}
      <fieldset className="modal-dialog__form dashboard-reference-fields" disabled={saving}>
        {children}
      </fieldset>
    </ModalDialog>
  );
}
