import { ChevronDown, ChevronLeft, ChevronRight, type LucideIcon } from "lucide-react";
import { useEffect, useRef, type KeyboardEvent } from "react";
import { commonText } from "./i18n/commonText.js";
import { locale } from "./i18n/language.js";
import { useTabOverflow, type TabDirection } from "./useTabOverflow.js";
import "./ScreenTabs.css";

type ScreenTab<Id extends string> = {
  id: Id;
  label: string;
  icon: LucideIcon;
  count?: number | undefined;
  disabled?: boolean | undefined;
  title?: string | undefined;
  ariaLabel?: string | undefined;
  tabId?: string;
  panelId?: string;
  pickerLabel?: string;
};

type Picker = { label: string; title: string };

type ButtonTabs<Id extends string> = {
  items: readonly (ScreenTab<Id> & { href?: never })[];
  onSelect: (id: Id) => void;
  mode?: "navigation" | "pressed" | "tablist";
  picker?: Picker;
};

type LinkTabs<Id extends string> = {
  items: readonly (ScreenTab<Id> & { href: string })[];
  onSelect?: never;
  mode?: "navigation";
  picker?: never;
};

type Props<Id extends string> = (LinkTabs<Id> | ButtonTabs<Id>) & {
  label: string;
  className: string;
  wrapperClassName?: string;
  activeId: Id;
  sticky?: boolean;
};

function moveTabFocus(event: KeyboardEvent<HTMLElement>) {
  if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
  const tabs = Array.from(
    event.currentTarget.querySelectorAll<HTMLButtonElement>("button:enabled")
  );
  if (!tabs.length) return;
  event.preventDefault();
  const index = tabs.findIndex((tab) => tab === event.target);
  const delta = event.key === "ArrowLeft" ? -1 : 1;
  const next =
    event.key === "Home"
      ? 0
      : event.key === "End"
        ? tabs.length - 1
        : (index + delta + tabs.length) % tabs.length;
  tabs[next]?.focus({ preventScroll: true });
  tabs[next]?.click();
}

export function ScreenTabs<Id extends string>({
  label,
  className,
  wrapperClassName,
  activeId,
  items,
  onSelect,
  mode = "navigation",
  picker,
  sticky
}: Props<Id>) {
  const scroll = useTabOverflow(activeId, items.length, sticky);
  const tablist = mode === "tablist";
  const List = tablist ? "div" : "nav";

  function scrollButton(direction: TabDirection) {
    const left = direction === "previous";
    const Icon = left ? ChevronLeft : ChevronRight;
    return (
      <button
        type="button"
        className="screen-tabs__scroll"
        aria-label={left ? commonText.scrollTabsLeft : commonText.scrollTabsRight}
        title={left ? commonText.previousTabs : commonText.nextTabs}
        disabled={!scroll.canScroll(direction)}
        onClick={() => scroll.scrollPage(direction)}
      >
        <Icon size={17} aria-hidden="true" />
      </button>
    );
  }

  return (
    <div
      className={["screen-tabs-bar", wrapperClassName].filter(Boolean).join(" ")}
      ref={scroll.barRef}
    >
      {scroll.overflow && scrollButton("previous")}
      <List
        className={className + " screen-tabs"}
        ref={scroll.navRef}
        aria-label={label}
        role={tablist ? "tablist" : undefined}
        onKeyDown={tablist ? moveTabFocus : undefined}
        onScroll={scroll.updateRange}
        onFocus={(event) => scroll.reveal(event.currentTarget, event.target)}
      >
        {items.map((item, index) => {
          const { id, icon: Icon, count } = item;
          const active = activeId === id;
          const shared = {
            className: active ? "screen-tabs__item active" : "screen-tabs__item",
            title: item.title,
            "data-tab-id": id,
            "data-clipped": scroll.isClipped(index) || undefined,
            "aria-label": item.ariaLabel,
            "aria-current": active && !tablist ? ("page" as const) : undefined
          };
          const content = (
            <>
              <Icon size={16} aria-hidden="true" />
              {item.label}
              {count !== undefined && (
                <span className="typography-role-meta">{count.toLocaleString(locale)}</span>
              )}
            </>
          );
          return item.href !== undefined ? (
            <a key={id} {...shared} href={item.href}>
              {content}
            </a>
          ) : (
            <button
              key={id}
              {...shared}
              type="button"
              disabled={item.disabled}
              id={item.tabId}
              aria-pressed={mode === "pressed" ? active : undefined}
              role={tablist ? "tab" : undefined}
              aria-controls={item.panelId}
              aria-selected={tablist ? active : undefined}
              tabIndex={tablist ? (active ? 0 : -1) : undefined}
              onClick={() => onSelect?.(id)}
            >
              {content}
            </button>
          );
        })}
      </List>
      {scroll.overflow && scrollButton("next")}
      {picker && (
        <SectionPicker
          {...picker}
          items={items}
          activeId={activeId}
          onSelect={(id) => {
            if (id === activeId) scroll.revealActive();
            onSelect(id);
          }}
        />
      )}
    </div>
  );
}

function SectionPicker<Id extends string>({
  items,
  activeId,
  label,
  title,
  onSelect
}: Picker & Pick<ButtonTabs<Id>, "items" | "onSelect"> & { activeId: Id }) {
  const pickerRef = useRef<HTMLDetailsElement>(null);
  function close(focus: boolean) {
    const picker = pickerRef.current;
    if (!picker) return;
    picker.open = false;
    if (focus) picker.querySelector("summary")?.focus();
  }
  useEffect(() => {
    const outside = (e: PointerEvent) => {
      const picker = pickerRef.current;
      if (picker?.open && e.target instanceof Node && !picker.contains(e.target)) {
        close(picker.contains(document.activeElement));
      }
    };
    const escape = (e: globalThis.KeyboardEvent) => {
      if (!pickerRef.current?.open || e.key !== "Escape") return;
      e.preventDefault();
      close(true);
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, []);
  return (
    <details className="screen-tabs__picker" ref={pickerRef}>
      <summary tabIndex={0} title={title} aria-label={commonText.sections}>
        <span>{commonText.sections}</span>
        <ChevronDown size={16} aria-hidden="true" />
      </summary>
      <div role="group" aria-label={label}>
        {items.map((item) => (
          <button
            key={item.id}
            type="button"
            disabled={item.disabled}
            title={item.title}
            aria-current={activeId === item.id ? "page" : undefined}
            onClick={() => {
              close(true);
              onSelect(item.id);
            }}
          >
            <span>{item.pickerLabel ?? item.label}</span>
            {item.count !== undefined && <em>{item.count.toLocaleString(locale)}</em>}
          </button>
        ))}
      </div>
    </details>
  );
}
