const queues = new WeakMap<object, Map<string, Promise<void>>>();

// Reserve all affected records before waiting. A launch may update many cases
// at once, while an editor changes just one. Disjoint edits can run in parallel.
export async function serializeWrites<T>(
  collection: object,
  keys: Iterable<string>,
  write: () => Promise<T>
): Promise<T> {
  const pending = queues.get(collection) ?? new Map<string, Promise<void>>();
  queues.set(collection, pending);
  const ids = new Set(keys);
  const blockers = new Set<Promise<void>>();
  for (const id of ids) {
    const previous = pending.get(id);
    if (previous) blockers.add(previous);
  }
  const result = Promise.all(blockers).then(write);
  const finished = result.then(
    () => undefined,
    () => undefined
  );
  for (const id of ids) pending.set(id, finished);
  try {
    return await result;
  } finally {
    for (const id of ids) {
      if (pending.get(id) === finished) pending.delete(id);
    }
  }
}
