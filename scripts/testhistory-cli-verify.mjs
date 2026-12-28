import {
  requireTrue,
  identifier,
  equal,
  stepProjection,
  attachmentsOf,
  attachmentProjection
} from "./testhistory-cli-input.mjs";
function labels(result) {
  return result.labels.reduce((all, item) => {
    (all[item.name] ??= []).push(item.value);
    return all;
  }, Object.create(null));
}
// Only readbacks may overlap. Wait for every started request before reporting
// a failure or closing the launch. Keep a bound on live response bodies.
async function verifyResults(results, verify) {
  const parallel = 4;
  for (let i = 0; i < results.length; i += parallel) {
    const finished = await Promise.allSettled(results.slice(i, i + parallel).map(verify));
    const failure = finished.find((item) => item.status === "rejected");
    if (failure) throw failure.reason;
  }
}

export async function verifyLaunch(client, projectId, launchId, catalog) {
  const seen = new Map();
  let offset = 0;
  while (seen.size < catalog.results.length) {
    const page = await client.request(
      "GET",
      `/api/v1/launches/${encodeURIComponent(launchId)}/results?limit=100&offset=${offset}`
    );
    requireTrue(
      page.launchId === launchId &&
        page.projectId === projectId &&
        Array.isArray(page.items) &&
        page.page?.total === catalog.results.length &&
        page.page.offset === offset &&
        page.items.length > 0,
      "REMOTE_RESULT_COUNT_MISMATCH"
    );
    for (const item of page.items) {
      requireTrue(identifier(item.uuid) && !seen.has(item.uuid), "REMOTE_RESULT_IDENTITY_MISMATCH");
      seen.set(item.uuid, item);
    }
    offset += page.items.length;
    requireTrue(offset <= catalog.results.length, "REMOTE_RESULT_COUNT_MISMATCH");
  }
  const verifiedArtifacts = new Map();
  await verifyResults(catalog.results, async ({ result, timing }) => {
    const summary = seen.get(result.uuid);
    for (const key of ["uuid", "name", "status", "historyId", "testCaseId", "fullName"])
      requireTrue(summary?.[key] === result[key], "REMOTE_RESULT_METADATA_MISMATCH");
    const detail = await client.request(
      "GET",
      `/api/v1/launches/${encodeURIComponent(launchId)}/results/${encodeURIComponent(result.uuid)}`
    );
    requireTrue(
      detail.launchId === launchId && detail.projectId === projectId,
      "REMOTE_RESULT_IDENTITY_MISMATCH"
    );
    for (const key of ["uuid", "name", "status", "historyId", "testCaseId", "fullName"])
      requireTrue(detail[key] === result[key], "REMOTE_RESULT_METADATA_MISMATCH");
    requireTrue(
      summary.durationMs === timing.milliseconds &&
        detail.durationMs === timing.milliseconds &&
        detail.raw?.start === result.start &&
        detail.raw?.stop === result.stop,
      "REMOTE_RESULT_TIMING_MISMATCH"
    );
    requireTrue(
      equal(detail.labels, labels(result)) &&
        equal(detail.description, result.description) &&
        equal(detail.statusDetails, result.statusDetails) &&
        equal(detail.links ?? [], result.links ?? []) &&
        equal(detail.parameters ?? [], result.parameters ?? []) &&
        equal(stepProjection(detail.steps), stepProjection(result.steps)),
      "REMOTE_RESULT_METADATA_MISMATCH"
    );
    const wanted = attachmentsOf(result).map(attachmentProjection);
    requireTrue(
      Array.isArray(detail.attachments) &&
        equal(detail.attachments.map(attachmentProjection), wanted) &&
        Array.isArray(detail.artifacts),
      "REMOTE_ATTACHMENT_METADATA_MISMATCH"
    );
    for (const attachment of wanted) {
      const input = catalog.referenced.get(attachment.source);
      const artifact = detail.artifacts.find((item) => item.path === attachment.source);
      requireTrue(
        artifact &&
          identifier(artifact.id) &&
          artifact.launchId === launchId &&
          artifact.projectId === projectId &&
          artifact.sha256 === input.sha256 &&
          artifact.originalBytes === input.size &&
          artifact.contentType === attachment.type,
        "REMOTE_ATTACHMENT_METADATA_MISMATCH"
      );
      if (verifiedArtifacts.has(artifact.id)) {
        requireTrue(
          verifiedArtifacts.get(artifact.id) === input.sha256,
          "REMOTE_ATTACHMENT_METADATA_MISMATCH"
        );
      } else {
        // Claim shared attachments before awaiting the read. A failed read
        // rejects the entire group and no success receipt can be issued.
        verifiedArtifacts.set(artifact.id, input.sha256);
        const bytes = await client.request(
          "GET",
          `/api/v1/artifacts/${encodeURIComponent(artifact.id)}/content`,
          undefined,
          input.size
        );
        requireTrue(
          bytes.length === input.size && bytes.sha256 === input.sha256,
          "REMOTE_ATTACHMENT_BYTES_MISMATCH"
        );
      }
    }
  });
  return verifiedArtifacts.size;
}
