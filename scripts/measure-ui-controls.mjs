// Measurements run in Chromium after the font and responsive layout have settled.
// One CSS pixel allows subpixel rounding at non-integer device scales.
export async function measureControls(locator, kind) {
  return locator.evaluate(async (root, kind) => {
    await document.fonts.ready;
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const bounds = (node) => node.getBoundingClientRect();
    const box = bounds(root);
    const problems = [];
    const check = (condition, name) => {
      if (!condition) problems.push(name);
    };
    const near = (a, b) => Math.abs(a - b) <= 1;
    const contains = (outer, inner) =>
      inner.left >= outer.left - 1 &&
      inner.right <= outer.right + 1 &&
      inner.top >= outer.top - 1 &&
      inner.bottom <= outer.bottom + 1;
    const aligned = (a, b) => near(a.top, b.top) && near(a.bottom, b.bottom);
    const fit = (node, name) => {
      check(node.scrollWidth <= node.clientWidth + 1, name + " horizontal overflow");
      check(node.scrollHeight <= node.clientHeight + 1, name + " vertical overflow");
    };
    const icon = (button, centered) => {
      const graphic = button.querySelector("svg");
      const b = bounds(button);
      check(b.width > 0 && b.height > 0 && !!graphic, "missing button or icon");
      if (!graphic) return;
      const g = bounds(graphic);
      check(
        g.width > 0 && contains(b, g) && near(b.top + b.height / 2, g.top + g.height / 2),
        "misaligned icon"
      );
      if (centered) check(near(b.left + b.width / 2, g.left + g.width / 2), "off-center icon");
      fit(button, "button");
    };
    check(box.width > 0 && box.height > 0, "hidden control");
    check(box.left >= -1 && box.right <= innerWidth + 1, "outside viewport horizontally");

    if (kind === "copy") {
      check(
        root.type === "button" && root.getAttribute("aria-label")?.trim(),
        "missing copy label"
      );
      icon(root, root.matches(".copy-button--icon"));
      const id = root.closest(".reference-result-id-copy")?.querySelector("code");
      if (id) {
        const label = bounds(id);
        check(
          label.width >= parseFloat(getComputedStyle(id).fontSize) * 2 &&
            (label.right <= box.left + 1 || label.bottom <= box.top + 1),
          "hidden or overlapping identifier"
        );
      }
    } else if (kind === "pager") {
      fit(root, "pagination");
      const buttons = [...root.querySelectorAll(".pagination__actions button")];
      check(buttons.length === 2 && !!root.getAttribute("aria-label"), "missing page navigation");
      const [prev, next] = buttons.map(bounds);
      check(
        aligned(prev, next) && prev.right <= next.left && near(prev.width, next.width),
        "arrow alignment"
      );
      for (const button of buttons) {
        check(
          contains(box, bounds(button)) && button.getAttribute("aria-label")?.trim(),
          "unreachable arrow"
        );
        icon(button, true);
      }
      const range = root.querySelector(".pagination__range");
      const r = bounds(range);
      check(
        range.textContent.trim() &&
          contains(box, r) &&
          (r.bottom <= prev.top + 1 ||
            r.top >= prev.bottom - 1 ||
            r.right <= prev.left + 1 ||
            (r.left >= prev.right - 1 && r.right <= next.left + 1)),
        "overlapping page range"
      );
      const select = root.querySelector(".pagination__size select");
      if (select) {
        const s = bounds(select);
        const g = bounds(root.querySelector(".pagination__size svg"));
        check(contains(box, s) && near(prev.height, s.height), "page size height");
        check(
          contains(s, g) &&
            g.width >= 14 &&
            s.right - g.right >= 10 &&
            near(g.top + g.height / 2, s.top + s.height / 2),
          "page size chevron"
        );
        check(s.right <= prev.left + 1 && aligned(s, prev), "page size alignment");
      }
    } else {
      check(box.top >= -1 && box.bottom <= innerHeight + 1, "outside viewport vertically");
      const part = (selector) =>
        [...root.querySelectorAll(selector)].find((node) => node.closest(".modal-dialog") === root);
      const header = part("header,.modal-dialog__header");
      const footer = part(
        ":is(.modal-dialog,.modal-dialog__form) > :is(footer,.modal-dialog__footer)"
      );
      const close = header?.querySelector(".modal-dialog__close");
      if (close) {
        icon(close, true);
        check(contains(bounds(header), bounds(close)), "close button outside header");
      }
      check(!!header && contains(box, bounds(header)), "header not visible");
      if (footer) {
        const f = bounds(footer);
        check(contains(box, f) && f.top >= bounds(header).bottom - 1, "footer not visible");
        const actions = [...footer.querySelectorAll("button")].filter(
          (button) => bounds(button).width
        );
        for (const [i, button] of actions.entries()) {
          fit(button, "dialog action");
          const a = bounds(button);
          check(contains(f, a), "action outside footer");
          for (const other of actions.slice(0, i)) {
            const b = bounds(other);
            if (a.bottom <= b.top + 1 || b.bottom <= a.top + 1) continue;
            check(
              aligned(a, b) && (a.right <= b.left + 1 || b.right <= a.left + 1),
              "staggered or overlapping actions"
            );
          }
        }
      }
      const body = part(".modal-dialog__body");
      if (body) {
        check(bounds(body).height > 0 && contains(box, bounds(body)), "body clipped");
        check(body.scrollWidth <= body.clientWidth + 1, "body horizontal overflow");
        for (const action of body.querySelectorAll(".board-edit-actions button")) {
          fit(action, "widget query action");
        }
      }
    }
    return [...new Set(problems)];
  }, kind);
}
