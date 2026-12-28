import { withUiGuardPage } from "./ui-guard-session.mjs";
import { applyLayout, openFixture, sizes } from "./ui-layout-matrix.mjs";

const examples = [
  ["dashboard", ".quality-chart .boards-switch button"],
  ["automation-plans", ".automation-plan-card", ".automation-toolbar > button"],
  ["automation-jobs", ".automation-table[data-kind=jobs]", ".automation-toolbar > button"],
  [
    "automation-integrations",
    "[name=endpointUrl]",
    ".automation-toolbar-actions button:first-child"
  ],
  ["automation-integrations", "[name=baseUrl]", ".automation-toolbar-actions button:last-child"],
  ["launch-comparison", ".launches-reference-comparison-row"],
  ["launch-results", ".launches-reference-attachment-actions button:visible"],
  ["test-case-editor", ".case-references__entry"]
];

async function prepare(page, baseUrl, language, [screen, ready, action]) {
  await openFixture(page, baseUrl, screen, language);
  if (action) {
    const tab = screen.slice("automation-".length);
    await page.locator("#automation-tab-" + tab).click();
    await page.locator(action).click();
    await page.locator(".automation-form").waitFor();
  } else if (screen === "launch-comparison") {
    await page.locator(".launches-reference-comparison-picker select").selectOption("L-1288");
    await page.locator(".launches-reference-comparison-submit").click();
  } else if (screen === "launch-results") {
    // Narrow desktop widths show the list until a result has been selected.
    await page.locator(".launches-reference-result-table > button").first().click();
    await page.waitForURL(/\/result\/[^/]+\/overview/);
  } else if (screen === "test-case-editor") {
    const name = language === "ru" ? "Изменить" : "Edit";
    await page.getByRole("button", { name, exact: true }).first().click();
  }
  await page.locator(ready).first().waitFor();
}

// Measure the contents of the actual pane. Document width alone misses overflow:hidden on cards
// and buttons, and the comparison table deliberately has its own horizontal scroll area.
async function measureWorkspace({ screen, body, meta }) {
  await document.fonts.ready;
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const problems = new Set();
  const box = (node) => node.getBoundingClientRect();
  const nodes = (selector, root = document) =>
    [...root.querySelectorAll(selector)].filter(
      (node) => box(node).width > 1 && box(node).height > 0
    );
  function requireNodes(selector) {
    const found = nodes(selector);
    if (!found.length) problems.add("missing " + selector);
    return found;
  }
  function inside(child, parent) {
    const area = box(parent);
    const item = box(child);
    if (item.left < area.left - 1 || item.right > area.right + 1) {
      problems.add((child.className || child.tagName) + " outside " + parent.className);
    }
  }
  function fits(node) {
    if (node.scrollWidth > node.clientWidth + 1 || node.scrollHeight > node.clientHeight + 1) {
      problems.add("clipped " + (node.className || node.textContent.slice(0, 30)));
    }
  }
  function aligned(a, b) {
    const x = box(a);
    const y = box(b);
    if (Math.abs(x.top - y.top) > 1 || Math.abs(x.bottom - y.bottom) > 1 || x.right > y.left + 1) {
      problems.add("misaligned " + (a.name || a.className) + " and " + (b.name || b.className));
    }
  }
  function fields(group) {
    const earlier = [];
    for (const field of nodes(
      ":scope > label, :scope > .case-assignee, :scope > .case-references",
      group
    )) {
      const control = field.querySelector("input,select");
      if (!control) continue;
      inside(control, field);
      for (const other of earlier) {
        const x = box(other.field);
        const y = box(field);
        if (Math.min(x.bottom, y.bottom) > Math.max(x.top, y.top) + 1)
          aligned(other.control, control);
      }
      earlier.push({ field, control });
    }
  }
  if (document.documentElement.scrollWidth > window.innerWidth + 1)
    problems.add("document overflow");
  const button = document.querySelector("button");
  if (!button || parseFloat(getComputedStyle(button).fontSize) !== body) problems.add("body font");
  for (const select of nodes("select.th-select")) {
    const style = getComputedStyle(select);
    if (
      style.appearance !== "none" ||
      style.backgroundImage === "none" ||
      parseFloat(style.paddingRight) < 40 ||
      !style.backgroundPositionX.includes("12px")
    ) {
      problems.add("select indicator missing or too close to text");
    }
  }
  if (screen === "dashboard") {
    const toolbar = requireNodes(".boards-controls")[0];
    const controls = nodes("select,button", toolbar);
    if (controls.length !== 3) problems.add("missing dashboard filters");
    for (const [index, control] of controls.entries()) {
      inside(control, toolbar);
      if (index) aligned(controls[index - 1], control);
      if (control.tagName === "SELECT") {
        const style = getComputedStyle(control);
        const indicator = style.backgroundPositionX.match(/([\d.]+)px/);
        if (!indicator || Number(indicator[1]) < 12 || Number(indicator[1]) > 16)
          problems.add("dashboard select indicator inset");
        const ctx = document.createElement("canvas").getContext("2d");
        ctx.font = style.font;
        const content =
          control.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
        if (ctx.measureText(control.selectedOptions[0].textContent).width > content + 1)
          problems.add("clipped dashboard filter text");
      }
    }
    const stats = requireNodes(".boards-cards .board-stat");
    const columns = stats.filter((card) => Math.abs(box(card).top - box(stats[0]).top) < 1).length;
    if (columns > 2 && box(stats[0]).width < body * 12)
      problems.add("too many dashboard columns for the selected font");
    for (const action of requireNodes(".quality-chart .boards-switch button")) fits(action);
  }
  if (screen.startsWith("automation")) {
    const workspace = document.querySelector(".automation-content");
    for (const action of requireNodes(".automation-header button")) fits(action);
    for (const form of requireNodes(".automation-form")) fields(form);
    for (const node of nodes(
      ".automation-form button,.automation-toolbar button,.automation-card button"
    )) {
      fits(node);
      inside(node, node.closest(".automation-card, .automation-form, .automation-toolbar"));
    }
    for (const card of nodes(".automation-card")) {
      inside(card, card.parentElement);
      inside(card, workspace);
      fits(card);
    }
    for (const table of nodes(".automation-table")) {
      inside(table, workspace);
      if (!nodes(".automation-table-head", table).length) {
        for (const cell of nodes("[data-label]", table)) {
          const label = getComputedStyle(cell, "::before");
          if (
            label.content === "none" ||
            !cell.dataset.label ||
            parseFloat(label.fontSize) !== meta
          )
            problems.add("missing or undersized inline column label");
        }
      }
      for (const row of nodes(".automation-table-row", table)) {
        inside(row, table);
        const [left, right] = nodes(":scope > [data-label]", row);
        if (left && right && getComputedStyle(left).display === "grid") {
          if (Math.abs(box(left).top - box(right).top) > 1)
            problems.add("misaligned compact column labels");
        }
        for (const cell of nodes(":scope > span", row)) {
          inside(cell, row);
          fits(cell);
        }
      }
    }
  }
  if (screen.startsWith("launch-")) {
    requireNodes(".launches-reference-crumbs-current").forEach(fits);
    for (const action of requireNodes(".launches-reference-status-tools button")) {
      fits(action);
      inside(action, action.closest(".launches-reference-crumbs"));
    }
    for (const root of requireNodes(".launches-reference-crumbs-nav > a:first-child")) {
      fits(root);
      if (box(root).height < parseFloat(getComputedStyle(root).fontSize))
        problems.add("breadcrumb height");
    }
  }
  if (screen === "launch-comparison") {
    const submit = document.querySelector(".launches-reference-comparison-submit");
    aligned(document.querySelector(".launches-reference-comparison-picker select"), submit);
    fits(submit);
    fits(submit.querySelector("span"));
    const headings = requireNodes(".launches-reference-comparison-table-head > span");
    headings.forEach(fits);
    for (const row of requireNodes(".launches-reference-comparison-row")) {
      fits(row);
      const cells = nodes(":scope > [role=cell]", row);
      if (cells.length !== headings.length) problems.add("missing table column");
      cells.forEach((cell, index) => {
        if (headings[index] && Math.abs(box(cell).left - box(headings[index]).left) > 1)
          problems.add("table heading alignment");
        fits(cell);
      });
    }
  }
  if (screen === "launch-results") {
    for (const tools of requireNodes(".launches-reference-attachment-tools")) {
      inside(tools, tools.closest(".launches-reference-attachment"));
      const name = tools.parentElement.querySelector(".launches-reference-attachment-name");
      if (box(name).width < 4 * body || box(name).right > box(tools).left) {
        problems.add("attachment name collides with actions");
      }
      fits(name);
      for (const button of nodes("button", tools)) fits(button);
    }
  }
  if (screen === "test-case-editor") {
    for (const group of requireNodes(".case-properties")) fields(group);
    for (const select of requireNodes(".case-properties__select")) {
      const gap = box(select).right - box(select.querySelector("svg")).right;
      if (gap < 12 || gap > 16) problems.add("case select indicator inset");
    }
  }
  return [...problems];
}

const failures = [];
await withUiGuardPage(process.env.WEB_WORKSPACE_LAYOUT_PORT ?? "5195", async (page, baseUrl) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const language of ["ru", "en"]) {
    for (const example of examples) {
      const [screen, ready] = example;
      const label = [language, screen, ready].join(" ");
      try {
        await prepare(page, baseUrl, language, example);
        for (const size of sizes) {
          const { body, meta } = await applyLayout(page, size);
          const issues = await page.evaluate(measureWorkspace, { screen, body, meta });
          if (issues.length)
            failures.push([label, size[0] + "px", body + "px", ...issues].join(" "));
        }
      } catch (error) {
        failures.push(label + " " + error.message);
      }
    }
  }
});
if (failures.length) throw new Error(failures.join("\n"));
console.log(
  "Workspace layout passed on " +
    examples.length +
    " scenarios × " +
    sizes.length +
    " sizes × 2 languages."
);
