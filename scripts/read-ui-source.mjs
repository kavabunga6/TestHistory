import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** Follow the same relative CSS imports as the application, in cascade order. */
export function readUiSource(file) {
  const filename = typeof file === "string" ? file : fileURLToPath(file);
  return read(path.resolve(filename), new Set());
}

function read(file, stack) {
  if (stack.has(file)) throw new Error(`Circular CSS import in ${file}`);
  const source = readFileSync(file, "utf8").replaceAll("\r\n", "\n");
  if (!file.endsWith(".css")) return source;
  stack.add(file);
  const expanded = source.replace(
    /^@import\s+["'](\.\/[\w./-]+\.css)["'];[ \t]*$/gm,
    (_, relative) => read(path.resolve(path.dirname(file), relative), stack)
  );
  stack.delete(file);
  return expanded;
}
