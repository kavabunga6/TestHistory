import { commonText } from "../i18n/commonText.js";
import { defectsText } from "../i18n/defectsText.js";
import { useLayoutEffect, useRef } from "react";
import { AlertCircle, Bug, CheckCircle2 } from "lucide-react";
import {
  formatDefectStatus,
  formatDefectId,
  shortKey,
  type DefectSummary
} from "./DefectsReferenceModel.js";

export function DefectList({
  visibleDefects,
  page,
  selectedId,
  highlightSelection,
  searchingPage,
  onSelect
}: {
  visibleDefects: DefectSummary[];
  page: number;
  selectedId: string | undefined;
  highlightSelection: boolean;
  searchingPage: boolean;
  onSelect: (id: string) => void;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  const visibleDefectIds = visibleDefects.map((defect) => defect.id).join("|");

  useLayoutEffect(() => {
    const list = listRef.current;
    const selectedRow = list?.querySelector<HTMLElement>('button[aria-pressed="true"]');
    if (list === null || selectedRow === null || selectedRow === undefined) return;

    const centerSelection = () => {
      // Allow the final row to sit in the middle instead of pinning it against pagination.
      list.style.paddingBottom = "0px";
      const listBounds = list.getBoundingClientRect();
      const rowBounds = selectedRow.getBoundingClientRect();
      const rowTop = rowBounds.top - listBounds.top + list.scrollTop;
      const desiredScroll = rowTop - (list.clientHeight - selectedRow.clientHeight) / 2;
      const availableScroll = list.scrollHeight - list.clientHeight;
      list.style.paddingBottom = `${Math.max(0, Math.ceil(desiredScroll - availableScroll + 8))}px`;
      list.scrollTop = Math.max(0, desiredScroll);

      const firstVisibleRow = Array.from(
        list.querySelectorAll<HTMLElement>(".defects-reference-row")
      ).find((row) => row.getBoundingClientRect().bottom > listBounds.top);
      if (firstVisibleRow === undefined) return;
      const adjustment = firstVisibleRow.getBoundingClientRect().top - listBounds.top;
      if (
        adjustment < 0 &&
        selectedRow.getBoundingClientRect().bottom - adjustment < listBounds.bottom - 12
      ) {
        list.scrollTop += adjustment;
      }
    };

    centerSelection();
    let cancelled = false;
    void document.fonts?.ready.then(() => {
      if (!cancelled) centerSelection();
    });
    return () => {
      cancelled = true;
      list.style.paddingBottom = "0px";
    };
  }, [page, selectedId, visibleDefectIds]);

  return (
    <div className="defects-reference-list" ref={listRef}>
      {visibleDefects.map((defect) => (
        <button
          aria-pressed={highlightSelection && selectedId === defect.id}
          aria-label={`${defect.title}, ${formatDefectStatus(defect.status)}, ${defect.id}`}
          className={`defects-reference-row ${highlightSelection && selectedId === defect.id ? "selected" : ""}`}
          key={defect.id}
          type="button"
          onClick={() => onSelect(defect.id)}
        >
          <span
            className={`defects-reference-list-status ${defect.status}`}
            title={formatDefectStatus(defect.status)}
            aria-hidden="true"
          >
            {defect.status === "closed" ? <CheckCircle2 size={17} /> : <AlertCircle size={17} />}
          </span>
          <span className="defects-reference-row-copy">
            <strong title={defect.title}>{defect.title}</strong>
            <small title={[defect.id, ...defect.affectedTestIds].join(" · ")}>
              #{formatDefectId(defect.id)}
              {defect.affectedTestIds.length > 0
                ? ` · ${defect.affectedTestIds.slice(0, 2).map(shortKey).join(", ")}${
                    defect.affectedTestIds.length > 2
                      ? ` +${defect.affectedTestIds.length - 2}`
                      : ""
                  }`
                : " " + defectsText.noLinkedTestCases}
            </small>
          </span>
        </button>
      ))}

      {visibleDefects.length === 0 ? (
        <div className="defects-reference-list-empty">
          <Bug size={18} />
          <strong>{defectsText.noDefectsFound}</strong>
          <span>
            {searchingPage
              ? commonText.noMatchesOnPageTry
              : defectsText.changeSearchSeeRelatedDefects}
          </span>
        </div>
      ) : null}
    </div>
  );
}
