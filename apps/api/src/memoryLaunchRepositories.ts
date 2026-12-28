import type {
  ArtifactRepository,
  Launch as DomainLaunch,
  LaunchRepository,
  LaunchResultRepository,
  UploadJobRepository,
  UploadSessionRepository
} from "@testhistory/domain";
import {
  hydrateArtifact,
  hydrateLaunch,
  page,
  toApiLaunch,
  toPersistentArtifact,
  toPersistentLaunch,
  toPersistentLaunchResult,
  toPersistentUploadJob,
  toPersistentUploadSession,
  toUploadJob,
  toUploadSession
} from "./storeMappers.js";
import type { AppStore, Launch } from "./store.js";

export function createMemoryLaunchRepositories(
  store: Pick<AppStore, "launches" | "uploadJobs" | "uploadSessions" | "artifacts">,
  flush?: () => void
) {
  const launches: LaunchRepository = {
    async listByProject(projectId, query) {
      const items = Array.from(store.launches.values())
        .map((launch) => toApiLaunch(launch))
        .filter((launch): launch is Launch => launch !== undefined)
        .filter((launch) => launch.projectId === projectId)
        .filter((launch) => query?.status === undefined || launch.status === query.status)
        .filter((launch) => query?.branch === undefined || launch.branch === query.branch)
        .map(toPersistentLaunch);
      return page(items, query);
    },
    async findById(id) {
      const launch = store.launches.get(id);
      return launch === undefined ? undefined : toPersistentLaunch(toApiLaunch(launch));
    },
    async save(launch) {
      const existing = store.launches.get(launch.id) as Launch | undefined;
      store.launches.set(launch.id, {
        ...hydrateLaunch(launch),
        results: existing?.results ?? []
      } as unknown as DomainLaunch);
    },
    async deleteById(id) {
      store.launches.delete(id);
    }
  };

  const launchResults: LaunchResultRepository = {
    async listByLaunch(launchId, query) {
      const launch = store.launches.get(launchId);
      if (launch === undefined) {
        return page([], query);
      }
      return page(
        toApiLaunch(launch).results.map((result) => toPersistentLaunchResult(launch, result)),
        query
      );
    },
    async findByLaunchAndUuid(launchId, resultUuid) {
      const launch = store.launches.get(launchId);
      const result = toApiLaunch(launch)?.results.find((item) => item.uuid === resultUuid);
      return launch === undefined || result === undefined
        ? undefined
        : toPersistentLaunchResult(launch, result);
    },
    async saveMany(results) {
      for (const result of results) {
        const launch = store.launches.get(result.launchId) as Launch | undefined;
        if (launch === undefined) {
          continue;
        }
        const existingIndex = launch.results.findIndex((item) => item.uuid === result.resultUuid);
        const normalized = result as unknown as DomainLaunch["results"][number];
        if (existingIndex >= 0) {
          launch.results[existingIndex] = normalized;
        } else {
          launch.results.push(normalized);
        }
      }
    }
  };

  const uploadJobs: UploadJobRepository = {
    async listByLaunch(launchId, query) {
      return page(
        Array.from(store.uploadJobs.values())
          .filter((job) => job.launchId === launchId)
          .map(toPersistentUploadJob),
        query
      );
    },
    async findById(id) {
      const job = store.uploadJobs.get(id);
      return job === undefined ? undefined : toPersistentUploadJob(job);
    },
    async claimQueued(input) {
      const jobs = Array.from(store.uploadJobs.values())
        .filter((job) => job.source?.mode === input.source)
        .filter((job) => {
          if (job.status === "queued") {
            return true;
          }

          return (
            job.status === "processing" &&
            job.lease !== undefined &&
            job.lease.expiresAt <= input.claimedAt
          );
        })
        .sort((left, right) => {
          const createdCompare = left.createdAt.localeCompare(right.createdAt);
          return createdCompare === 0 ? left.id.localeCompare(right.id) : createdCompare;
        })
        .slice(0, input.limit);

      const claimed = jobs.map((job) => ({
        ...job,
        status: "processing" as const,
        updatedAt: input.claimedAt,
        lease: {
          claimedBy: input.workerId,
          claimedAt: input.claimedAt,
          expiresAt: input.leaseExpiresAt,
          claimToken: input.claimToken
        }
      }));
      for (const job of claimed) store.uploadJobs.set(job.id, job);
      try {
        if (claimed.length) flush?.();
      } catch (error) {
        for (const job of jobs) store.uploadJobs.set(job.id, job);
        throw new Error("Could not save upload job lease", { cause: error });
      }

      return {
        items: claimed.map(toPersistentUploadJob)
      };
    },
    async save(job) {
      store.uploadJobs.set(job.id, toUploadJob(job));
    }
  };

  const uploadSessions: UploadSessionRepository = {
    async listByLaunch(launchId, query) {
      return page(
        Array.from(store.uploadSessions.values())
          .filter((session) => session.launchId === launchId)
          .filter((session) => query?.status === undefined || session.status === query.status)
          .map(toPersistentUploadSession),
        query
      );
    },
    async findById(id) {
      const session = store.uploadSessions.get(id);
      return session === undefined ? undefined : toPersistentUploadSession(session);
    },
    async save(session) {
      store.uploadSessions.set(session.id, toUploadSession(session));
    }
  };

  const artifacts: ArtifactRepository = {
    async list(query) {
      const selected =
        query?.ids === undefined
          ? store.artifacts.values()
          : [...new Set(query.ids)]
              .map((id) => store.artifacts.get(id))
              .filter((item) => item !== undefined);
      return page(
        Array.from(selected)
          .filter(
            (artifact) => query?.launchId === undefined || artifact.launchId === query.launchId
          )
          .filter(
            (artifact) => query?.projectId === undefined || artifact.projectId === query.projectId
          )
          .filter((artifact) => query?.kind === undefined || artifact.kind === query.kind)
          .map(toPersistentArtifact),
        query
      );
    },
    async findById(id) {
      const artifact = store.artifacts.get(id);
      return artifact === undefined ? undefined : toPersistentArtifact(artifact);
    },
    async save(artifact) {
      store.artifacts.set(artifact.id, hydrateArtifact(artifact));
    },
    async saveMany(artifactsToSave) {
      for (const artifact of artifactsToSave) {
        store.artifacts.set(artifact.id, hydrateArtifact(artifact));
      }
    },
    async deleteById(id) {
      store.artifacts.delete(id);
    }
  };

  return { launches, launchResults, uploadJobs, uploadSessions, artifacts };
}
