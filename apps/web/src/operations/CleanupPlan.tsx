import {
  retentionLimits,
  type RetentionGroup,
  type RetentionPreview
} from "@testhistory/contracts";
import {
  Archive,
  ChevronDown,
  ClipboardList,
  Files,
  FileText,
  HardDrive,
  Image,
  Paperclip,
  ShieldCheck,
  Trash2,
  Video
} from "lucide-react";
import { useId, useState } from "react";
import { commonText } from "../i18n/commonText.js";
import { serverText } from "../i18n/serverText.js";
import { formatFileSize as bytes } from "../unitFormatters.js";
import { Fact, Facts, formatDate } from "./OperationsCommon.js";
import { attachmentTypesText, exclusionReasons } from "./operationsLabels.js";

const fileIcons = {
  image: Image,
  video: Video,
  text: FileText,
  archive: Archive,
  other: Paperclip
};

function FileGroup({ group, project }: { group: RetentionGroup; project: string }) {
  const [expanded, setExpanded] = useState(false);
  const reasons = useId();
  const { files, excluded, eligible, selected, storedBytes, selectedBytes, kind } = group;
  const protectedCount = files - eligible;
  const type = attachmentTypesText[kind];
  const Icon = fileIcons[kind];
  return (
    <>
      <tr className={expanded ? "is-expanded" : undefined}>
        <th scope="row" className="typography-role-body">
          <span className="operations-file-type typography-role-body">
            <Icon size={16} aria-hidden="true" />
            {type}
          </span>
        </th>
        <td className="operations-file-project">{project}</td>
        <td data-label={serverText.objects}>{files}</td>
        <td data-label={serverText.bytes}>{bytes(storedBytes)}</td>
        <td data-label={serverText.protected}>
          {protectedCount > 0 ? (
            <button
              type="button"
              className="operations-protected"
              aria-expanded={expanded}
              aria-controls={reasons}
              aria-label={serverText.protectionFor(protectedCount, type, project)}
              onClick={() => setExpanded(!expanded)}
            >
              {protectedCount}
              <ChevronDown size={14} aria-hidden="true" />
            </button>
          ) : (
            0
          )}
        </td>
        <td data-label={serverText.selected}>
          <strong>{selected}</strong>
        </td>
        <td data-label={serverText.space}>
          <strong>{bytes(selectedBytes)}</strong>
        </td>
      </tr>
      {protectedCount > 0 && (
        <tr id={reasons} hidden={!expanded} className="operations-exclusions">
          <td colSpan={7}>
            <ul>
              {(Object.keys(excluded) as (keyof typeof excluded)[])
                .filter((key) => excluded[key] > 0)
                .map((key) => (
                  <li key={key}>
                    {exclusionReasons[key]} <strong>({excluded[key]})</strong>
                  </li>
                ))}
            </ul>
          </td>
        </tr>
      )}
    </>
  );
}

export function CleanupPlan({
  plan,
  names,
  onConfirm,
  disabled
}: {
  plan: RetentionPreview;
  names: Map<string, string>;
  onConfirm: () => void;
  disabled: boolean;
}) {
  const files = plan.items.reduce((sum, group) => sum + group.files, 0);
  return (
    <section className="operations-panel operations-plan" aria-label={serverText.plan}>
      <div className="operations-row">
        <h2>
          <ClipboardList size={18} aria-hidden="true" />
          {serverText.plan}
        </h2>
        <time className="operations-note" dateTime={plan.asOf}>
          {formatDate(plan.asOf)}
        </time>
        <button
          type="button"
          className="management-action operations-danger"
          disabled={disabled}
          onClick={onConfirm}
        >
          <Trash2 size={16} aria-hidden="true" />
          {serverText.confirm}
        </button>
      </div>
      <Facts>
        <Fact label={serverText.allFiles} icon={Files}>
          {files}
        </Fact>
        <Fact label={serverText.protected} icon={ShieldCheck}>
          {files - plan.eligible}
        </Fact>
        <Fact label={serverText.selected} icon={Trash2}>
          {plan.selected}
        </Fact>
        <Fact label={serverText.space} icon={HardDrive}>
          {bytes(plan.selectedBytes)}
        </Fact>
      </Facts>
      <p className="operations-note operations-info">
        {plan.eligible > plan.selected && (
          <strong>{serverText.eligibleTotal(plan.eligible, bytes(plan.reclaimableBytes))} </strong>
        )}
        {serverText.planTime(retentionLimits.planMinutes, plan.limit)}
      </p>
      <div className="operations-scroll">
        <table className="operations-table operations-summary-table operations-storage">
          <thead>
            <tr>
              <th>{serverText.type}</th>
              <th>{commonText.project}</th>
              <th>{serverText.objects}</th>
              <th>{serverText.bytes}</th>
              <th>{serverText.protected}</th>
              <th>{serverText.selected}</th>
              <th>{serverText.space}</th>
            </tr>
          </thead>
          <tbody>
            {plan.items.map((group) => (
              <FileGroup
                key={JSON.stringify([group.projectId, group.kind])}
                group={group}
                project={names.get(group.projectId) ?? group.projectId}
              />
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
