import assert from "node:assert/strict";
import { applyLayout, sizes } from "./ui-layout-matrix.mjs";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { resetUiGuardSession, withUiGuardPage } from "./ui-guard-session.mjs";
import { screens as screenshotScreens, showScreenContent } from "./ui-screenshot-screens.mjs";

const workspace = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const expectedManifest = JSON.parse(
  readFileSync(path.join(workspace, "docs/screenshots/expected-manifest.json"), "utf8")
);
const port = process.env.WEB_BUTTON_OVERFLOW_PORT ?? "5178";
const existingServerUrl = process.env.WEB_BUTTON_OVERFLOW_BASE_URL;
const tolerancePx = 1;
const matrix = process.argv.includes("--matrix");
const allScreens = screenshotScreens;
const screenFilter = process.env.WEB_BUTTON_OVERFLOW_SCREEN;
const screens =
  screenFilter === undefined
    ? allScreens
    : allScreens.filter((screen) => screenFilter.split(",").includes(screen.name));

if (screenFilter !== undefined && screens.length === 0) {
  throw new Error(`Unknown button overflow screen filter: ${screenFilter}`);
}

validateExpectedManifest();

try {
  const allViewports = [
    { height: 1000, name: "desktop", width: 1440 },
    { height: 900, name: "narrow-desktop", width: 1120 }
  ];
  const viewportFilter = process.env.WEB_BUTTON_OVERFLOW_VIEWPORT;
  const viewports = viewportFilter
    ? allViewports.filter((viewport) => viewport.name === viewportFilter)
    : allViewports;
  if (viewports.length === 0) {
    throw new Error(`Unknown button overflow viewport: ${viewportFilter}`);
  }
  const failures = [];

  let profiles = 0;
  async function checkViewport(page, baseUrl, viewport) {
    await page.emulateMedia({ reducedMotion: "reduce" });
    page.on("pageerror", (error) =>
      failures.push({
        screen: page.url(),
        viewport: viewport.name,
        index: -1,
        label: "Page error",
        problems: [error.message]
      })
    );
    const expanded = matrix && viewport.name === "desktop";
    const language = viewport.language;
    if (expanded && language === "ru") await verifyMeasurements(page.context().browser());
    for (const screen of screens) {
      try {
        await page.setViewportSize({ width: viewport.width, height: viewport.height });
        await resetUiGuardSession(page, screen.auth !== false);
        await page.evaluate(
          (lang) => localStorage.setItem("testhistory.language.v1", lang),
          language
        );
        await screen.beforeNavigate?.(page);
        const navigationKey = encodeURIComponent([viewport.name, screen.name, language].join("-"));
        await page.goto(
          baseUrl + "/?guard=" + navigationKey + "&screen=" + screen.name + screen.hash,
          { waitUntil: "domcontentloaded" }
        );
        await showScreenContent(page, screen, language);
        for (const size of expanded
          ? [sizes[1], ...sizes.filter((item) => item !== sizes[1])]
          : [undefined]) {
          if (size) await applyLayout(page, size);
          await page.evaluate(async () => {
            await document.fonts.ready;
            await new Promise((resolve) =>
              requestAnimationFrame(() => requestAnimationFrame(resolve))
            );
          });
          const label = language + "-" + (size ? size[0] + "px-font" + size[3] : viewport.name);
          const issues = await page.evaluate(measureButtons, {
            tolerance: tolerancePx,
            font: size?.[3]
          });
          for (const issue of issues)
            failures.push({ ...issue, screen: screen.name, viewport: label });
          profiles++;
        }
      } catch (error) {
        failures.push({
          screen: screen.name,
          viewport: language + "-" + viewport.name,
          index: -1,
          label: "Scenario",
          problems: [error.message.slice(0, 320)]
        });
      }
    }
  }
  await withUiGuardPage(port, checkViewport, {
    existingServerUrl,
    viewports: viewports.flatMap((viewport) =>
      (matrix && viewport.name === "desktop" ? ["ru", "en"] : ["ru"]).map((language) => ({
        ...viewport,
        language
      }))
    ),
    authenticated: false
  });

  if (failures.length > 0) {
    console.error("Button overflow guard failed:");
    for (const failure of failures) {
      console.error(
        `- ${failure.viewport}/${failure.screen} button #${failure.index} "${failure.label}": ${failure.problems.join(
          "; "
        )}`
      );
    }
    process.exitCode = 1;
  } else {
    console.log("Button overflow guard passed", profiles, "profiles");
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}

function validateExpectedManifest() {
  const actual = allScreens.map((screen) => ({
    name: screen.name,
    hash: screen.hash,
    auth: screen.auth !== false,
    dialog: typeof screen.prepare === "function"
  }));
  const expected = expectedManifest.files;
  const mismatches = [];

  if (actual.length !== expected.length) {
    mismatches.push(`expected ${expected.length} screens, overflow guard has ${actual.length}`);
  }

  for (let index = 0; index < Math.max(actual.length, expected.length); index += 1) {
    const actualScreen = actual[index];
    const expectedScreen = expected[index];
    if (actualScreen === undefined || expectedScreen === undefined) {
      mismatches.push(`screen index ${index} is missing on one side`);
      continue;
    }

    for (const field of ["name", "hash", "auth", "dialog"]) {
      if (actualScreen[field] !== expectedScreen[field]) {
        mismatches.push(
          `${actualScreen.name} ${field} expected ${JSON.stringify(
            expectedScreen[field]
          )}, got ${JSON.stringify(actualScreen[field])}`
        );
      }
    }
  }

  if (mismatches.length > 0) {
    throw new Error(`Button overflow expected manifest drift:\n- ${mismatches.join("\n- ")}`);
  }
}

async function verifyMeasurements(browser) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  try {
    await page.setContent(`<style>
      button {display:block; width:124px; height:40px; padding:4px; font:16px/24px sans-serif; overflow:hidden}
      .clamp { display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:1; overflow:hidden }
      pre { height:24px; margin:0; overflow:auto; font:inherit }
    </style>
    <button aria-label="clamped"><span class="clamp">first line long second line long third line</span></button>
    <button aria-label="scroll"><pre>first\nsecond\nthird</pre></button>
    <button aria-label="cut">first line long second line long third line</button>
    <button aria-label="box"><span class="clamp" style="width:160px">title</span></button>
    <button aria-label="word"><span class="clamp">averyverylongunbreakableword</span></button>`);
    const issues = await page.evaluate(measureButtons, { tolerance: tolerancePx });
    assert.deepEqual(
      issues.map((issue) => issue.label),
      ["cut", "box", "word"]
    );
  } finally {
    await page.close();
  }
}

function measureButtons({ tolerance, font }) {
  const pageWidth = document.documentElement.scrollWidth;
  const layoutFailures =
    pageWidth > window.innerWidth + tolerance
      ? [
          {
            index: -1,
            label: "Ширина страницы",
            problems: [`page ${pageWidth}px > viewport ${window.innerWidth}px`]
          }
        ]
      : [];
  if (
    font &&
    parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--th-font-body")) !==
      font
  )
    layoutFailures.push({ index: -1, label: "Font", problems: ["Wrong desktop font profile"] });
  const controls = Array.from(document.querySelectorAll("button, [role='button']"));

  return [
    ...layoutFailures,
    ...controls.flatMap((control, index) => {
      if (!(control instanceof HTMLElement || control instanceof SVGElement)) {
        return [];
      }

      const style = window.getComputedStyle(control);
      const rect = control.getBoundingClientRect();
      if (
        rect.width <= 0 ||
        rect.height <= 0 ||
        style.visibility === "hidden" ||
        style.display === "none"
      ) {
        return [];
      }

      const problems = [];
      const scrollWidth = "scrollWidth" in control ? control.scrollWidth : rect.width;
      const scrollHeight = "scrollHeight" in control ? control.scrollHeight : rect.height;

      if (scrollWidth > rect.width + tolerance || scrollHeight > rect.height + tolerance) {
        problems.push(
          `scroll ${Math.round(scrollWidth)}x${Math.round(scrollHeight)} > ${Math.round(
            rect.width
          )}x${Math.round(rect.height)}`
        );
      }

      for (const childRect of getContentRects(control)) {
        if (
          childRect.width <= 0 ||
          childRect.height <= 0 ||
          childRect.right < rect.left ||
          childRect.left > rect.right ||
          childRect.bottom < rect.top ||
          childRect.top > rect.bottom
        ) {
          continue;
        }

        if (
          childRect.left < rect.left - tolerance ||
          childRect.right > rect.right + tolerance ||
          childRect.top < rect.top - tolerance ||
          childRect.bottom > rect.bottom + tolerance
        ) {
          problems.push(`content rect ${formatRect(childRect)} outside button ${formatRect(rect)}`);
          break;
        }
      }

      if (problems.length === 0) {
        return [];
      }

      return [
        {
          index,
          label:
            control.getAttribute("aria-label") ||
            control.textContent?.replace(/\s+/g, " ").trim() ||
            control.getAttribute("title") ||
            control.className.toString() ||
            control.tagName,
          problems
        }
      ];
    })
  ];

  function getContentRects(root) {
    const rects = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    let node = walker.nextNode();

    while (node !== null) {
      if (node.nodeType === Node.TEXT_NODE) {
        if (node.textContent?.trim()) {
          const textContainer = node.parentElement;
          const textStyle =
            textContainer === null ? undefined : window.getComputedStyle(textContainer);
          const intentionallyClipped =
            textStyle?.textOverflow === "ellipsis" &&
            (textStyle.overflowX === "hidden" || textStyle.overflowX === "clip");

          if (!intentionallyClipped) {
            const range = document.createRange();
            range.selectNodeContents(node);
            // Ranges include lines hidden by line-clamp and the scrolled part of a preview.
            // Keep checking the entire child box and the horizontal bounds of every visible line.
            const clipsLines =
              textContainer &&
              textContainer !== root &&
              ((Number.parseInt(textStyle.webkitLineClamp, 10) > 0 &&
                ["hidden", "clip"].includes(textStyle.overflowY)) ||
                (textContainer.tagName === "PRE" &&
                  ["auto", "scroll"].includes(textStyle.overflowY)));
            const clip = clipsLines && textContainer.getBoundingClientRect();
            for (const line of range.getClientRects()) {
              if (!clip) {
                rects.push(line);
                continue;
              }
              const top = Math.max(line.top, clip.top);
              const bottom = Math.min(line.bottom, clip.bottom);
              if (bottom > top)
                rects.push({
                  left: line.left,
                  right: line.right,
                  width: line.width,
                  top,
                  bottom,
                  height: bottom - top
                });
            }
            range.detach();
          }
        }
      } else if (node instanceof Element) {
        const childStyle = window.getComputedStyle(node);
        if (childStyle.display !== "none" && childStyle.visibility !== "hidden") {
          rects.push(node.getBoundingClientRect());
        }
      }
      node = walker.nextNode();
    }

    return rects;
  }

  function formatRect(rect) {
    return `${Math.round(rect.left)},${Math.round(rect.top)} ${Math.round(
      rect.width
    )}x${Math.round(rect.height)}`;
  }
}
