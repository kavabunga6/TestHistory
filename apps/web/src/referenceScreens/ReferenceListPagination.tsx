import { Pagination, listPageSizes } from "../Pagination.js";
import { workspaceText } from "../i18n/workspaceText.js";
import { useState } from "react";

export type ReferenceListPageSize = (typeof listPageSizes)[number];

export type ReferenceListPage = {
  limit: number;
  offset: number;
  returned: number;
  total: number;
};

export function referenceListPageSize(value: number): ReferenceListPageSize {
  return listPageSizes.find((size) => size === value) ?? listPageSizes[0];
}

type PageNavigation = { context: string; page: number };

export function useReferenceListPagination({
  context,
  count,
  selectedIndex
}: {
  context: string;
  count: number;
  selectedIndex: number;
}) {
  const [pageSize, setPageSize] = useState<ReferenceListPageSize>(listPageSizes[0]);
  const [navigation, setNavigation] = useState<PageNavigation>();
  const pageContext = `${context}\u0000${pageSize}`;
  const pageCount = Math.max(1, Math.ceil(count / pageSize));
  const initialPage = selectedIndex >= 0 ? Math.floor(selectedIndex / pageSize) : 0;
  const page = Math.min(
    Math.max(navigation?.context === pageContext ? navigation.page : initialPage, 0),
    pageCount - 1
  );

  return {
    page,
    pageSize,
    setPage: (nextPage: number) => setNavigation({ context: pageContext, page: nextPage }),
    setPageSize
  };
}

export function ReferenceListPagination({
  count,
  label,
  offset,
  onPageChange,
  onPageSizeChange,
  page,
  pageSize,
  returned
}: {
  count: number;
  label: string;
  offset?: number | undefined;
  onPageChange: (page: number) => void;
  onPageSizeChange: (pageSize: ReferenceListPageSize) => void;
  page: number;
  pageSize: ReferenceListPageSize;
  returned?: number | undefined;
}) {
  return (
    <Pagination
      className="reference-list-pagination"
      label={workspaceText.listNavigation(label)}
      offset={offset ?? page * pageSize}
      returned={returned ?? pageSize}
      total={count}
      previousLabel={workspaceText.previousPage(label)}
      nextLabel={workspaceText.nextPage(label)}
      onPrevious={page > 0 ? () => onPageChange(page - 1) : undefined}
      onNext={(page + 1) * pageSize < count ? () => onPageChange(page + 1) : undefined}
      size={{
        label: workspaceText.itemsPerPage(label),
        value: pageSize,
        onChange: (value) => onPageSizeChange(referenceListPageSize(value))
      }}
    />
  );
}
