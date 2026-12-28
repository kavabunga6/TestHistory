import { Activity, HardDrive, ListTree, Server } from "lucide-react";
import { ScreenTabs } from "../ScreenTabs.js";
import { commonText } from "../i18n/commonText.js";
import { operationsText } from "../i18n/operationsText.js";
import type { ProjectSelection } from "../projectSelection.js";
import { ManagementHeader } from "../referenceScreens/ManagementHeader.js";
import { EmptyPanel } from "./OperationsCommon.js";
import { JobsPanel } from "./JobsPanel.js";
import { ServerPanel } from "./ServerPanel.js";
import { StoragePanel } from "./StoragePanel.js";

type Props = {
  projectId?: string | undefined;
  projects?: ProjectSelection["projects"] | undefined;
  admin: boolean;
  tab?: "server" | "storage" | undefined;
};
const items = [
  { id: "jobs", label: operationsText.jobs, icon: Activity, href: "#operations" },
  { id: "server", label: operationsText.server, icon: Server, href: "#operations/server" },
  { id: "storage", label: operationsText.storage, icon: HardDrive, href: "#operations/storage" }
] as const;

export function OperationsScreen({ projectId, projects = [], admin, tab }: Props) {
  const restricted = tab && !admin;
  return (
    <section
      className="management-page management-layout operations-screen"
      aria-label={commonText.operations}
    >
      <ManagementHeader
        icon={ListTree}
        title={commonText.operations}
        description={
          admin && tab === "storage"
            ? operationsText.storageHint
            : admin && tab === "server"
              ? operationsText.serverHint
              : operationsText.jobsHint
        }
      />
      {admin && (
        <ScreenTabs
          className="operations-tabs"
          items={items}
          label={commonText.operations}
          activeId={tab ?? "jobs"}
        />
      )}
      {restricted ? (
        <div className="management-empty" role="alert">
          {operationsText.denied}
          <a className="management-action" href="#operations">
            {operationsText.jobs}
          </a>
        </div>
      ) : tab === "server" ? (
        <ServerPanel />
      ) : tab === "storage" ? (
        <StoragePanel key={projectId} projectId={projectId} projects={projects} />
      ) : projectId ? (
        <JobsPanel key={projectId} projectId={projectId} />
      ) : (
        <EmptyPanel>{operationsText.noProject}</EmptyPanel>
      )}
    </section>
  );
}
