// Executed in the page. The workspace must fit even when a nested panel has its own scroll.
export async function inspectStateLayout({ selector, body }) {
  await document.fonts.ready;
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const problems = new Set();
  const box = (node) => node.getBoundingClientRect();
  const visible = (root, query) =>
    [...root.querySelectorAll(query)].filter(
      (node) =>
        box(node).width > 0 &&
        box(node).height > 0 &&
        getComputedStyle(node).visibility !== "hidden"
    );
  const name = (node) =>
    node.tagName + "." + String(node.className || node.name || node.id).slice(0, 70);
  const root = document.querySelector(selector);
  if (!root || box(root).width < 1) return ["missing " + selector];
  if (document.documentElement.scrollWidth > window.innerWidth + 1)
    problems.add("document overflow");
  const font = parseFloat(
    getComputedStyle(document.documentElement).getPropertyValue("--th-font-body")
  );
  if (body !== font) problems.add("font mismatch");
  const area = box(root);
  for (const hint of visible(
    root,
    ".automation-form > label > small, .backup-fields > label > small"
  )) {
    const field = hint.parentElement.querySelector("input, select, textarea");
    if (!field || box(hint).top < box(field).bottom + 4)
      problems.add(name(hint) + " needs a separate row below the control");
    if (box(hint).bottom > box(hint.parentElement).bottom + 1)
      problems.add(name(hint) + " extends below its field group");
  }
  const controlLabels = visible(
    root,
    ".operations-controls select, .operations-controls input[type=search]"
  );
  if (controlLabels.length) {
    const measure = document.createElement("canvas").getContext("2d");
    for (const field of controlLabels) {
      const css = getComputedStyle(field);
      const label = field.selectedOptions?.[0]?.textContent ?? field.placeholder;
      measure.font = css.fontWeight + " " + css.fontSize + " " + css.fontFamily;
      const available =
        box(field).width -
        parseFloat(css.paddingLeft) -
        parseFloat(css.paddingRight) -
        parseFloat(css.borderLeftWidth) -
        parseFloat(css.borderRightWidth);
      if (measure.measureText(label).width > available + 1)
        problems.add(name(field) + " clipped filter label");
    }
  }
  const active = document.querySelector(".sidebar-navigation .nav-link.active");
  if (active) {
    const menu = active.closest(".sidebar-navigation");
    const rail = box(menu);
    if (body <= 22 && innerHeight >= 900 && menu.scrollHeight > menu.clientHeight + 1)
      problems.add(
        "sidebar destinations require scrolling " + menu.scrollHeight + "/" + menu.clientHeight
      );
    if (box(active).top < rail.top - 1 || box(active).bottom > rail.bottom + 1)
      problems.add("selected navigation item clipped");
  }
  if (area.x < -1 || area.right > window.innerWidth + 1) problems.add("root overflow");
  for (const node of visible(
    root,
    "button,a,input:not([type=hidden]),select,summary,.operations-panel,.operations-facts>div,.management-header,article,.rail-progress li"
  )) {
    const rect = box(node);
    const dialog = node.closest(".modal-dialog");
    const bounds = dialog ? box(dialog) : area;
    const container = node.closest(".operations-scroll");
    const tab = node.closest(".screen-tabs__item[data-clipped=true]");
    if (
      tab &&
      !tab.matches(".active") &&
      tab.closest(".screen-tabs-bar")?.querySelector(".screen-tabs__scroll:enabled")
    )
      continue;
    if (!container && (rect.left < bounds.left - 1 || rect.right > bounds.right + 1))
      problems.add(name(node) + " outside root");
    if (
      node.matches(
        "button,summary,article,.operations-panel,.operations-facts>div,.management-header,.rail-progress li"
      ) &&
      (node.scrollWidth > node.clientWidth + 1 || node.scrollHeight > node.clientHeight + 1)
    )
      problems.add(name(node) + " clipped");
    if (node.matches("select.th-select")) {
      const style = getComputedStyle(node);
      if (
        style.appearance !== "none" ||
        style.backgroundImage === "none" ||
        parseFloat(style.paddingRight) < 40 ||
        !/1[2-6]px/.test(style.backgroundPositionX)
      )
        problems.add(name(node) + " invalid indicator");
    }
  }
  for (const node of visible(
    root,
    ".operations-jobs td:first-child, .operations-storage th:first-child, .stability-table tbody th:first-child"
  )) {
    // The compact layout keeps the original column headers for assistive technology.
    // Measure visible captions in the cells below and keep measuring every row title.
    const head = node.closest("thead");
    if (head && getComputedStyle(head).clipPath === "inset(50%)") continue;
    if (box(node).width < 7 * body) problems.add(name(node) + " compressed title");
  }
  for (const row of visible(root, ".operations-jobs tbody tr")) {
    if (
      row.closest("table").clientWidth > 38 * body &&
      Math.abs(
        box(row.cells[3]).top +
          box(row.cells[3]).height / 2 -
          box(row.cells[4]).top -
          box(row.cells[4]).height / 2
      ) > 1
    )
      problems.add("job details button does not align with timestamp");
  }
  for (const table of visible(root, ".operations-summary-table")) {
    const scroll = table.closest(".operations-scroll");
    if (scroll.scrollWidth > scroll.clientWidth + 1)
      problems.add(name(table) + " requires horizontal scrolling");
    const headings = [...table.querySelectorAll("thead th")];
    for (const row of visible(table, "tbody tr:not(.operations-exclusions,.backup-expanded)")) {
      const compact = getComputedStyle(row).display === "grid";
      if (compact !== (getComputedStyle(table.tHead).clipPath === "inset(50%)"))
        problems.add(name(table) + " inconsistent table header visibility");
      if (!compact) continue;
      const values = table.matches(".backup-table")
        ? [...row.cells].slice(1, 3)
        : [...row.cells].slice(table.matches(".operations-storage") ? 2 : -4);
      for (const cell of values) {
        const heading = headings[cell.cellIndex].textContent;
        if (
          cell.dataset.label !== heading ||
          getComputedStyle(cell, "::before").content === "none" ||
          cell.scrollWidth > cell.clientWidth + 1
        )
          problems.add(name(table) + " missing compact label for " + heading);
      }
    }
  }
  for (const label of [
    ...visible(root, ".stability-summary .analytics-reference-metric small"),
    ...visible(document, ".sidebar:not(.sidebar--compact) .auth-panel__user small")
  ]) {
    const word = document.createRange();
    for (const match of label.textContent.matchAll(/\S+/gu)) {
      word.setStart(label.firstChild, match.index);
      word.setEnd(label.firstChild, match.index + match[0].length);
      if (word.getClientRects().length > 1) problems.add("label breaks inside a word " + match[0]);
    }
  }
  const equal = (first, next, ...keys) =>
    keys.every((key) => Math.abs(box(first)[key] - box(next)[key]) <= 1);
  const actions = visible(root, ".backup-commands");
  for (const row of actions) {
    const buttons = visible(row, "button");
    const reference = visible(actions[0], "button");
    if (
      buttons.length !== 3 ||
      reference.length !== 3 ||
      row.scrollWidth > row.clientWidth + 1 ||
      buttons.some(
        (button, i) =>
          !equal(button, buttons[0], "top", "bottom") ||
          !equal(button, reference[i], "left", "right", "height") ||
          (i && box(button).left < box(buttons[i - 1]).right + 5)
      )
    )
      problems.add("unaligned backup actions");
  }
  for (const detail of visible(root, ".backup-expanded td")) {
    if (
      detail.scrollWidth > detail.clientWidth + 1 ||
      visible(detail, ".operations-facts > div").length !== 8
    )
      problems.add("backup details overflow or missing values");
  }
  const backupRows = visible(root, ".backup-fields");
  for (const row of backupRows) {
    const labels = visible(row, "label > span");
    const fields = visible(row, "input,select");
    const reference = visible(backupRows[0], "input,select");
    if (
      labels.length !== 2 ||
      fields.length !== 2 ||
      !equal(labels[0], labels[1], "top") ||
      !equal(fields[0], fields[1], "top", "bottom", "width") ||
      fields.some((node, index) => !equal(node, reference[index], "left", "right", "height"))
    )
      problems.add("unaligned backup schedule fields");
  }
  const cronTimes = visible(root, ".backup-cron-preview time");
  const heading = parseFloat(
    getComputedStyle(document.documentElement).getPropertyValue("--th-font-heading")
  );
  if (
    cronTimes.length &&
    (cronTimes.length !== 3 ||
      cronTimes.some(
        (node) =>
          !equal(cronTimes[0], node, "top", "width") ||
          parseFloat(getComputedStyle(node.querySelector("strong")).fontSize) !== heading ||
          !equal(cronTimes[0].querySelector("span"), node.querySelector("span"), "top") ||
          node.scrollWidth > node.clientWidth + 1
      ))
  )
    problems.add("unaligned cron preview");
  const days = visible(root, ".backup-week span");
  if (
    days.length &&
    (days.length !== 7 ||
      days.some(
        (node) =>
          !equal(days[0], node, "top", "bottom", "width") || node.scrollWidth > node.clientWidth + 1
      ))
  )
    problems.add("misaligned weekday choices");
  const groups = visible(root, ".project-settings__retention-group");
  if (root.matches(".project-settings__retention")) {
    const counters = visible(root.closest(".project-settings"), ".project-settings__summary-item");
    for (const [i, counter] of counters.entries()) {
      if (i && box(counter).left - box(counters[i - 1]).right > 1)
        problems.add("settings counters spread apart");
      const count = box(counter.querySelector("strong"));
      const label = box(counter.querySelector("span"));
      if (Math.abs(count.left + count.width / 2 - label.left - label.width / 2) > 1)
        problems.add("settings counter not centered");
    }
    if (groups.length !== 2) problems.add("missing retention settings group");
    else {
      const [rules, options] = groups;
      if (equal(rules, options, "top")) {
        if (!equal(rules, options, "width", "bottom") || box(rules).right >= box(options).left)
          problems.add("unequal retention groups");
        const switches = visible(options, "[role=switch]");
        visible(rules, "input").forEach((input, i) => {
          if (!switches[i] || !equal(input, switches[i], "top", "bottom"))
            problems.add("retention rows misaligned");
        });
      } else if (!equal(rules, options, "left", "right") || box(rules).bottom >= box(options).top) {
        problems.add("stacked retention groups misaligned");
      }
    }
    const numbers = visible(root, "input[type=number]");
    if (
      numbers.some(
        (field) =>
          box(field).width > Math.max(128, body * 6) || !equal(numbers[0], field, "width", "height")
      )
    )
      problems.add("inconsistent retention input size");
  }
  for (const list of visible(root, ".project-settings__settings-list")) {
    const fields = visible(list, "input, [role=switch]");
    const first = fields[0];
    if (
      fields.length !== 2 ||
      fields.some((node) =>
        ["left", "right", "height"].some((key) => Math.abs(box(node)[key] - box(first)[key]) > 1)
      )
    )
      problems.add("retention settings controls misaligned");
    for (const node of fields) {
      const label = node.previousElementSibling;
      if (
        !label ||
        box(label).right > box(node).left + 1 ||
        Math.abs(box(label).top + box(label).height / 2 - box(node).top - box(node).height / 2) > 1
      )
        problems.add("retention settings label misaligned");
    }
  }
  if (root.matches(".operations-screen")) {
    const header = root.querySelector(".management-header");
    const cards = visible(root, ".operations-panel");
    for (const [i, card] of cards.entries()) {
      if (!header || !equal(header, card, "left", "right"))
        problems.add("operation card does not fill the content width");
      if (i && box(cards[i - 1]).bottom >= box(card).top)
        problems.add("operation cards must stack without overlap");
    }
  }
  for (const [query, value] of [
    [".stability-summary .analytics-reference-metric", "strong"],
    [".operations-plan .operations-facts > div", "dd"]
  ]) {
    const tiles = visible(root, query);
    for (let i = 1; i < tiles.length; i++) {
      const prev = tiles[i - 1];
      const tile = tiles[i];
      if (!equal(prev, tile, "top")) continue;
      if (
        !equal(prev, tile, "width", "height") ||
        !equal(prev.querySelector(value), tile.querySelector(value), "top")
      )
        problems.add("unaligned summary tiles " + query);
    }
  }
  for (const dialog of visible(root, ".modal-dialog")) {
    const rect = box(dialog);
    if (
      rect.top < 0 ||
      rect.bottom > window.innerHeight + 1 ||
      rect.left < -1 ||
      rect.right > window.innerWidth + 1
    )
      problems.add("dialog clipped");
  }
  for (const toolbar of visible(
    root,
    ".operations-controls,.backup-actions,.modal-dialog footer,.project-settings__enterprise-form,.automation-form,.management-header__actions"
  )) {
    const fields = visible(toolbar, "select, input:not([type=checkbox],[type=hidden]), button");
    for (let i = 0; i < fields.length; i++) {
      const a = box(fields[i]);
      for (const field of fields.slice(i + 1)) {
        const b = box(field);
        if (Math.min(a.bottom, b.bottom) <= Math.max(a.top, b.top) + 1) continue;
        if (Math.min(a.right, b.right) > Math.max(a.left, b.left) + 1)
          problems.add(name(field) + " overlaps " + name(fields[i]));
        if (Math.abs(a.top - b.top) > 1 || Math.abs(a.bottom - b.bottom) > 1)
          problems.add(name(field) + " misaligned with " + name(fields[i]));
      }
    }
  }
  for (const bar of visible(root, ".screen-tabs")) {
    const tabs = visible(bar, ".screen-tabs__item");
    if (tabs.filter((tab) => tab.classList.contains("active")).length !== 1)
      problems.add("tab selection");
    if (tabs.some((tab) => Math.abs(box(tab).height - box(tabs[0]).height) > 1))
      problems.add("tab heights");
  }
  return [...problems];
}
