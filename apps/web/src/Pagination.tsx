import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { type ReactNode } from "react";
import { commonText } from "./i18n/commonText.js";
import { locale } from "./i18n/language.js";
import { workspaceText } from "./i18n/workspaceText.js";
import "./Pagination.css";

export const listPageSizes = [25, 50, 100] as const;

type PageActions = {
  previousLabel: string;
  nextLabel: string;
  previousTitle?: string;
  nextTitle?: string;
  onPrevious: (() => void) | undefined;
  onNext: (() => void) | undefined;
};

type SizeControl = {
  label: string;
  value: number;
  options?: readonly number[];
  onChange: ((size: number) => void) | undefined;
};

type PaginationProps = PageActions & {
  className?: string;
  label: string;
  offset: number;
  returned: number;
  total?: number | undefined;
  size?: SizeControl;
};

function PageArrows({
  previousLabel,
  nextLabel,
  previousTitle,
  nextTitle,
  onPrevious,
  onNext,
  children
}: PageActions & { children?: ReactNode }) {
  return (
    <div className="pagination__actions">
      <button
        type="button"
        aria-label={previousLabel}
        title={previousTitle ?? previousLabel}
        disabled={!onPrevious}
        onClick={onPrevious}
      >
        <ChevronLeft size={16} aria-hidden="true" />
      </button>
      {children}
      <button
        type="button"
        aria-label={nextLabel}
        title={nextTitle ?? nextLabel}
        disabled={!onNext}
        onClick={onNext}
      >
        <ChevronRight size={16} aria-hidden="true" />
      </button>
    </div>
  );
}

function PageSizeSelect({ label, value, options = listPageSizes, onChange }: SizeControl) {
  return (
    <label className="pagination__size">
      <span>{commonText.perPage}</span>
      <select
        aria-label={label}
        value={value}
        disabled={!onChange}
        onChange={(event) => onChange?.(Number(event.currentTarget.value))}
      >
        {options.map((size) => (
          <option key={size} value={size}>
            {size}
          </option>
        ))}
      </select>
      <ChevronDown size={16} aria-hidden="true" />
    </label>
  );
}

export function Pagination({
  className,
  label,
  offset,
  returned,
  total,
  size,
  ...actions
}: PaginationProps) {
  const end = Math.min(offset + returned, total ?? Infinity);
  const first = end > offset ? offset + 1 : 0;
  const last = first ? end : 0;

  return (
    <nav
      className={["pagination", className].filter(Boolean).join(" ")}
      aria-label={label}
      data-page-size={size?.value}
      data-total={total}
    >
      {size && <PageSizeSelect {...size} />}
      <span className="pagination__range" aria-live="polite">
        {first.toLocaleString(locale)}–{last.toLocaleString(locale)}
        {total !== undefined && (
          <>
            {" "}
            {commonText.of} {total.toLocaleString(locale)}
          </>
        )}
      </span>
      <PageArrows {...actions} />
    </nav>
  );
}

// Fixed-size directories know the total. Server history uses the exact next offset it returns.
export function OffsetPagination({
  label,
  offset,
  limit,
  total,
  returned = limit,
  nextOffset = total !== undefined && offset + limit < total ? offset + limit : undefined,
  previousLabel = commonText.previous,
  nextLabel = commonText.next,
  onChange
}: {
  label: string;
  offset: number;
  limit: number;
  total?: number;
  returned?: number;
  nextOffset?: number | undefined;
  previousLabel?: string;
  nextLabel?: string;
  onChange: (offset: number) => void;
}) {
  if (!offset && nextOffset === undefined) return null;
  return (
    <Pagination
      label={workspaceText.listNavigation(label)}
      offset={offset}
      returned={returned}
      total={total}
      previousLabel={previousLabel}
      nextLabel={nextLabel}
      onPrevious={offset > 0 ? () => onChange(Math.max(0, offset - limit)) : undefined}
      onNext={nextOffset !== undefined ? () => onChange(nextOffset) : undefined}
    />
  );
}

export function ItemPagination({
  className,
  label,
  position,
  total,
  ...actions
}: PageActions & { className: string; label: string; position: number; total: number }) {
  return (
    <nav className={"pagination pagination--compact " + className} aria-label={label}>
      <PageArrows {...actions}>
        <span className="pagination__range" aria-live="polite">
          {position.toLocaleString(locale)} {commonText.of} {total.toLocaleString(locale)}
        </span>
      </PageArrows>
    </nav>
  );
}
