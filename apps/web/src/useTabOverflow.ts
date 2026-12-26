import { useLayoutEffect, useRef, useState } from "react";

type VisibleRange = { first: number; last: number };
export type TabDirection = "previous" | "next";

function reveal(row: HTMLElement, target: Element, page?: TabDirection) {
  const view = row.getBoundingClientRect();
  const box = target.getBoundingClientRect();
  if (!page && box.left >= view.left - 1 && box.right <= view.right + 1) return;
  const padding = parseFloat(getComputedStyle(row).paddingLeft);
  // Fit as many previous tabs as possible without cutting the selected label.
  let start = target;
  if (page === "previous" || (!page && box.right > view.right)) {
    while (
      start.previousElementSibling &&
      box.right - start.previousElementSibling.getBoundingClientRect().left <= view.width - padding
    ) {
      start = start.previousElementSibling;
    }
  }
  row.scrollLeft += start.getBoundingClientRect().left - view.left - padding;
}

export function useTabOverflow(activeId: string, count: number, sticky = false) {
  const barRef = useRef<HTMLDivElement>(null);
  const navRef = useRef<HTMLDivElement>(null);
  const [overflow, setOverflow] = useState(false);
  const [range, setRange] = useState<VisibleRange>({ first: 0, last: count - 1 });

  function updateRange() {
    const row = navRef.current;
    if (!row) return;
    const view = row.getBoundingClientRect();
    let first = -1;
    let last = -1;
    Array.from(row.children).forEach((tab, index) => {
      const box = tab.getBoundingClientRect();
      if (box.left >= view.left - 1 && box.right <= view.right + 1) {
        if (first === -1) first = index;
        last = index;
      }
    });
    // While swiping between two very wide tabs, keep the moving labels visible.
    setRange((prev) => (prev.first === first && prev.last === last ? prev : { first, last }));
  }

  function revealActive() {
    const nav = navRef.current;
    if (!nav || nav.scrollWidth <= nav.clientWidth) return;
    const active = nav.querySelector(".active");
    if (active) reveal(nav, active);
  }

  useLayoutEffect(() => {
    const bar = barRef.current;
    const nav = navRef.current;
    if (!nav || !bar) return;
    const scrollParent = sticky ? bar.parentElement : null;
    const align = () => {
      // Ignore the width occupied by the arrows when deciding if we still need them.
      const arrows = bar.querySelectorAll<HTMLElement>(".screen-tabs__scroll");
      const reserved = Array.from(arrows).reduce((sum, arrow) => sum + arrow.offsetWidth, 0);
      setOverflow(nav.scrollWidth > nav.clientWidth + reserved);
      revealActive();
      updateRange();
      scrollParent?.style.setProperty("--screen-tabs-height", bar.offsetHeight + "px");
    };
    align();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(align);
    if (observer) {
      observer.observe(bar);
      observer.observe(nav);
      for (const tab of Array.from(nav.children)) observer.observe(tab);
    } else {
      window.addEventListener("resize", align);
    }
    return () => {
      observer?.disconnect();
      if (!observer) window.removeEventListener("resize", align);
      scrollParent?.style.removeProperty("--screen-tabs-height");
    };
  }, [activeId, count, overflow, sticky]);

  function isClipped(index: number) {
    return overflow && range.first >= 0 && (index < range.first || index > range.last);
  }

  function canScroll(direction: TabDirection) {
    return direction === "previous" ? range.first > 0 : range.last >= 0 && range.last < count - 1;
  }

  function scrollPage(direction: TabDirection) {
    const row = navRef.current;
    if (!row) return;
    const target = row.children[direction === "previous" ? range.first - 1 : range.last + 1];
    if (target) reveal(row, target, direction);
  }

  return {
    barRef,
    navRef,
    overflow,
    canScroll,
    isClipped,
    scrollPage,
    updateRange,
    reveal,
    revealActive
  };
}
