import { setImmediate as tick } from "node:timers/promises";
import { expect, it } from "vitest";
import { mapWithConcurrency } from "./concurrency.js";

it("keeps input order and drains in-flight workers before exposing an error", async () => {
  for (const size of [0, 1, 7, 23]) {
    for (const concurrency of [0, 1, 2.7, 8, NaN, Infinity]) {
      const items = Array.from({ length: size }, (_, i) => i);
      const limit = Number.isFinite(concurrency) ? Math.max(1, Math.floor(concurrency)) : 1;
      for (const fail of [-1, 0, Math.floor(size / 2), size - 1]) {
        let active = 0,
          peak = 0,
          failed = false;
        const seen = new Set<number>();
        const operation = mapWithConcurrency(items, concurrency, async (item) => {
          expect(failed).toBe(false);
          expect(seen.has(item)).toBe(false);
          seen.add(item);
          peak = Math.max(peak, ++active);
          try {
            await tick();
            if (item === fail) {
              failed = true;
              throw new Error("interrupted");
            }
            if (item % 2 === 0) await tick();
            return item + 1;
          } finally {
            active--;
          }
        });
        if (fail >= 0 && fail < size) await expect(operation).rejects.toThrow("interrupted");
        else expect(await operation).toEqual(items.map((item) => item + 1));
        expect(active).toBe(0);
        expect(peak).toBeLessThanOrEqual(limit);
      }
    }
  }
});
