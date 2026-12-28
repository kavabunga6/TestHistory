import { uiExamples } from "./i18n/interfaceTerms.js";
import { commonText } from "./i18n/commonText.js";
import { workspaceText } from "./i18n/workspaceText.js";
import React, { useEffect, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { ModalDialog } from "./ModalDialog.js";

import type { TestResult } from "./m1Workspace.js";

export type ConfirmDeleteRequest = {
  body: string;
  confirmLabel: string;
  title: string;
  onConfirm: () => void;
};

export type QuarantineRequest = {
  result: TestResult;
};

export type QuarantineFormData = {
  creator: string;
  defectId: string;
  reason: string;
  taskId: string;
};

export function ConfirmDeleteDialog({
  onCancel,
  onConfirm,
  request
}: {
  onCancel: () => void;
  onConfirm: () => void;
  request?: ConfirmDeleteRequest | undefined;
}) {
  if (request === undefined) {
    return null;
  }

  return (
    <ModalDialog
      className="confirm-delete-dialog"
      labelledBy="confirm-delete-title"
      describedBy="confirm-delete-description"
      onClose={onCancel}
    >
      <header>
        <AlertTriangle aria-hidden="true" size={20} />
        <h2 id="confirm-delete-title">{request.title}</h2>
      </header>
      <div className="modal-dialog__body confirm-delete-dialog__body">
        <p id="confirm-delete-description">{request.body}</p>
      </div>
      <footer>
        <button className="confirm-delete-secondary" type="button" onClick={onCancel}>
          {commonText.cancel}
        </button>
        <button className="confirm-delete-danger" type="button" onClick={onConfirm}>
          {request.confirmLabel}
        </button>
      </footer>
    </ModalDialog>
  );
}

export function QuarantineDialog({
  onCancel,
  onConfirm,
  request
}: {
  onCancel: () => void;
  onConfirm: (data: QuarantineFormData) => void;
  request?: QuarantineRequest | undefined;
}) {
  const [reason, setReason] = useState("");
  const [creator, setCreator] = useState("");
  const [defectId, setDefectId] = useState("");
  const [taskId, setTaskId] = useState("");

  useEffect(() => {
    if (request !== undefined) {
      setReason("");
      setCreator(request.result.defectMute?.actor ?? "");
      setDefectId(request.result.defect ?? request.result.issues[0] ?? "");
      setTaskId(request.result.testKeys[0] ?? "");
    }
  }, [request]);

  if (request === undefined) {
    return null;
  }

  const submitQuarantine = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (reason.trim() === "") {
      return;
    }
    onConfirm({ creator, defectId, reason, taskId });
  };

  return (
    <ModalDialog
      className="quarantine-dialog"
      labelledBy="quarantine-dialog-title"
      describedBy="quarantine-dialog-result"
      onClose={onCancel}
    >
      <form className="modal-dialog__form" onSubmit={submitQuarantine}>
        <header>
          <AlertTriangle aria-hidden="true" size={20} />
          <span>
            <h2 id="quarantine-dialog-title">{workspaceText.quarantineResult}</h2>
            <small id="quarantine-dialog-result">{request.result.name}</small>
          </span>
        </header>

        <div className="modal-dialog__body quarantine-dialog__body">
          <label>
            <span>{commonText.reason}</span>
            <textarea
              required
              placeholder={workspaceText.exampleKnownPaymentIssuePending}
              rows={4}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
          </label>

          <div className="quarantine-dialog-grid">
            <label>
              <span>{workspaceText.createdBy}</span>
              <input
                placeholder={uiExamples.owner}
                value={creator}
                onChange={(event) => setCreator(event.target.value)}
              />
            </label>
            <label>
              <span>{workspaceText.defect}</span>
              <input
                placeholder={uiExamples.issue}
                value={defectId}
                onChange={(event) => setDefectId(event.target.value)}
              />
            </label>
            <label>
              <span>{commonText.issue}</span>
              <input
                placeholder={uiExamples.caseKey}
                value={taskId}
                onChange={(event) => setTaskId(event.target.value)}
              />
            </label>
          </div>
        </div>

        <footer>
          <button className="confirm-delete-secondary" type="button" onClick={onCancel}>
            {commonText.cancel}
          </button>
          <button
            className="confirm-delete-danger"
            disabled={reason.trim() === ""}
            title={reason.trim() === "" ? workspaceText.enterReasonQuarantine : undefined}
            type="submit"
          >
            {commonText.quarantineResult}
          </button>
        </footer>
      </form>
    </ModalDialog>
  );
}
