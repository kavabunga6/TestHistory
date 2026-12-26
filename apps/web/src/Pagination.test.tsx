// @vitest-environment jsdom

import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ItemPagination, OffsetPagination } from "./Pagination.js";
import { LaunchesResultsPagination } from "./referenceScreens/LaunchesResultsPagination.js";
import { ReferenceListPagination } from "./referenceScreens/ReferenceListPagination.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("shared pagination", () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  function controls() {
    const row = host.querySelector("nav.pagination")!;
    const actions = row.querySelectorAll<HTMLButtonElement>(".pagination__actions button");
    return {
      range: row.querySelector(".pagination__range")!.textContent,
      select: row.querySelector("select"),
      previous: actions[0]!,
      next: actions[1]!
    };
  }

  it("shows exact ranges and disables boundaries for every list page size", () => {
    for (const size of [25, 50, 100] as const) {
      for (const count of [0, 1, size - 1, size, size + 1, size * 2, size * 3 + 2]) {
        const ids = Array.from({ length: count }, (_, index) => index + 1);
        for (let page = 0; page < Math.max(1, Math.ceil(count / size)); page++) {
          const visible = ids.slice(page * size, (page + 1) * size);
          act(() =>
            root.render(
              <ReferenceListPagination
                label="List"
                count={count}
                page={page}
                pageSize={size}
                onPageChange={vi.fn()}
                onPageSizeChange={vi.fn()}
              />
            )
          );
          const { range, previous, next, select } = controls();
          expect(range).toBe(`${visible[0] ?? 0}–${visible.at(-1) ?? 0} из ${count}`);
          expect(previous.disabled).toBe(page === 0);
          expect(next.disabled).toBe(!count || visible.at(-1) === count);
          expect(select?.value).toBe(String(size));
        }
      }
    }
  });

  it("uses server availability, loading state and callbacks for result pages", () => {
    for (const loading of [false, true]) {
      for (const hasMore of [false, true]) {
        for (const enabled of [false, true]) {
          const onPage = vi.fn();
          const onSize = vi.fn();
          const page = {
            offset: 25,
            limit: 25,
            total: 100,
            returned: 3,
            cursor: "25",
            nextCursor: hasMore ? "50" : null,
            hasMore
          };
          act(() =>
            root.render(
              <LaunchesResultsPagination
                loading={loading}
                pageIndex={1}
                pageSize={25}
                page={page}
                onPageIndexChange={enabled ? onPage : undefined}
                onPageSizeChange={enabled ? onSize : undefined}
              />
            )
          );
          const { previous, next, range, select } = controls();
          expect(range).toBe("26–28 из 100");
          expect(previous.disabled).toBe(loading || !enabled);
          expect(next.disabled).toBe(loading || !enabled || !hasMore);
          expect(select!.disabled).toBe(loading || !enabled);
          act(() => {
            previous.click();
            next.click();
          });
          expect(onPage.mock.calls).toEqual(
            loading || !enabled ? [] : hasMore ? [[0], [2]] : [[0]]
          );
        }
      }
    }
  });

  it("preserves the server offset when the total is unknown", () => {
    const onChange = vi.fn();
    act(() =>
      root.render(
        <OffsetPagination
          label="History"
          offset={0}
          limit={10}
          returned={6}
          nextOffset={6}
          onChange={onChange}
        />
      )
    );
    expect(controls().range).toBe("1–6");
    expect(controls().select).toBeNull();
    act(() => controls().next.click());
    expect(onChange).toHaveBeenLastCalledWith(6);
    act(() =>
      root.render(
        <OffsetPagination label="History" offset={6} limit={10} returned={1} onChange={onChange} />
      )
    );
    expect(controls().range).toBe("7–7");
    expect(controls().next.disabled).toBe(true);
    act(() => controls().previous.click());
    expect(onChange).toHaveBeenLastCalledWith(0);
  });

  it("exposes adjacent case names without offering a page size", () => {
    const open = vi.fn();
    act(() =>
      root.render(
        <ItemPagination
          label="Cases"
          className="case-pager"
          position={1}
          total={2}
          previousLabel="Previous"
          nextLabel="Next"
          nextTitle="Checkout"
          onPrevious={undefined}
          onNext={open}
        />
      )
    );
    const { range, select, previous, next } = controls();
    expect(range).toBe("1 из 2");
    expect(select).toBeNull();
    expect(previous.disabled).toBe(true);
    expect(next.title).toBe("Checkout");
    act(() => next.click());
    expect(open).toHaveBeenCalledOnce();
  });
});
