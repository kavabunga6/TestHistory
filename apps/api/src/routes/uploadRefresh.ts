import type { Launch as DomainLaunch, TestHistoryRepositories } from "@testhistory/domain";
import { serializeWrites } from "../serializeWrites.js";
import type { AppStore } from "../store.js";
import { hydrateArtifact, hydrateLaunch, hydrateResult } from "../storeMappers.js";
import { readProjectSettings } from "./projectSettingsWrite.js";

export async function loadCommittedData(repositories: TestHistoryRepositories, id: string) {
  const results = (await repositories.launchResults.listByLaunch(id)).items;
  const artifacts = (await repositories.artifacts.list({ launchId: id })).items;
  return {
    results: results.map(hydrateResult),
    artifacts: artifacts.map(hydrateArtifact)
  };
}

// A worker or an API behind a load balancer may have started before this launch.
// Load its results and metadata under the same lock as the importer. Never wait
// on the project lock while holding the launch (or upload session) lock.
export async function refreshCommittedUpload(store: AppStore, id: string, force = true) {
  if (store.driver !== "postgres") return store.launches.get(id);
  const known = store.launches.get(id);
  const launch =
    !force && known
      ? known
      : await serializeWrites(store.launches, [id], async () => {
          const current = store.launches.get(id);
          if (!force && current) return current;
          const saved = await store.transaction(async (repositories) => {
            const row = await repositories.launches.findById(id, { forUpdate: true });
            if (!row) return;
            return { row, ...(await loadCommittedData(repositories, id)) };
          });
          if (!saved) return;
          const next = Object.assign(current ?? {}, hydrateLaunch(saved.row), {
            results: saved.results
          }) as DomainLaunch;
          for (const artifact of saved.artifacts) store.artifacts.set(artifact.id, artifact);
          store.launches.set(id, next);
          return next;
        });
  if (!launch || !(await readProjectSettings(store, launch.projectId))) return;
  return launch;
}
