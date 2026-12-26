// Run after fonts load and ResizeObserver has revealed the current item.
// Return stable positions for checks that change the selection without resizing the row.
export async function measureTabs(nav, expectedFonts) {
  return nav.evaluate(async (row, fonts) => {
    await document.fonts.ready;
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const bounds = row.getBoundingClientRect();
    const bar = row.parentElement;
    const frame = bar.getBoundingClientRect();
    const buttons = Array.from(row.querySelectorAll(":scope > :is(button, a)"));
    const selected = row.querySelectorAll('[aria-current="page"], [aria-selected="true"]');
    const fail = (message) => {
      throw new Error(row.getAttribute("aria-label") + " at " + innerWidth + "px: " + message);
    };
    if (
      frame.left < -1 ||
      frame.right > innerWidth + 1 ||
      bounds.width <= 0 ||
      bounds.left < frame.left - 1 ||
      bounds.right > frame.right + 1 ||
      bounds.top < frame.top - 1 ||
      bounds.bottom > frame.bottom + 1
    ) {
      fail("Tab bar exceeds the available space " + JSON.stringify(frame));
    }
    if (
      buttons.length < 2 ||
      buttons.some((item) => !item.matches(".screen-tabs__item")) ||
      selected.length !== 1 ||
      row.querySelectorAll(".active").length !== 1
    ) {
      fail("Expected one current tab in a shared navigation row");
    }
    const overflowing = row.scrollWidth > row.clientWidth;
    const arrows = bar.querySelectorAll(".screen-tabs__scroll");
    if (arrows.length !== (overflowing ? 2 : 0)) fail("Incorrect scroll controls");
    const first = buttons[0].getBoundingClientRect();
    const active = selected[0];
    const selection = active.getBoundingClientRect();
    const marker = getComputedStyle(active, "::after");
    const markerWidth = parseFloat(marker.width);
    const inset = parseFloat(getComputedStyle(active).paddingLeft);
    if (
      !active.matches(".active") ||
      getComputedStyle(active).opacity !== "1" ||
      selection.left < bounds.left - 1 ||
      selection.right > bounds.right + 1 ||
      !Number.isFinite(markerWidth) ||
      Math.abs(markerWidth - (selection.width - 2 * inset)) > 1 ||
      parseFloat(marker.left) !== inset ||
      parseFloat(marker.bottom) !== 0 ||
      parseFloat(marker.borderTopWidth) !== 3 ||
      marker.content === "none" ||
      marker.display === "none" ||
      getComputedStyle(active).backgroundColor !== "rgba(0, 0, 0, 0)"
    ) {
      fail("Active tab is clipped or has the wrong indicator: " + active.textContent);
    }

    return buttons.map((button, index) => {
      const box = button.getBoundingClientRect();
      const gap = index ? box.left - buttons[index - 1].getBoundingClientRect().right : 0;
      const content = document.createRange();
      content.selectNodeContents(button);
      const contentWidth = content.getBoundingClientRect().width;
      if (
        Math.abs(box.top - first.top) > 1 ||
        Math.abs(box.bottom - first.bottom) > 1 ||
        Math.abs(box.height - bounds.height) > 1 ||
        gap < 0 ||
        gap > 8 ||
        box.height < 44 ||
        button.scrollWidth > button.clientWidth + 1 ||
        button.scrollHeight > button.clientHeight + 1 ||
        (!overflowing && Math.abs(box.width - contentWidth - 2 * inset) > 1)
      ) {
        fail(
          "Misaligned tab " +
            button.textContent +
            " " +
            JSON.stringify(box) +
            ", content width " +
            contentWidth
        );
      }
      const whole = box.left >= bounds.left - 1 && box.right <= bounds.right + 1;
      if ((getComputedStyle(button).opacity !== "0") !== whole) {
        fail("Partially shown or hidden label: " + button.textContent);
      }
      const badge = button.querySelector(".typography-role-meta");
      if (
        fonts &&
        (parseFloat(getComputedStyle(button).fontSize) !== fonts.heading ||
          (badge && parseFloat(getComputedStyle(badge).fontSize) !== fonts.meta))
      ) {
        fail("Wrong font size for " + button.textContent);
      }
      for (const child of button.children) {
        const rect = child.getBoundingClientRect();
        if (
          rect.width &&
          (Math.abs(rect.top + rect.height / 2 - box.top - box.height / 2) > 1 ||
            rect.left < box.left - 1 ||
            rect.right > box.right + 1)
        ) {
          fail("Misaligned icon or counter: " + button.textContent);
        }
      }
      return [box.left, box.width];
    });
  }, expectedFonts);
}
