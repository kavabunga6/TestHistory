import type { ConfigurationGroup } from "@testhistory/domain";
import type { TestRailAsset } from "@testhistory/contracts";
import { Catalog } from "./catalogAssets.js";
import { numeric, object, RailError, type Row } from "./client.js";
import { checkSource } from "./importBatch.js";
import { checkedLabel, checkedText, flag, sourceField, type SourceField } from "./railFields.js";
import { railTime } from "./readRun.js";

export type Suite = { id: number; name: string; master: boolean; baseline: boolean; data: Row };

export function description(ctx: Catalog, row: Row) {
  return row.description == null
    ? {}
    : { description: checkedText(ctx.reader, row.description, 50000, "invalid_field") };
}

export async function readSuites(ctx: Catalog) {
  const suites = new Map<number, Suite>();
  let bytes = 0;
  for await (const row of ctx.reader.list("get_suites/" + ctx.sourceProjectId, "suites")) {
    try {
      checkSource(row, ctx.sourceProjectId);
      const id = numeric(row.id);
      if (suites.has(id)) throw new RailError("duplicate");
      const name = nameOf(ctx, row.name);
      const master = flag(row.is_master ?? false);
      const baseline = flag(row.is_baseline ?? false);
      const data: Row = {
        suiteId: id,
        name,
        master,
        baseline,
        completed: flag(row.is_completed ?? false),
        ...description(ctx, row)
      };
      if (row.completed_on != null) data.completedAt = railTime(row.completed_on);
      bytes += Buffer.byteLength(JSON.stringify(data));
      if (suites.size >= 10000 || bytes > 16 * 1024 * 1024) throw new RailError("row-limit");
      suites.set(id, { id, name, master, baseline, data });
    } catch (error) {
      ctx.problem(error, Number.isSafeInteger(row.id) ? { suiteId: Number(row.id) } : {});
    }
  }
  return [...suites.values()].sort((a, b) => Number(b.master) - Number(a.master) || a.id - b.id);
}

export function nameOf(ctx: Catalog, value: unknown) {
  return checkedLabel(ctx.reader, value, 200, "invalid_field");
}

// Project-specific get_result_fields options and template filters use the same
// format as case fields. Keep even inactive definitions for historical values.
export async function resultFields(ctx: Catalog) {
  const fields = new Map<string, SourceField>();
  const names = new Set<number>();
  let bytes = 0;
  for await (const row of ctx.reader.list("get_result_fields", "result_fields")) {
    try {
      const field = sourceField(ctx.reader, { ...row, is_active: true }, ctx.sourceProjectId);
      if (!field) continue;
      if (names.has(field.fieldId) || fields.has(field.systemName))
        throw new RailError("duplicate");
      bytes += Buffer.byteLength(JSON.stringify(field));
      if (bytes > 16 * 1024 * 1024 || names.size >= 10000) throw new RailError("row-limit");
      names.add(field.fieldId);
      fields.set(field.systemName, {
        ...field,
        ...(row.is_active == null ? {} : { active: flag(row.is_active) })
      });
    } catch (error) {
      ctx.problem(error, Number.isSafeInteger(row.id) ? { fieldId: Number(row.id) } : {});
    }
  }
  return fields;
}

export async function configurations(ctx: Catalog) {
  const groups = new Map<number, ConfigurationGroup>();
  const owners = new Set<number>();
  for await (const row of ctx.reader.list("get_configs/" + ctx.sourceProjectId, "configs")) {
    try {
      const groupId = numeric(row.id);
      checkSource(row, ctx.sourceProjectId);
      if (groups.has(groupId)) throw new RailError("duplicate");
      if (!Array.isArray(row.configs)) throw new RailError("invalid_configuration");
      if (groups.size >= 10000 || owners.size + row.configs.length > 50000)
        throw new RailError("row-limit");
      const ids = new Map<number, string>();
      for (const entry of row.configs) {
        const config = object(entry);
        checkSource(config, ctx.sourceProjectId);
        if (config.group_id != null && config.group_id !== groupId)
          throw new RailError("invalid_configuration");
        const id = numeric(config.id);
        if (owners.has(id) || ids.has(id)) throw new RailError("duplicate");
        ids.set(id, nameOf(ctx, config.name));
      }
      const group: ConfigurationGroup = {
        id: ctx.sourceId + "-G" + groupId,
        name: nameOf(ctx, row.name),
        projectId: ctx.projectId,
        createdAt: new Date().toISOString(),
        values: [...ids]
          .sort(([a], [b]) => a - b)
          .map(([id, name]) => ({ id: ctx.sourceId + "-V" + id, name }))
      };
      groups.set(groupId, group);
      for (const id of ids.keys()) owners.add(id);
    } catch (error) {
      ctx.problem(error, Number.isSafeInteger(row.id) ? { groupId: Number(row.id) } : {});
    }
  }
  return groups;
}

function descriptor(ctx: Catalog, row: Row) {
  checkSource(row, ctx.sourceProjectId);
  const data: Row = { id: numeric(row.id), name: nameOf(ctx, row.name ?? row.label) };
  for (const key of ["label", "short_name"]) {
    if (row[key] != null && row[key] !== "") data[key] = nameOf(ctx, row[key]);
  }
  for (const key of [
    "is_default",
    "is_system",
    "is_untested",
    "is_completed",
    "is_final",
    "is_enabled"
  ])
    if (row[key] != null) data[key] = flag(row[key]);
  for (const key of ["priority", "display_order", "color_dark", "color_medium", "color_bright"])
    if (row[key] != null) {
      if (!Number.isSafeInteger(row[key])) throw new RailError("invalid_field");
      data[key] = row[key];
    }
  return data;
}

export async function importDictionaries(ctx: Catalog) {
  const { report, store, projectId } = ctx;
  for (const [key, kind, counter] of [
    ["case_types", "caseType", report.caseTypes],
    ["priorities", "priority", report.priorities],
    ["statuses", "status", report.statuses]
  ] as const) {
    try {
      const values = new Map<number, TestRailAsset>();
      for await (const row of ctx.reader.list("get_" + key, key)) {
        try {
          const id = numeric(row.id);
          if (values.has(id)) throw new RailError("duplicate");
          if (values.size >= 10000) throw new RailError("row-limit");
          values.set(id, ctx.asset(kind, id, descriptor(ctx, row)));
        } catch (error) {
          ctx.problem(error, Number.isSafeInteger(row.id) ? { fieldId: Number(row.id) } : {});
        }
      }
      await ctx.save(counter, [...values.values()]);
    } catch (error) {
      ctx.problem(error);
    }
  }
  try {
    const fields = await resultFields(ctx);
    await ctx.save(
      report.resultFields,
      [...fields.values()].map((field) => ctx.asset("resultField", field.fieldId, field))
    );
  } catch (error) {
    ctx.problem(error);
  }
  try {
    const groups = await configurations(ctx);
    const previous = new Map(
      (await store.repositories.testInventory.listGroups(projectId)).map((value) => [
        value.id,
        value
      ])
    );
    for (const [groupId, group] of groups) {
      const configs = group.values.map(({ id, name }) => ({
        id: Number(id.slice(ctx.sourceId.length + 2)),
        name
      }));
      try {
        await ctx.inventory(
          report.configurations,
          "configuration",
          groupId,
          { groupId, name: group.name, configs },
          group,
          previous.get(group.id)
        );
      } catch (error) {
        ctx.problem(error, { groupId });
      }
    }
  } catch (error) {
    ctx.problem(error);
  }
}
