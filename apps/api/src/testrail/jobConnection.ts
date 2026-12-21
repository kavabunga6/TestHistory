import type { TestRailConnection } from "@testhistory/contracts";
import type { RailJobRecord } from "@testhistory/domain";
import { encryptIntegrationSecret, decryptIntegrationSecret } from "../integrationSecrets.js";
import { railBase, railSourceId, TestRailReader, RailError } from "./client.js";

// Bind the credential to immutable authorization and source attributes. A
// checkpoint advances without re-encrypting the connection on every page.
function context({ job, sourceId, actorId, grant }: RailJobRecord) {
  return JSON.stringify([
    "testrail-job-v1",
    job.projectId,
    job.id,
    sourceId,
    actorId,
    grant?.kind,
    grant && "tokenId" in grant ? grant.tokenId : null,
    job.deployment,
    job.sourceProjectId,
    job.mode,
    job.stages
  ]);
}

export function connectionFor(
  projectId: string,
  input: TestRailConnection,
  sourceProjectId: number
) {
  const { deployment, email, baseUrl, apiKey } = input;
  const connection = { deployment, email, baseUrl, apiKey };
  const sourceId = railSourceId(projectId, railBase(connection), sourceProjectId);
  // Recheck the outbound allowlist and credentials, including after a restart.
  new TestRailReader(connection, new AbortController().signal);
  return { connection, sourceId };
}

export function saveConnection(
  record: RailJobRecord,
  connection: TestRailConnection,
  durable: boolean
) {
  const encrypted = encryptIntegrationSecret(
    JSON.stringify(connection),
    process.env,
    context(record)
  );
  if (!encrypted) {
    if (durable) throw new RailError("encryption_required");
    delete record.encryptedConnection;
  } else record.encryptedConnection = encrypted;
}

export function openConnection(record: RailJobRecord): TestRailConnection | undefined {
  const { job, encryptedConnection } = record;
  if (
    !encryptedConnection ||
    !job.stages.includes(job.stage) ||
    job.stage !== record.position.stage
  )
    return;
  try {
    const plaintext = decryptIntegrationSecret(encryptedConnection, process.env, context(record));
    if (!plaintext) return;
    const input = JSON.parse(plaintext) as TestRailConnection;
    if (input.deployment !== job.deployment) return;
    const { connection, sourceId } = connectionFor(job.projectId, input, job.sourceProjectId);
    if (sourceId === record.sourceId) return connection;
  } catch {
    // Do not surface decryption errors or JSON fragments in logs or responses.
  }
}
