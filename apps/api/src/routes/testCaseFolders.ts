import type { TestCaseListItem } from "./testCaseCatalog.js";

// Sections are persisted on cases. A path exists as long as it contains cases,
// including any descendants. Whitespace around separators is insignificant.
export function folderPath(section = "") {
  return section
    .split("/")
    .map((part) => part.trim())
    .filter(Boolean)
    .join("/");
}

export function folderAncestors(item: {
  testCase?: Pick<NonNullable<TestCaseListItem["testCase"]>, "caseProperties">;
}) {
  const path = folderPath(item.testCase?.caseProperties?.section);
  const names = [path];
  for (let i = path.indexOf("/"); i >= 0; i = path.indexOf("/", i + 1))
    names.push(path.slice(0, i));
  return names;
}

export function folderFacets(items: TestCaseListItem[]) {
  const counts = new Map<string, { path: string; count: number }>();
  for (const item of items) {
    for (const path of folderAncestors(item)) {
      const key = path.toLowerCase();
      const existing = counts.get(key);
      if (existing) existing.count++;
      else counts.set(key, { path, count: 1 });
    }
  }
  return Array.from(counts.values()).sort((a, b) =>
    a.path.localeCompare(b.path, "ru", { numeric: true })
  );
}

export function filterByFolder(items: TestCaseListItem[], folder?: string) {
  if (folder === undefined) return items;
  const target = folderPath(folder).toLowerCase();
  return items.filter((item) => {
    const current = folderPath(item.testCase?.caseProperties?.section).toLowerCase();
    return current === target || (target !== "" && current.startsWith(target + "/"));
  });
}
