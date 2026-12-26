import { analyzerText } from "../i18n/analyzerText.js";
import { commonText } from "../i18n/commonText.js";
import { useEffect, useState } from "react";
import { getJson } from "../apiHttp.js";
import { toUserErrorMessage } from "../userFacingErrors.js";

type DirectoryEntry = {
  id: string;
  sourceProjectId: number;
  userId: number;
  name: string;
  active: boolean;
  email?: string;
};
const pageSize = 50;

function Users({ projectId }: { projectId: string }) {
  const [users, setUsers] = useState<DirectoryEntry[]>();
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [offset, setOffset] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const url =
      "/api/v1/projects/" + encodeURIComponent(projectId) + "/integrations/testrail/users";
    void getJson<{ items: DirectoryEntry[] }>(url, { signal: controller.signal })
      .then(({ items }) => {
        if (!controller.signal.aborted) setUsers(items);
      })
      .catch((cause) => {
        if (!controller.signal.aborted)
          setError(toUserErrorMessage(cause, analyzerText.couldntLoadTestrailUsersClose));
      });
    return () => controller.abort();
  }, [projectId]);

  if (error) return <p role="alert">{error}</p>;
  if (!users) return <p role="status">{analyzerText.loadingDirectory}</p>;
  if (!users.length) return <p>{analyzerText.noTestrailUsersHaveBeen}</p>;
  const term = query.trim().toLowerCase();
  const matches = term
    ? users.filter((user) =>
        [user.name, user.email, "#" + user.userId].join(" ").toLowerCase().includes(term)
      )
    : users;
  return (
    <div className="rail-source">
      <p>{analyzerText.theseRecordsPreserveAuthorshipProject}</p>
      <label>
        {analyzerText.searchByNameEmailOr}
        <input
          type="search"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setOffset(0);
          }}
        />
      </label>
      {matches.length ? (
        <ul className="rail-people" key={offset}>
          {matches.slice(offset, offset + pageSize).map((user) => (
            <li key={user.id}>
              <div>
                <strong>{user.name}</strong> · #{user.userId}
                <p>
                  {analyzerText.project}
                  {user.sourceProjectId}
                  {user.email && " · " + user.email}
                </p>
              </div>
              <span>{user.active ? commonText.enabled : analyzerText.disabled}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p role="status">{analyzerText.noUsersFound}</p>
      )}
      {matches.length > pageSize && (
        <div className="rail-row">
          <button
            type="button"
            className="project-settings__button"
            disabled={offset === 0}
            onClick={() => setOffset(offset - pageSize)}
          >
            {commonText.previous}
          </button>
          <button
            type="button"
            className="project-settings__button"
            disabled={offset + pageSize >= matches.length}
            onClick={() => setOffset(offset + pageSize)}
          >
            {commonText.next}
          </button>
          <span role="status">
            {offset + 1}–{Math.min(offset + pageSize, matches.length)} {commonText.of}{" "}
            {matches.length}
          </span>
        </div>
      )}
    </div>
  );
}

export function TestRailDirectory({ projectId }: { projectId: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="rail-form rail-directory">
      <details onToggle={(event) => setOpen(event.currentTarget.open)}>
        <summary>{analyzerText.testrailUserDirectory}</summary>
        {open && <Users projectId={projectId} />}
      </details>
    </div>
  );
}
