import { jobStates, requestStages } from "./operationsLabels.js";
import type { ServerMetrics, VolumeStats } from "@testhistory/contracts";
import { useState } from "react";
import { Activity, Database, Timer, UploadCloud, TriangleAlert } from "lucide-react";
import { commonText } from "../i18n/commonText.js";
import { operationsText } from "../i18n/operationsText.js";
import { serverText } from "../i18n/serverText.js";
import { uiTerms } from "../i18n/interfaceTerms.js";
import { BackupPanel } from "./BackupPanel.js";
import { decimal, milliseconds, formatElapsed } from "./serverFormatters.js";
import { formatFileSize as bytes } from "../unitFormatters.js";
import { Fact, Facts, formatDate, ReadMessage, RefreshAction } from "./OperationsCommon.js";
import { operationsBase, useOperationsRead } from "./operationsApi.js";

import "./Server.css";

function Volume({ label, volume }: { label: string; volume: VolumeStats | null }) {
  const capacity = volume
    ? bytes(volume.availableBytes) + " / " + bytes(volume.totalBytes)
    : commonText.unspecified;
  return (
    <Fact
      label={label}
      note={
        volume &&
        volume.totalBytes > 0 && (
          <meter
            min={0}
            value={volume.availableBytes}
            max={volume.totalBytes}
            aria-label={label}
            aria-valuetext={capacity}
          />
        )
      }
    >
      {capacity}
    </Fact>
  );
}

const drivers = {
  file: serverText.file,
  memory: serverText.inMemory,
  postgres: serverText.postgres
};

function RequestTimes({ timings }: { timings: ServerMetrics["timings"] }) {
  return (
    <section className="operations-panel operations-server operations-timings">
      <div className="operations-row">
        <h2>
          <Timer size={19} />
          {serverText.timings}
        </h2>
      </div>
      <div className="operations-scroll">
        <table className="operations-table operations-summary-table">
          <thead>
            <tr>
              <th>{operationsText.stage}</th>
              <th>{serverText.total}</th>
              <th>{commonText.errors}</th>
              <th>{serverText.sample}</th>
              <th>{uiTerms.p95}</th>
            </tr>
          </thead>
          <tbody>
            {(Object.keys(timings) as (keyof typeof timings)[]).map((key) => {
              const row = timings[key];
              return (
                <tr key={key}>
                  <th className="typography-role-body" scope="row">
                    {requestStages[key]}
                  </th>
                  <td data-label={serverText.total}>{row.count}</td>
                  <td
                    data-label={commonText.errors}
                    className={row.errors > 0 ? "operations-error-value" : undefined}
                  >
                    {row.errors}
                  </td>
                  <td data-label={serverText.sample}>{row.sampleSize}</td>
                  <td data-label={uiTerms.p95}>
                    {row.sampleSize ? milliseconds(row.p95Ms) : commonText.unspecified}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function ServerPanel() {
  const [editing, setEditing] = useState(false);
  const { data, loading, error, refresh } = useOperationsRead<ServerMetrics>(
    operationsBase + "metrics",
    5000,
    editing
  );
  if (!data) return <ReadMessage error={error} refresh={refresh} />;
  const { runtime: r, uploads: u, persistence: p } = data;
  return (
    <>
      <section className="operations-panel operations-server operations-runtime">
        <div className="operations-row">
          <h2>
            <Activity size={19} />
            {serverText.runtime}
          </h2>
          <span className="operations-note">
            {operationsText.updated} {formatDate(data.sampledAt)}
          </span>
          <RefreshAction loading={loading} refresh={refresh} />
        </div>
        <Facts>
          <Fact label={serverText.cpu} note={serverText.oneCore}>
            {decimal.format(r.cpuPercent)}%
          </Fact>
          <Fact label={serverText.memory}>{bytes(r.rssBytes)}</Fact>
          <Fact label={serverText.heap}>{bytes(r.heapBytes)}</Fact>
          <Fact
            label={serverText.external}
            note={serverText.buffers + " " + bytes(r.arrayBuffersBytes)}
          >
            {bytes(r.externalBytes)}
          </Fact>
          <Fact label={serverText.lag}>{milliseconds(r.lagP95Ms)}</Fact>
          <Fact label={serverText.uptime}>{formatElapsed(r.uptimeSeconds)}</Fact>
        </Facts>
      </section>
      <section className="operations-panel operations-server operations-disks">
        <div className="operations-row">
          <h2>
            <Database size={19} />
            {drivers[p.driver]}
          </h2>
          <span
            className={"operations-state is-" + (p.writable && p.migrated ? "completed" : "failed")}
          >
            {!p.migrated
              ? serverText.migrations
              : p.writable
                ? serverText.writable
                : serverText.unwritable}
          </span>
        </div>
        <Facts>
          <Volume label={serverText.disk} volume={p.storage} />
          <Volume label={serverText.spool} volume={p.spool} />
          {data.backupStorage && <Volume label={serverText.volume} volume={data.backupStorage} />}
          {p.snapshotBytes !== null && (
            <Fact label={serverText.snapshot}>{bytes(p.snapshotBytes)}</Fact>
          )}
        </Facts>
        {p.lastWriteFailureAt && (
          <p className="operations-alert">
            <strong>{serverText.lastFailure}</strong> {formatDate(p.lastWriteFailureAt)}
          </p>
        )}
        {p.multipartCleanup &&
          (p.multipartCleanup.retried > 0 || p.multipartCleanup.unconfirmed > 0) && (
            <div
              className={p.multipartCleanup.unconfirmed ? "operations-alert" : "operations-notice"}
              role="status"
            >
              {p.multipartCleanup.unconfirmed > 0 && <TriangleAlert aria-hidden="true" size={16} />}
              <span>
                <strong>{serverText.multipartCleanup}</strong>{" "}
                {serverText.multipartCounts(
                  p.multipartCleanup.retried,
                  p.multipartCleanup.unconfirmed
                )}
              </span>
              {p.multipartCleanup.unconfirmed > 0 && <span>{serverText.checkMultipart}</span>}
            </div>
          )}
      </section>
      <BackupPanel
        backup={data.backup}
        sampledAt={data.sampledAt}
        refresh={refresh}
        editing={editing}
        onEditing={setEditing}
      />
      <section className="operations-panel operations-server operations-queue">
        <div className="operations-row">
          <h2>
            <UploadCloud size={19} />
            {serverText.queue}
          </h2>
        </div>
        <Facts>
          <Fact label={serverText.open}>{u.open}</Fact>
          <Fact label={serverText.received}>{bytes(u.receivedBytes)}</Fact>
          <Fact label={serverText.ingress} note={serverText.peak + " " + bytes(u.inboundPeak)}>
            {bytes(u.inboundBytes)} / {bytes(u.inboundLimit)}
          </Fact>
          <Fact label={serverText.overloaded}>{u.inboundRefused}</Fact>
          <Fact label={jobStates.queued}>{u.queued}</Fact>
          <Fact label={serverText.processing}>{u.processing}</Fact>
          <Fact label={serverText.waiting}>{formatElapsed(u.oldestSeconds)}</Fact>
          <Fact label={serverText.active} note={serverText.peak + " " + u.peakJobs}>
            {u.jobs}
          </Fact>
          <Fact label={serverText.reserved} note={serverText.peak + " " + bytes(u.peakBytes)}>
            {bytes(u.bytes)}
          </Fact>
          <Fact label={serverText.refused}>{u.refused}</Fact>
          <Fact label={jobStates.partial}>{u.partial}</Fact>
          <Fact label={commonText.errors}>
            <span className={u.failed > 0 ? "operations-error-value" : undefined}>{u.failed}</span>
          </Fact>
        </Facts>
      </section>
      <RequestTimes timings={data.timings} />
    </>
  );
}
