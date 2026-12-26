import { isDeepStrictEqual } from "node:util";
import { serializeWrites } from "../serializeWrites.js";
import type { AppStore, TestCaseRecord } from "../store.js";
import { hydrateTestCase } from "../storeMappers.js";

// Writers already hold the case lock. If COMMIT lost its reply, only an
// independent read can establish which version and file IDs are now valid.
export async function currentCaseForWrite(store: AppStore, id: string) {
  const projectId = store.unconfirmedCaseProjects.get(id);
  if (projectId === undefined) return store.testCases.get(id);

  const saved = await store.repositories.testCases.findById(projectId, id);
  if (saved) {
    if (saved.id !== id || saved.projectId !== projectId) {
      throw new Error("Cannot recover a case from another project");
    }
    const history = await store.repositories.testCaseHistory.listByTestCase(id);
    store.testCases.set(id, hydrateTestCase(saved, history.items));
  } else {
    store.testCases.delete(id);
  }
  store.unconfirmedCaseProjects.delete(id);
  return store.testCases.get(id);
}

export async function recoverCaseReads(store: AppStore, projectId?: string, caseId?: string) {
  const pending = store.unconfirmedCaseProjects;
  if (!pending.size) return;
  const ids = caseId === undefined ? [...pending.keys()] : [caseId];
  for (const id of ids) {
    if (!pending.has(id) || (projectId !== undefined && projectId !== pending.get(id))) continue;
    await serializeWrites(store.testCases, [id], () => currentCaseForWrite(store, id));
  }
}

export async function confirmCaseCommit(
  store: AppStore,
  draft: TestCaseRecord,
  revisionId: string | undefined
) {
  const { projectId, id } = draft;
  store.unconfirmedCaseProjects.set(id, projectId);
  store.testCases.delete(id);
  try {
    const saved = await currentCaseForWrite(store, id);
    if (
      !saved ||
      saved.updatedAt !== draft.updatedAt ||
      !isDeepStrictEqual(saved.caseFiles ?? [], draft.caseFiles ?? []) ||
      !isDeepStrictEqual(saved.testRailImport, draft.testRailImport)
    )
      return false;
    // A matching timestamp alone cannot identify our write. The revision was
    // generated for this attempt and appended in the same transaction.
    if (!revisionId) return false;
    const revision = await store.repositories.caseAuthoring.getRevision(projectId, id, revisionId);
    return revision?.id === revisionId;
  } catch {
    // When the read also fails, leave the ID pending. The next reader or
    // importer will repeat the read before using any cached case data.
    return false;
  }
}
