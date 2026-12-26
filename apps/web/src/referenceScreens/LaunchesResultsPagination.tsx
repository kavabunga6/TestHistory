import { commonText } from "../i18n/commonText.js";
import { launchCommonText } from "../i18n/launchCommonText.js";
import { locale } from "../i18n/language.js";
import { resultText } from "../i18n/resultText.js";
import { ChevronLeft, ChevronRight } from "lucide-react";

import type { LaunchResultPage } from "../m1Workspace.js";

const pageSizes = [25, 50, 100] as const;

export function LaunchesResultsPagination({
  loading,
  onPageIndexChange,
  onPageSizeChange,
  page,
  pageIndex,
  pageSize
}: {
  loading: boolean;
  onPageIndexChange?: ((index: number) => void) | undefined;
  onPageSizeChange?: ((size: number) => void) | undefined;
  page?: LaunchResultPage | undefined;
  pageIndex: number;
  pageSize: number;
}) {
  if (page === undefined) {
    return null;
  }

  const first = page.total === 0 ? 0 : page.offset + 1;
  const last = page.offset + page.returned;
  const previousDisabled = loading || pageIndex === 0 || onPageIndexChange === undefined;
  const nextDisabled = loading || !page.hasMore || onPageIndexChange === undefined;

  return (
    <nav className="launches-results-pagination" aria-label={resultText.testResultPages}>
      <label className="launches-results-pagination-size">
        <span>{commonText.perPage}</span>
        <select
          aria-label={resultText.resultsPerPage}
          disabled={loading || onPageSizeChange === undefined}
          value={pageSize}
          onChange={(event) => onPageSizeChange?.(Number(event.target.value))}
        >
          {pageSizes.map((size) => (
            <option key={size} value={size}>
              {size}
            </option>
          ))}
        </select>
      </label>
      <span className="launches-results-pagination-range" aria-live="polite">
        {first.toLocaleString(locale)}–{last.toLocaleString(locale)} {commonText.of}{" "}
        {page.total.toLocaleString(locale)}
      </span>
      <span className="launches-results-pagination-actions">
        <button
          aria-label={resultText.previousPageOfResults}
          disabled={previousDisabled}
          title={launchCommonText.previousPage}
          type="button"
          onClick={() => onPageIndexChange?.(pageIndex - 1)}
        >
          <ChevronLeft aria-hidden="true" size={17} />
        </button>
        <button
          aria-label={resultText.nextPageOfResults}
          disabled={nextDisabled}
          title={launchCommonText.nextPage}
          type="button"
          onClick={() => onPageIndexChange?.(pageIndex + 1)}
        >
          <ChevronRight aria-hidden="true" size={17} />
        </button>
      </span>
    </nav>
  );
}
