import { automationText } from "../i18n/automationText.js";
import { commonText } from "../i18n/commonText.js";
import { formatStatus } from "../resultStatus.js";
import { ArrowUpRight, Link2, Star } from "lucide-react";
import type { CaseAutomation } from "../m1WorkspaceTypes.js";
import type { OpenCase } from "./CaseSpecification.js";
import { StatusIcon } from "./LaunchesStatusIcon.js";
import "./CaseAutomationLinks.css";

export function CaseAutomationLinks({
  items,
  onOpenCase
}: {
  items: CaseAutomation[];
  onOpenCase: OpenCase | undefined;
}) {
  return (
    <section className="case-linked-automations">
      <h3>
        <Link2 aria-hidden="true" size={17} />
        {items.length === 1
          ? commonText.linkedAutomatedTest
          : automationText.linkedAutomatedTestsLabel + items.length + ")"}
      </h3>
      <div>
        {items.map((item, index) => {
          const archived = ["archived", "deprecated"].includes(item.workflowStatus);
          return (
            <button
              type="button"
              key={item.id}
              title={item.id}
              disabled={!onOpenCase || item.unavailable}
              onClick={() => onOpenCase?.(item.id, archived ? "archived" : undefined)}
            >
              <span className={"tc-detail-reference-status-mark " + item.lastStatus}>
                <StatusIcon status={item.lastStatus} />
              </span>
              <span>
                <strong>
                  {index === 0 && items.length > 1 && (
                    <Star
                      aria-label={automationText.primaryAutomatedTest}
                      size={14}
                      fill="currentColor"
                    />
                  )}
                  {item.name}
                </strong>
                <small>
                  {item.unavailable
                    ? automationText.automatedTestUnavailable
                    : item.totalResults
                      ? formatStatus(item.lastStatus) +
                        (" " + automationText.results + " ") +
                        item.totalResults
                      : commonText.noLaunches}
                  {archived ? " " + commonText.archivedSuffix : ""}
                  {item.name !== item.id && " · " + item.id}
                </small>
              </span>
              {!item.unavailable && <ArrowUpRight aria-hidden="true" size={16} />}
            </button>
          );
        })}
      </div>
    </section>
  );
}
