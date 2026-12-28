import { AlertCircle, Inbox, RefreshCw, type LucideIcon } from "lucide-react";
import { useCallback, useState, type ReactNode } from "react";
import { Pagination } from "../Pagination.js";
import { commonText } from "../i18n/commonText.js";
import { locale } from "../i18n/language.js";
import { operationsText } from "../i18n/operationsText.js";
import "./Operations.css";

const dateFormat = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" });
export const formatDate = (date?: string) =>
  date && Number.isFinite(Date.parse(date))
    ? dateFormat.format(new Date(date))
    : commonText.unspecified;

export function ListToolbar({
  icon: Icon,
  title,
  total,
  children
}: {
  icon: LucideIcon;
  title: string;
  total: number | undefined;
  children: ReactNode;
}) {
  return (
    <header className="operations-row operations-toolbar">
      <h2>
        <Icon size={18} aria-hidden="true" />
        {title}
        {total !== undefined && ` (${total})`}
      </h2>
      <div className="operations-controls">{children}</div>
    </header>
  );
}

export function ReadMessage({
  error,
  refresh
}: {
  error?: string | undefined;
  refresh: () => void;
}) {
  return (
    <div className="management-empty" role={error ? "alert" : "status"}>
      {error ? <AlertCircle aria-hidden="true" /> : <RefreshCw aria-hidden="true" />}
      <strong>{error ?? commonText.loadingProgress}</strong>
      {error && (
        <button type="button" className="management-action" onClick={refresh}>
          {commonText.retryLoading}
        </button>
      )}
    </div>
  );
}

export function EmptyPanel({
  children,
  reset
}: {
  children: ReactNode;
  reset?: (() => void) | undefined;
}) {
  return (
    <div className="management-empty" role="status">
      <Inbox aria-hidden="true" />
      <strong>{reset ? operationsText.noMatches : children}</strong>
      {reset && (
        <button type="button" className="management-action" onClick={reset}>
          {operationsText.reset}
        </button>
      )}
    </div>
  );
}

export function RefreshAction({ loading, refresh }: { loading: boolean; refresh: () => void }) {
  return (
    <button
      type="button"
      className="management-action operations-refresh"
      aria-label={commonText.refresh}
      title={commonText.refresh}
      disabled={loading}
      onClick={refresh}
    >
      <RefreshCw size={16} aria-hidden="true" />
      <span>{commonText.refresh}</span>
    </button>
  );
}

export function OperationsFilter<T extends string>({
  label,
  value,
  choices,
  onChange,
  all = commonText.all,
  disabled = false
}: {
  label: string;
  value: T | "";
  choices: Record<T, string>;
  onChange: (value: T | "") => void;
  all?: string;
  disabled?: boolean;
}) {
  return (
    <label>
      <span className="operations-filter-label">{label}</span>
      <select
        className="th-select"
        title={value ? choices[value as T] : all}
        disabled={disabled}
        value={value}
        onChange={(event) => onChange(event.currentTarget.value as T | "")}
      >
        <option value="">{all}</option>
        {(Object.keys(choices) as T[]).map((key) => (
          <option key={key} value={key}>
            {choices[key]}
          </option>
        ))}
      </select>
    </label>
  );
}

export function useOperationsPage(sizes?: readonly number[]) {
  const [offset, setOffset] = useState(0);
  const [limit, setLimit] = useState(sizes?.[0] ?? 25);
  const reset = useCallback(() => setOffset(0), []);
  function controls(
    label: string,
    page: { items: unknown[]; total: number },
    returned = page.items.length
  ) {
    if (!page.total && !offset) return null;
    return (
      <Pagination
        className="operations-pagination"
        label={label}
        offset={offset}
        total={page.total}
        returned={returned}
        previousLabel={commonText.previous}
        nextLabel={commonText.next}
        onPrevious={offset ? () => setOffset(Math.max(0, offset - limit)) : undefined}
        onNext={offset + limit < page.total ? () => setOffset(offset + limit) : undefined}
        size={{
          label: commonText.perPage,
          value: limit,
          ...(sizes && { options: sizes }),
          onChange: (size) => {
            setLimit(size);
            reset();
          }
        }}
      />
    );
  }
  return {
    query: new URLSearchParams({ limit: String(limit), offset: String(offset) }),
    reset,
    controls
  };
}

export function Facts({ children }: { children: ReactNode }) {
  return <dl className="operations-facts">{children}</dl>;
}
export function Fact({
  label,
  children,
  note,
  icon: Icon
}: {
  label: string;
  children: ReactNode;
  note?: ReactNode;
  icon?: LucideIcon;
}) {
  return (
    <div>
      <dt className="typography-role-meta">
        {Icon && <Icon aria-hidden="true" size={16} />}
        {label}
      </dt>
      <dd>{children}</dd>
      {note && <dd className="operations-note">{note}</dd>}
    </div>
  );
}
