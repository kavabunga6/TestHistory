import type { RetentionGroup, RetentionPreview } from "@testhistory/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { serverText } from "../i18n/serverText.js";
import { formatFileSize } from "../unitFormatters.js";
import { CleanupPlan } from "./CleanupPlan.js";

function group(
  projectId: string,
  eligible: number,
  protectedCount: number,
  selected: number
): RetentionGroup {
  return {
    projectId,
    kind: "image",
    files: eligible + protectedCount,
    storedBytes: (eligible + protectedCount) * 1024,
    excluded: { shared: protectedCount, retained: 0, unlinked: 0, active: 0, diagnostic: 0 },
    eligible,
    reclaimableBytes: eligible * 1024,
    selected,
    selectedBytes: selected * 1024
  };
}

describe("cleanup plan summary", () => {
  it.each([0, 1, 499, 500, 501, 1800])(
    "keeps protected files separate from the batch limit with %i eligible",
    (eligible) => {
      const limit = 500;
      const selected = Math.min(eligible, limit);
      const first = Math.floor(selected / 2);
      for (const protectedCount of [0, 1, 19]) {
        const plan: RetentionPreview = {
          asOf: "2026-06-05T12:06:00.000Z",
          confirmation: "a".repeat(64),
          items: [
            group("first", first, protectedCount, first),
            group("second", eligible - first, 3, selected - first)
          ],
          limit,
          eligible,
          reclaimableBytes: eligible * 1024,
          selected,
          selectedBytes: selected * 1024
        };
        const html = renderToStaticMarkup(
          <CleanupPlan plan={plan} names={new Map()} onConfirm={vi.fn()} disabled={!selected} />
        );
        const values = Array.from(html.matchAll(/<dd>([^<]+)<\/dd>/g), (match) => match[1]);
        expect(values).toEqual([
          String(eligible + protectedCount + 3),
          String(protectedCount + 3),
          String(selected),
          formatFileSize(plan.selectedBytes)
        ]);
        expect(
          html.includes(serverText.eligibleTotal(eligible, formatFileSize(plan.reclaimableBytes)))
        ).toBe(eligible > limit);
        expect(html.match(/aria-expanded="false"/g)).toHaveLength(protectedCount ? 2 : 1);
      }
    }
  );
});
