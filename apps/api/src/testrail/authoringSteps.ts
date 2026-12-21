import { isDeepStrictEqual } from "node:util";
import type { TestRailCaseAuthoring } from "@testhistory/contracts";
import type { TestCaseRecord } from "../store.js";
import { RailError, type Row } from "./client.js";
import { mapScenario, scenarioField, sharedStepIds, withScenarioFields } from "./mapping.js";
import type { Catalog } from "./authoringCatalog.js";

type Steps = NonNullable<TestCaseRecord["manualSteps"]>;
type Links = TestRailCaseAuthoring["sharedSteps"];
export function retainAuthoring(before: TestCaseRecord, after: TestCaseRecord) {
  const previous = before.testRailImport?.authoring;
  if (!previous || !after.testRailImport) return;
  const fields = previous.fields
    .filter(({ key }) => Object.hasOwn(after.customFields, key))
    .map((link) => {
      if (link.optionIds && after.customFields[link.key] !== before.customFields[link.key]) {
        const { id, fieldId, key } = link;
        return { id, fieldId, key };
      }
      return link;
    });
  const sharedSteps = previous.sharedSteps.filter(({ stepIndex, count }) => {
    const end = stepIndex + count;
    return (
      end <= (after.manualSteps?.length ?? 0) &&
      isDeepStrictEqual(
        before.manualSteps?.slice(stepIndex, end),
        after.manualSteps?.slice(stepIndex, end)
      )
    );
  });
  after.testRailImport = {
    ...after.testRailImport,
    authoring: { ...previous, fields, sharedSteps }
  };
}
function sameAt(steps: Steps, group: Steps, start: number) {
  return group.every(
    (s, i) => s.action === steps[start + i]?.action && s.expected === steps[start + i]?.expected
  );
}

// Only the positions supplied by the source or a unique, confirmed occurrence
// qualify. Two identical local actions do not establish a shared-step link.
export function matchGroups(row: Row, caseId: number, catalog: Catalog, sourceId: string) {
  const scenario = withScenarioFields(row, catalog.types);
  const reverse = catalog.reverse.get(caseId) ?? [];
  const steps = scenarioField(scenario, "steps_separated");
  if (steps == null && !reverse.length) return { links: [] as Links, manualSteps: [] as Steps };
  const get = (id: number) => {
    const group = catalog.groups.get(id);
    if (!group)
      throw new RailError(
        catalog.conflicts.has(sourceId + "-S" + id) ? "local_changes" : "missing_shared_step"
      );
    return group;
  };
  const shared = new Map<number, Row>();
  for (const id of sharedStepIds(scenario)) {
    const group = get(id);
    shared.set(id, {
      id,
      custom_steps_separated: group.content.manualSteps.map((s) => ({
        content: s.action,
        expected: s.expected
      }))
    });
  }
  const positions = new Map<number, number>();
  const manualSteps =
    mapScenario(scenario, shared, (id, index) => positions.set(index, id)).manualSteps ?? [];
  const links: Links = [];
  const occupied = new Map<number, number>();
  function add(sharedStepId: number, stepIndex: number) {
    const group = get(sharedStepId);
    const count = group.content.manualSteps.length;
    for (let i = stepIndex; i < stepIndex + count; i++) {
      if (occupied.has(i) || (positions.has(i) && positions.get(i) !== sharedStepId))
        throw new RailError("ambiguous_step");
      occupied.set(i, sharedStepId);
    }
    links.push({ id: group.id, sharedStepId, name: group.name, stepIndex, count });
  }
  for (const [index, id] of positions) {
    if (occupied.get(index) === id) continue;
    const block = get(id).content.manualSteps;
    if (!sameAt(manualSteps, block, index)) throw new RailError("scenario_changed");
    add(id, index);
  }
  const explicit = new Set(positions.values());
  if (reverse.length > 500) throw new RailError("import_limit");
  for (const id of reverse) {
    if (explicit.has(id)) continue;
    const block = get(id).content.manualSteps;
    let found = -1;
    for (let i = 0; i + block.length <= manualSteps.length; i++) {
      if (!sameAt(manualSteps, block, i)) continue;
      if (found !== -1) throw new RailError("ambiguous_step");
      found = i;
    }
    if (found === -1) throw new RailError("scenario_changed");
    add(id, found);
  }
  return { links: links.sort((a, b) => a.stepIndex - b.stepIndex), manualSteps };
}

// Replace previously linked groups only. A changed action outside a group
// requires the case importer, which can also reconcile its attachment manifest.
export function rebaseGroups(
  current: TestCaseRecord,
  links: Links,
  manualSteps: Steps,
  catalog: Catalog
) {
  const before = current.manualSteps ?? [];
  const old = current.testRailImport?.authoring?.sharedSteps ?? [];
  if (!links.length && !old.length) return;
  if (isDeepStrictEqual(before, manualSteps)) {
    const kept = new Set(links.map((link) => link.sharedStepId));
    if (
      old.some(
        ({ sharedStepId: id }) =>
          !kept.has(id) && (!catalog.groups.has(id) || !catalog.withCaseIds.has(id))
      )
    )
      throw new RailError("scenario_changed");
    return;
  }
  if (old.length !== links.length) throw new RailError("scenario_changed");
  const shift = new Map<number, number>();
  let i = 0,
    j = 0;
  function compareUntil(stop: number) {
    while (i < stop) {
      if (!isDeepStrictEqual(before[i], manualSteps[j])) throw new RailError("scenario_changed");
      shift.set(i++, j++);
    }
  }
  for (const [n, previous] of old.entries()) {
    const next = links[n]!;
    compareUntil(previous.stepIndex);
    if (previous.sharedStepId !== next.sharedStepId || j !== next.stepIndex)
      throw new RailError("scenario_changed");
    i += previous.count;
    j += next.count;
  }
  compareUntil(before.length);
  if (j !== manualSteps.length) throw new RailError("scenario_changed");
  return (current.caseFiles ?? []).map(({ id, stepIndex }) => {
    if (stepIndex === undefined) return { id };
    const target = shift.get(stepIndex);
    if (target === undefined) throw new RailError("scenario_changed");
    return { id, stepIndex: target };
  });
}
