// Only positional placeholders enter SQL. Bound both parameter count and
// transient serialized payloads. A single large record travels on its own.
type Value = string | string[] | number | boolean | null;
const maxRows = 250;
const maxBytes = 1024 * 1024;

export function* valueBatches<T>(
  records: Iterable<T>,
  keyOf: (record: T) => string,
  encode: (record: T) => Value[]
) {
  let keys = new Set<string>();
  let rows: string[] = [];
  let params: Value[] = [];
  let bytes = 0;
  let width = 0;
  for (const record of records) {
    const row = encode(record);
    if (!row.length || row.length > 100 || (width && width !== row.length))
      throw new Error("Invalid PostgreSQL batch shape");
    width = row.length;
    const key = keyOf(record);
    let size = 0;
    for (const item of row) {
      if (Array.isArray(item)) {
        // Quoting each element can double its length in a PostgreSQL array.
        size += 2;
        for (const value of item) size += 3 + 2 * Buffer.byteLength(value);
      } else size += typeof item === "string" ? Buffer.byteLength(item) : 24;
    }
    // PostgreSQL cannot update a conflict target twice within one command.
    // Split repeated keys to preserve the original sequential upsert order.
    if (rows.length && (keys.has(key) || rows.length === maxRows || bytes + size > maxBytes)) {
      yield { values: rows.join(", "), params, keys };
      rows = [];
      params = [];
      bytes = 0;
      keys = new Set<string>();
    }
    keys.add(key);
    bytes += size;
    rows.push("(" + row.map((_, i) => "$" + (params.length + i + 1)).join(", ") + ")");
    params.push(...row);
  }
  if (rows.length) yield { values: rows.join(", "), params, keys };
}
