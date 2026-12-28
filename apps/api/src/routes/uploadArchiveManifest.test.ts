import { normalizeAllureArchiveManifest } from "@testhistory/allure-parser";
import { expect, it } from "vitest";
import { maxArchiveDiagnostics, maxArchiveManifestEntries } from "./uploadTypes.js";
import { inspectArchiveManifest } from "./uploadArchiveManifest.js";

it("keeps the first 100 diagnostics in priority order, without reading the full display list", () => {
  for (const count of [0, 1, 98, 99, 100, 101, maxArchiveManifestEntries]) {
    for (const warnings of [[], ["unsafe path"], ["malformed entry", "unsafe path"]]) {
      for (const bytes of [1023, 1024, 1025]) {
        let reads = 0;
        const entries = Array.from({ length: count }, (_, index) => ({
          get path() {
            reads++;
            return String(index);
          },
          basename: String(index),
          kind: "attachment" as const,
          supported: true,
          ignored: index % 5 === 0
        }));
        const result = inspectArchiveManifest(
          { entries, totalUncompressedBytes: 512 },
          warnings,
          { entries, advertisedCompressedBytes: bytes },
          1024
        );
        const expected = [
          ...warnings.map(() => "archive_entry.unsafe_path"),
          ...(bytes > 1024 ? ["archive_manifest.too_large"] : []),
          ...entries.map((entry) =>
            entry.ignored ? "archive_entry.ignored" : "archive_entry.accepted"
          )
        ].slice(0, maxArchiveDiagnostics);
        expect(result.diagnostics.map(({ code }) => code)).toEqual(expected);
        expect(result.unsafe).toBe(warnings.length > 0);
        expect(result.oversized).toBe(bytes > 1024);
        expect(reads).toBe(expected.length - warnings.length - Number(bytes > 1024));
      }
    }
  }
});

it("rejects a malformed path even after the parser has truncated its warnings", () => {
  for (const prefix of [0, 24, 25, 26, 100, maxArchiveManifestEntries - 1]) {
    const entries = Array.from({ length: prefix }, (_, i) => i + ".ignored");
    entries.push("../private-result.json");
    const parsed = normalizeAllureArchiveManifest(entries);
    if (!parsed.ok) throw new Error("Expected normalized manifest");
    const result = inspectArchiveManifest(parsed.value, parsed.warnings, { entries }, 1024);
    expect(result.unsafe).toBe(true);
    expect(result.diagnostics[0]?.code).toBe("archive_entry.unsafe_path");
    expect(JSON.stringify(result.diagnostics)).not.toContain("private-result.json");
  }
});
