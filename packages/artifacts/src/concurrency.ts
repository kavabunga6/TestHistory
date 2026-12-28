export async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const limit = Number.isFinite(concurrency) ? Math.max(1, Math.floor(concurrency)) : 1;
  const results = new Array<R>(items.length);
  let cursor = 0;
  let failure: { error: unknown } | undefined;

  async function runWorker() {
    while (!failure && cursor < items.length) {
      const index = cursor;
      cursor += 1;
      try {
        results[index] = await worker(items[index] as T, index);
      } catch (error) {
        // Stop dispatching and drain work already started before the caller
        // can release a reservation or retry the operation.
        failure ??= { error };
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, runWorker));
  if (failure) throw failure.error;
  return results;
}
