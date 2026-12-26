import { Pagination } from "../Pagination.js";
import { launchCommonText } from "../i18n/launchCommonText.js";
import { resultText } from "../i18n/resultText.js";
import type { LaunchResultPage } from "../m1Workspace.js";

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

  const change = loading ? undefined : onPageIndexChange;
  return (
    <Pagination
      className="launches-results-pagination"
      label={resultText.testResultPages}
      offset={page.offset}
      returned={page.returned}
      total={page.total}
      previousLabel={resultText.previousPageOfResults}
      nextLabel={resultText.nextPageOfResults}
      previousTitle={launchCommonText.previousPage}
      nextTitle={launchCommonText.nextPage}
      onPrevious={change && pageIndex > 0 ? () => change(pageIndex - 1) : undefined}
      onNext={change && page.hasMore ? () => change(pageIndex + 1) : undefined}
      size={{
        label: resultText.resultsPerPage,
        value: pageSize,
        onChange: loading ? undefined : onPageSizeChange
      }}
    />
  );
}
