import { valueBatches } from "./postgresValues.js";
import type {
  PersistentUploadJob,
  UploadJobRepository,
  UploadSessionRepository
} from "@testhistory/domain";
import type { PostgresPersistenceConfig, PostgresQueryable } from "./postgres.js";
import type { UploadJobRow, UploadSessionRow } from "./postgresRows.js";
import {
  appendPaginationParams,
  hydrateUploadSessions,
  mapOptional,
  pageRows,
  paginationParamCount,
  paginationSql,
  stringifyJson,
  table,
  toPersistentUploadJob,
  toPersistentUploadSession,
  uploadSessionFileId
} from "./postgresRepositoryHelpers.js";

export function createUploadJobRepository(
  queryable: PostgresQueryable,
  config: PostgresPersistenceConfig
): UploadJobRepository {
  return {
    async recentByProject(projectId, limit) {
      // Read both sides of session completion in the same snapshot. Project the
      // progress fields only, excluding files, archive manifests and references.
      type ActivityRow =
        ({ kind: "job" } & UploadJobRow) | ({ kind: "session" } & UploadSessionRow);
      const { rows } = await queryable.query<ActivityRow>(
        `
        SELECT activity.* FROM (
          SELECT 'job' AS kind, id, launch_id, status::text, created_at, updated_at, deleted_at, version,
                 received_files, imported_results, duplicate_results, stored_artifacts, errors,
                 NULL::jsonb AS results, lease, NULL::jsonb AS source,
                 NULL AS path, NULL AS total_chunks, NULL AS received_chunks, NULL AS total_bytes,
                 NULL AS received_bytes, NULL AS expires_at, NULL AS closed_at, NULL AS cleanup, NULL AS completed_job_id
          FROM ${table(config, "upload_jobs")} WHERE deleted_at IS NULL
          UNION ALL
          SELECT 'session', id, launch_id, status::text, created_at, updated_at, deleted_at, version,
                 NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL,
                 path, total_chunks, received_chunks, total_bytes, received_bytes,
                 expires_at, closed_at, NULL, completed_job_id
          FROM ${table(config, "upload_sessions")} WHERE deleted_at IS NULL AND completed_job_id IS NULL
        ) activity JOIN ${table(config, "launches")} AS l ON l.id=activity.launch_id
        WHERE l.project_id=$1 AND l.deleted_at IS NULL
        ORDER BY activity.updated_at DESC,activity.id ASC LIMIT $2
      `,
        [projectId, limit]
      );
      return {
        jobs: rows.flatMap((row) => (row.kind === "job" ? [toPersistentUploadJob(row)] : [])),
        sessions: rows.flatMap((row) =>
          row.kind === "session" ? [toPersistentUploadSession(row, [])] : []
        )
      };
    },
    async listByLaunch(launchId, query) {
      const params: unknown[] = [launchId];
      appendPaginationParams(params, query);
      const result = await queryable.query<UploadJobRow>(
        `
          SELECT
            id, launch_id, status, received_files, imported_results, duplicate_results,
            stored_artifacts, errors, results, lease, source, created_at, updated_at, deleted_at, version
          FROM ${table(config, "upload_jobs")}
          WHERE launch_id = $1 AND deleted_at IS NULL
          ORDER BY created_at DESC, id ASC
          ${paginationSql(query, params.length - paginationParamCount(query))}
        `,
        params
      );
      return pageRows(result.rows.map(toPersistentUploadJob), query);
    },
    async findById(id, options) {
      if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id)) return;
      const result = await queryable.query<UploadJobRow>(
        `
          SELECT
            id, launch_id, status, received_files, imported_results, duplicate_results,
            stored_artifacts, errors, results, lease, source, created_at, updated_at, deleted_at, version
          FROM ${table(config, "upload_jobs")}
          WHERE id = $1 AND deleted_at IS NULL
          ${options?.forUpdate ? "FOR UPDATE" : ""}
        `,
        [id]
      );
      return mapOptional(result.rows[0], toPersistentUploadJob);
    },
    async claimQueued(input) {
      const lease = {
        claimedBy: input.workerId,
        claimedAt: input.claimedAt,
        expiresAt: input.leaseExpiresAt,
        claimToken: input.claimToken
      } satisfies NonNullable<PersistentUploadJob["lease"]>;
      const result = await queryable.query<UploadJobRow>(
        `
          WITH claimable AS (
            SELECT id
            FROM ${table(config, "upload_jobs")}
            WHERE deleted_at IS NULL
              AND source->>'mode' = $1
              AND (
                status = 'queued'
                OR (
                  status = 'processing'
                  AND lease IS NOT NULL
                  AND lease->>'expiresAt' <= $2
                )
              )
            ORDER BY created_at ASC, id ASC
            LIMIT $3
            FOR UPDATE SKIP LOCKED
          )
          UPDATE ${table(config, "upload_jobs")} upload_jobs
          SET
            status = 'processing',
            lease = $4::jsonb,
            updated_at = $5,
            version = upload_jobs.version + 1
          FROM claimable
          WHERE upload_jobs.id = claimable.id
          RETURNING
            upload_jobs.id,
            upload_jobs.launch_id,
            upload_jobs.status,
            upload_jobs.received_files,
            upload_jobs.imported_results,
            upload_jobs.duplicate_results,
            upload_jobs.stored_artifacts,
            upload_jobs.errors,
            upload_jobs.results,
            upload_jobs.lease,
            upload_jobs.source,
            upload_jobs.created_at,
            upload_jobs.updated_at,
            upload_jobs.deleted_at,
            upload_jobs.version
        `,
        [input.source, input.claimedAt, input.limit, stringifyJson(lease), input.claimedAt]
      );
      return {
        items: result.rows.map(toPersistentUploadJob)
      };
    },
    async save(job) {
      await queryable.query(
        `
          INSERT INTO ${table(config, "upload_jobs")}
            (
              id, launch_id, status, received_files, imported_results, duplicate_results,
              stored_artifacts, errors, results, lease, source, created_at, updated_at, deleted_at, version
            )
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb, $10::jsonb, $11::jsonb, $12, $13, $14, $15)
          ON CONFLICT (id) DO UPDATE SET
            launch_id = EXCLUDED.launch_id,
            status = EXCLUDED.status,
            received_files = EXCLUDED.received_files,
            imported_results = EXCLUDED.imported_results,
            duplicate_results = EXCLUDED.duplicate_results,
            stored_artifacts = EXCLUDED.stored_artifacts,
            errors = EXCLUDED.errors,
            results = EXCLUDED.results,
            lease = EXCLUDED.lease,
            source = EXCLUDED.source,
            updated_at = EXCLUDED.updated_at,
            deleted_at = EXCLUDED.deleted_at,
            version = EXCLUDED.version
        `,
        [
          job.id,
          job.launchId,
          job.status,
          job.receivedFiles,
          job.importedResults,
          job.duplicateResults,
          job.storedArtifacts,
          stringifyJson(job.errors),
          stringifyJson(job.results ?? []),
          stringifyJson(job.lease ?? null),
          stringifyJson(job.source ?? null),
          job.createdAt,
          job.updatedAt,
          job.deletedAt ?? null,
          job.version
        ]
      );
    }
  };
}

export function createUploadSessionRepository(
  queryable: PostgresQueryable,
  config: PostgresPersistenceConfig
): UploadSessionRepository {
  return {
    async listByLaunch(launchId, query) {
      const params: unknown[] = [launchId];
      const filters = ["launch_id = $1", "deleted_at IS NULL"];
      if (query?.status !== undefined) {
        params.push(query.status);
        filters.push(`status = $${params.length}`);
      }
      appendPaginationParams(params, query);

      const result = await queryable.query<UploadSessionRow>(
        `
          SELECT
            id, launch_id, path, status, total_chunks, received_chunks, total_bytes,
            received_bytes, expires_at, closed_at, cleanup, completed_job_id,
            created_at, updated_at, deleted_at, version
          FROM ${table(config, "upload_sessions")}
          WHERE ${filters.join(" AND ")}
          ORDER BY created_at DESC, id ASC
          ${paginationSql(query, params.length - paginationParamCount(query))}
          ${query?.forUpdate ? "FOR UPDATE" : ""}
        `,
        params
      );
      const sessions = await hydrateUploadSessions(queryable, config, result.rows);
      return pageRows(sessions, query);
    },
    async findById(id, options) {
      // The upload route also accepts non-UUID IDs to report a missing session.
      if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id)) return;
      const result = await queryable.query<UploadSessionRow>(
        `
          SELECT
            id, launch_id, path, status, total_chunks, received_chunks, total_bytes,
            received_bytes, expires_at, closed_at, cleanup, completed_job_id,
            created_at, updated_at, deleted_at, version
          FROM ${table(config, "upload_sessions")}
          WHERE id = $1 AND deleted_at IS NULL
          ${options?.forUpdate ? "FOR UPDATE" : ""}
        `,
        [id]
      );
      const sessions = await hydrateUploadSessions(queryable, config, result.rows);
      return sessions[0];
    },
    async lockOpenHeader(id) {
      if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id)) return;
      const { rows } = await queryable.query<UploadSessionRow>(
        `
        SELECT id, launch_id, path, status, total_chunks, received_chunks, total_bytes,
               received_bytes, expires_at, closed_at, cleanup, completed_job_id,
               created_at, updated_at, deleted_at, version
        FROM ${table(config, "upload_sessions")}
        WHERE id = $1 AND status = 'open' AND deleted_at IS NULL FOR UPDATE
      `,
        [id]
      );
      return rows[0] && toPersistentUploadSession(rows[0], []);
    },
    async reserveChunkKeys(id, pendingChunkKeys) {
      // The parent row is already locked in the caller's transaction. Reserving
      // a write does not need to rewrite any previously accepted file/chunk.
      const result = await queryable.query(
        `UPDATE ${table(config, "upload_sessions")}
         SET cleanup = $2::jsonb
         WHERE id = $1 AND status = 'open' AND deleted_at IS NULL
         RETURNING id`,
        [
          id,
          pendingChunkKeys.length
            ? stringifyJson({ reason: "pending-write", pendingChunkKeys })
            : null
        ]
      );
      if (result.rows.length !== 1) throw new Error("Upload session is no longer open");
    },
    async acceptChunk(part) {
      // The session is locked. The INSERT can only consume the reserved key
      // and the two exact counter transitions checked by the upload command.
      // A duplicate index is an error here, never an overwrite or a second count.
      const result = await queryable.query(
        `
        WITH accepted AS (
          INSERT INTO ${table(config, "upload_session_chunks")}
            (upload_session_file_id, chunk_index, bytes, sha256, object_key, received_at)
          SELECT f.id, $3::integer, $4::integer, $5, $6, $7::timestamptz
          FROM ${table(config, "upload_sessions")} AS s
          JOIN ${table(config, "upload_session_files")} AS f ON f.upload_session_id = s.id
          WHERE s.id = $1 AND f.path = $2 AND s.status = 'open' AND s.deleted_at IS NULL
            AND s.expires_at > $7 AND s.cleanup->>'reason' = 'pending-write'
            AND (s.cleanup->'pendingChunkKeys') ? $6::text
            AND $3 >= 0 AND $3 < f.total_chunks AND $4 >= 0
            AND s.received_chunks + 1 = $8 AND s.received_bytes + $4 = $9
            AND f.received_chunks + 1 = $10 AND f.received_bytes + $4 = $11
            AND $8 <= s.total_chunks AND $10 <= f.total_chunks
            AND (s.total_bytes IS NULL OR $9 <= s.total_bytes)
            AND (f.total_bytes IS NULL OR $11 <= f.total_bytes)
          RETURNING upload_session_file_id
        ), changed_file AS (
          UPDATE ${table(config, "upload_session_files")} AS f
          SET received_chunks = $10, received_bytes = $11, updated_at = $7
          FROM accepted WHERE f.id = accepted.upload_session_file_id
          RETURNING f.upload_session_id
        )
        UPDATE ${table(config, "upload_sessions")} AS s
        SET received_chunks = $8, received_bytes = $9, updated_at = $7,
            cleanup = CASE WHEN jsonb_array_length(s.cleanup->'pendingChunkKeys') = 1 THEN NULL
                      ELSE jsonb_set(s.cleanup, '{pendingChunkKeys}', (s.cleanup->'pendingChunkKeys') - $6::text) END
        FROM changed_file WHERE s.id = changed_file.upload_session_id RETURNING s.id
      `,
        [
          part.sessionId,
          part.path,
          part.index,
          part.bytes,
          part.sha256,
          part.objectKey,
          part.receivedAt,
          part.receivedChunks,
          part.receivedBytes,
          part.fileChunks,
          part.fileBytes
        ]
      );
      if (result.rows.length !== 1) throw new Error("Upload chunk reservation or counters changed");
    },
    async save(session) {
      await queryable.query(
        `
          INSERT INTO ${table(config, "upload_sessions")}
            (
              id, launch_id, path, status, total_chunks, received_chunks, total_bytes,
              received_bytes, expires_at, closed_at, cleanup, completed_job_id,
              created_at, updated_at, deleted_at, version
            )
          VALUES (
            $1, $2, $3, $4, $5, $6, $7,
            $8, $9, $10, $11::jsonb, $12,
            $13, $14, $15, $16
          )
          ON CONFLICT (id) DO UPDATE SET
            launch_id = EXCLUDED.launch_id,
            path = EXCLUDED.path,
            status = EXCLUDED.status,
            total_chunks = EXCLUDED.total_chunks,
            received_chunks = EXCLUDED.received_chunks,
            total_bytes = EXCLUDED.total_bytes,
            received_bytes = EXCLUDED.received_bytes,
            expires_at = EXCLUDED.expires_at,
            closed_at = EXCLUDED.closed_at,
            cleanup = EXCLUDED.cleanup,
            completed_job_id = EXCLUDED.completed_job_id,
            updated_at = EXCLUDED.updated_at,
            deleted_at = EXCLUDED.deleted_at,
            version = EXCLUDED.version
        `,
        [
          session.id,
          session.launchId,
          session.path,
          session.status,
          session.totalChunks,
          session.receivedChunks,
          session.totalBytes ?? null,
          session.receivedBytes,
          session.expiresAt,
          session.closedAt ?? null,
          stringifyJson(session.cleanup),
          session.completedJobId ?? null,
          session.createdAt,
          session.updatedAt,
          session.deletedAt ?? null,
          session.version
        ]
      );

      const filePaths = session.files.map((file) => file.path);
      await queryable.query(
        `
          DELETE FROM ${table(config, "upload_session_files")}
          WHERE upload_session_id = $1 AND NOT (path = ANY($2::text[]))
        `,
        [session.id, filePaths]
      );

      const fileIds = new Map<string, string>();
      for (const batch of valueBatches(
        session.files,
        (file) => file.path,
        (file) => [
          uploadSessionFileId(session.id, file.path),
          session.id,
          file.path,
          file.totalChunks,
          file.receivedChunks,
          file.totalBytes ?? null,
          file.receivedBytes,
          session.createdAt,
          session.updatedAt
        ]
      )) {
        const { rows } = await queryable.query<{ id: string; path: string }>(
          `
            INSERT INTO ${table(config, "upload_session_files")}
              (
                id, upload_session_id, path, total_chunks, received_chunks,
                total_bytes, received_bytes, created_at, updated_at
              )
            VALUES ${batch.values}
            ON CONFLICT (upload_session_id, path) DO UPDATE SET
              total_chunks = EXCLUDED.total_chunks,
              received_chunks = EXCLUDED.received_chunks,
              total_bytes = EXCLUDED.total_bytes,
              received_bytes = EXCLUDED.received_bytes,
              updated_at = EXCLUDED.updated_at
            RETURNING id, path
          `,
          batch.params
        );
        for (const row of rows) fileIds.set(row.path, row.id);
      }

      // Full snapshots are only needed at lifecycle boundaries. Drop stale
      // parts for this session in one set operation, including empty files.
      const chunks = session.files.flatMap((file) => {
        const id = fileIds.get(file.path) ?? uploadSessionFileId(session.id, file.path);
        return file.chunks.map((part) => ({ id, part }));
      });
      await queryable.query(
        `
          DELETE FROM ${table(config, "upload_session_chunks")} AS c
          USING ${table(config, "upload_session_files")} AS f
          WHERE f.upload_session_id = $1 AND c.upload_session_file_id = f.id
            AND NOT EXISTS (
              SELECT 1 FROM unnest($2::uuid[], $3::integer[]) AS keep(id, idx)
              WHERE keep.id = c.upload_session_file_id AND keep.idx = c.chunk_index
            )
        `,
        [session.id, chunks.map(({ id }) => id), chunks.map(({ part }) => part.index)]
      );

      for (const batch of valueBatches(
        chunks,
        ({ id, part }) => id + "/" + part.index,
        ({ id, part }) => [
          id,
          part.index,
          part.bytes,
          part.sha256 ?? null,
          part.objectKey ?? null,
          part.receivedAt
        ]
      )) {
        await queryable.query(
          `
            INSERT INTO ${table(config, "upload_session_chunks")} AS saved
              (upload_session_file_id, chunk_index, bytes, sha256, object_key, received_at)
            VALUES ${batch.values}
            ON CONFLICT (upload_session_file_id, chunk_index) DO UPDATE SET
              bytes = EXCLUDED.bytes, sha256 = EXCLUDED.sha256,
              object_key = EXCLUDED.object_key, received_at = EXCLUDED.received_at
            WHERE (saved.bytes, saved.sha256, saved.object_key)
              IS DISTINCT FROM (EXCLUDED.bytes, EXCLUDED.sha256, EXCLUDED.object_key)
          `,
          batch.params
        );
      }
    }
  };
}
