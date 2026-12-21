import { it, expect } from "vitest";
import { selectConfigurations } from "./testInventory.js";

it("accepts exactly one value per chosen group in request order for generated selections", () => {
  const groups = Array.from({ length: 5 }, (_, g) => ({
    id: String(g),
    name: "Group " + g,
    projectId: "qa",
    createdAt: "2026-01-01T00:00:00Z",
    values: Array.from({ length: 3 }, (_, v) => ({ id: g + "-" + v, name: "Value " + v }))
  }));
  let state = 654321;
  const next = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0);
  for (let i = 0; i < 500; i++) {
    const ids = Array.from({ length: i % 8 }, () =>
      next() % 12 === 0 ? "foreign" : (next() % 5) + "-" + (next() % 3)
    );
    const unique = new Set(ids.map((id) => id.split("-")[0]));
    const selected = selectConfigurations(groups, ids);
    if (ids.includes("foreign") || unique.size !== ids.length) expect(selected).toBeUndefined();
    else {
      expect(selected?.map((c) => c.id)).toEqual(ids);
      expect(selected?.map((c) => c.groupId)).toEqual([...unique]);
    }
  }
});
