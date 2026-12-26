import { commonText } from "../i18n/commonText.js";
import { launchCommonText } from "../i18n/launchCommonText.js";
import { locale } from "../i18n/language.js";
import { resultText } from "../i18n/resultText.js";
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import type { TestResult } from "../m1Workspace.js";
import { resultReportTabs, type ResultReportTab } from "./LaunchesReferenceModel.js";

type ScrollState = {
  overflowing: boolean;
  atStart: boolean;
  atEnd: boolean;
  clippedTabs: string[];
};

const compactTabLabels: Partial<Record<ResultReportTab, string>> = {
  history: resultText.history
};

export function ResultTabs({
  activeTab,
  isQuarantined,
  onSelectTab,
  result
}: {
  activeTab: ResultReportTab;
  isQuarantined: boolean;
  onSelectTab: (tab: ResultReportTab) => void;
  result: TestResult;
}) {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const tabsRef = useRef<HTMLElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const allTabsRef = useRef<HTMLDetailsElement>(null);
  const [scrollState, setScrollState] = useState<ScrollState>({
    overflowing: false,
    atStart: true,
    atEnd: true,
    clippedTabs: []
  });

  useEffect(() => {
    const closeOnOutsidePointer = (event: PointerEvent) => {
      const picker = allTabsRef.current;
      if (picker?.open && event.target instanceof Node && !picker.contains(event.target)) {
        const focusWasInside = picker.contains(document.activeElement);
        picker.open = false;
        if (focusWasInside) picker.querySelector<HTMLElement>("summary")?.focus();
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      const picker = allTabsRef.current;
      if (!picker?.open || event.key !== "Escape") return;
      event.preventDefault();
      picker.open = false;
      picker.querySelector<HTMLElement>("summary")?.focus();
    };
    document.addEventListener("pointerdown", closeOnOutsidePointer);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsidePointer);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, []);

  const alignSelectedTab = useCallback(() => {
    const tabs = tabsRef.current;
    const selected = tabs?.querySelector<HTMLElement>('[aria-current="page"]');
    if (tabs === null || tabs === undefined || selected === null || selected === undefined) return;

    const viewport = tabs.getBoundingClientRect();
    const selectedBounds = selected.getBoundingClientRect();
    const edgePadding = 4;
    if (selectedBounds.left < viewport.left + edgePadding) {
      tabs.scrollLeft += selectedBounds.left - viewport.left - edgePadding;
    } else if (selectedBounds.right > viewport.right - edgePadding) {
      tabs.scrollLeft += selectedBounds.right - viewport.right + edgePadding;
    }
  }, []);

  const updateScrollState = useCallback(() => {
    const tabs = tabsRef.current;
    const track = trackRef.current;
    if (tabs === null || track === null) {
      return;
    }

    const styles = getComputedStyle(tabs);
    const horizontalPadding =
      (parseFloat(styles.paddingLeft) || 0) + (parseFloat(styles.paddingRight) || 0);
    const overflowing = track.scrollWidth + horizontalPadding > tabs.clientWidth + 1;
    const viewport = tabs.getBoundingClientRect();
    const clippedTabs = Array.from(track.querySelectorAll<HTMLButtonElement>("button"))
      .filter((button) => {
        if (button.getAttribute("aria-current") === "page") return false;
        const bounds = button.getBoundingClientRect();
        return bounds.left < viewport.left - 1 || bounds.right > viewport.right + 1;
      })
      .map((button) => button.dataset.tabId ?? "");
    const next = {
      overflowing,
      atStart: tabs.scrollLeft <= 1,
      atEnd: tabs.scrollWidth - tabs.clientWidth - tabs.scrollLeft <= 1,
      clippedTabs
    };
    setScrollState((previous) =>
      previous.overflowing === next.overflowing &&
      previous.atStart === next.atStart &&
      previous.atEnd === next.atEnd &&
      previous.clippedTabs.join(",") === next.clippedTabs.join(",")
        ? previous
        : next
    );
  }, []);

  useLayoutEffect(() => {
    alignSelectedTab();
    updateScrollState();
    const wrapper = wrapperRef.current;
    const tabs = tabsRef.current;
    const track = trackRef.current;
    if (wrapper === null || tabs === null || track === null) {
      return;
    }

    const handleResize = () => {
      alignSelectedTab();
      updateScrollState();
    };
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", handleResize);
      return () => window.removeEventListener("resize", handleResize);
    }

    const observer = new ResizeObserver(handleResize);
    observer.observe(wrapper);
    observer.observe(tabs);
    observer.observe(track);
    return () => observer.disconnect();
  }, [alignSelectedTab, updateScrollState]);

  useLayoutEffect(() => {
    alignSelectedTab();
    updateScrollState();
  }, [activeTab, result.id, scrollState.overflowing, alignSelectedTab, updateScrollState]);

  const scrollTabs = (direction: -1 | 1) => {
    const tabs = tabsRef.current;
    const track = trackRef.current;
    if (tabs === null || track === null) {
      return;
    }

    const viewport = tabs.getBoundingClientRect();
    const buttons = Array.from(track.querySelectorAll<HTMLButtonElement>("button"));
    const next =
      direction === 1
        ? buttons.find((button) => button.getBoundingClientRect().right > viewport.right + 1)
        : buttons
            .reverse()
            .find((button) => button.getBoundingClientRect().left < viewport.left - 1);
    if (next === undefined) {
      return;
    }

    const bounds = next.getBoundingClientRect();
    const delta =
      direction === 1 ? bounds.left - viewport.left - 8 : bounds.right - viewport.right + 8;
    tabs.scrollBy({ left: delta, behavior: "smooth" });
  };

  return (
    <div className="launches-reference-result-tabs-wrap" ref={wrapperRef}>
      {scrollState.overflowing ? (
        <button
          className="launches-reference-result-tab-scroll"
          type="button"
          aria-label={launchCommonText.scrollTabsLeft}
          title={resultText.previousTabs}
          disabled={scrollState.atStart}
          onClick={() => scrollTabs(-1)}
        >
          <ChevronLeft size={17} aria-hidden="true" />
        </button>
      ) : null}
      <nav
        className="launches-reference-result-tabs"
        aria-label={resultText.testResultTabs}
        ref={tabsRef}
        onScroll={updateScrollState}
      >
        <div className="launches-reference-result-tabs-track" ref={trackRef}>
          {resultReportTabs.map((tab) => {
            const count = tab.count?.(result);
            const disabled = tab.id === "quarantine" && !isQuarantined;

            return (
              <button
                className={activeTab === tab.id && !disabled ? "active" : ""}
                data-tab-id={tab.id}
                data-clipped={
                  activeTab !== tab.id && scrollState.clippedTabs.includes(tab.id)
                    ? "true"
                    : undefined
                }
                disabled={disabled}
                key={tab.id}
                type="button"
                aria-label={
                  disabled ? resultText.namedResultOutsideQuarantine(tab.label) : undefined
                }
                title={
                  disabled
                    ? resultText.resultNotQuarantine
                    : tab.id === "attachments" && count !== undefined && count > 0
                      ? resultText.attachmentsAcrossResultSteps(count)
                      : tab.label
                }
                aria-current={activeTab === tab.id && !disabled ? "page" : undefined}
                onClick={() => onSelectTab(tab.id)}
                onFocus={(event) => {
                  const viewport = tabsRef.current?.getBoundingClientRect();
                  if (viewport === undefined) return;
                  const bounds = event.currentTarget.getBoundingClientRect();
                  if (bounds.left < viewport.left || bounds.right > viewport.right) {
                    event.currentTarget.scrollIntoView({ inline: "nearest", block: "nearest" });
                  }
                }}
              >
                {compactTabLabels[tab.id] ?? tab.label}
                {count !== undefined && count > 0 ? (
                  <span className="typography-role-meta">{count.toLocaleString(locale)}</span>
                ) : null}
              </button>
            );
          })}
        </div>
      </nav>
      {scrollState.overflowing ? (
        <button
          className="launches-reference-result-tab-scroll"
          type="button"
          aria-label={launchCommonText.scrollTabsRight}
          title={resultText.nextTabs}
          disabled={scrollState.atEnd}
          onClick={() => scrollTabs(1)}
        >
          <ChevronRight size={17} aria-hidden="true" />
        </button>
      ) : null}
      <details className="launches-reference-result-tab-picker" ref={allTabsRef}>
        <summary tabIndex={0} title={resultText.showAllResultTabs}>
          {commonText.sections} <ChevronDown size={15} aria-hidden="true" />
        </summary>
        <div role="group" aria-label={resultText.allResultTabs}>
          {resultReportTabs.map((tab) => {
            const count = tab.count?.(result);
            const disabled = tab.id === "quarantine" && !isQuarantined;
            return (
              <button
                key={tab.id}
                type="button"
                disabled={disabled}
                aria-current={activeTab === tab.id && !disabled ? "page" : undefined}
                title={disabled ? resultText.resultNotQuarantine : tab.label}
                onClick={() => {
                  allTabsRef.current?.removeAttribute("open");
                  allTabsRef.current?.querySelector<HTMLElement>("summary")?.focus();
                  onSelectTab(tab.id);
                }}
              >
                <span>{tab.label}</span>
                {count !== undefined && count > 0 ? <em>{count.toLocaleString(locale)}</em> : null}
              </button>
            );
          })}
        </div>
      </details>
    </div>
  );
}
