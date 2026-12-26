import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { resetUiGuardSession, withUiGuardPage } from "./ui-guard-session.mjs";
import { screens as screenshotScreens } from "./ui-screenshot-screens.mjs";

const workspace = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const expectedManifest = JSON.parse(
  readFileSync(path.join(workspace, "docs/screenshots/expected-manifest.json"), "utf8")
);
const overflowManifestExclusions = new Set(["dialog-dashboard-widget-delete"]);
const port = process.env.WEB_BUTTON_OVERFLOW_PORT ?? "5178";
const existingServerUrl = process.env.WEB_BUTTON_OVERFLOW_BASE_URL;
const tolerancePx = 1;
const allScreens = screenshotScreens.filter(
  (screen) => !overflowManifestExclusions.has(screen.name)
);
const screenFilter = process.env.WEB_BUTTON_OVERFLOW_SCREEN;
const screens =
  screenFilter === undefined
    ? allScreens
    : allScreens.filter((screen) => screen.name === screenFilter);

if (screenFilter !== undefined && screens.length === 0) {
  throw new Error(`Unknown button overflow screen filter: ${screenFilter}`);
}

validateExpectedManifest();

try {
  const allViewports = [
    { height: 1000, name: "desktop", width: 1440 },
    { height: 900, name: "narrow-desktop", width: 1120 },
    { height: 900, name: "tablet", width: 820 },
    { height: 844, name: "mobile", width: 390 },
    { height: 700, name: "small-mobile", width: 320 }
  ];
  const viewportFilter = process.env.WEB_BUTTON_OVERFLOW_VIEWPORT;
  const viewports = viewportFilter
    ? allViewports.filter((viewport) => viewport.name === viewportFilter)
    : allViewports;
  if (viewports.length === 0) {
    throw new Error(`Unknown button overflow viewport: ${viewportFilter}`);
  }
  const failures = [];

  async function checkViewport(page, baseUrl, viewport) {
    for (const screen of screens) {
      await resetUiGuardSession(page, screen.auth !== false);
      if (typeof screen.beforeNavigate === "function") {
        await screen.beforeNavigate(page);
      }
      const navigationKey = encodeURIComponent(`${viewport.name}-${screen.name}`);
      await page.goto(`${baseUrl}/?guard=${navigationKey}&screen=${screen.name}${screen.hash}`, {
        waitUntil: "domcontentloaded"
      });
      await page.waitForTimeout(750);
      if (typeof screen.interact === "function") {
        await screen.interact(page);
        await page.waitForTimeout(350);
      }
      if (typeof screen.prepare === "function") {
        await screen.prepare(page);
        await page.waitForTimeout(350);
      }
      const screenFailures = await page.evaluate(
        ({ tolerance }) => {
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
                  problems.push(
                    `content rect ${formatRect(childRect)} outside button ${formatRect(rect)}`
                  );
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
            const walker = document.createTreeWalker(
              root,
              NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT
            );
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
                    rects.push(...Array.from(range.getClientRects()));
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
        },
        { tolerance: tolerancePx }
      );

      for (const failure of screenFailures) {
        failures.push({ ...failure, screen: screen.name, viewport: viewport.name });
      }
    }
  }
  await withUiGuardPage(port, checkViewport, {
    existingServerUrl,
    viewports,
    authenticated: false
  });

  if (failures.length > 0) {
    console.error("Button overflow guard failed:");
    for (const failure of failures.slice(0, 30)) {
      console.error(
        `- ${failure.viewport}/${failure.screen} button #${failure.index} "${failure.label}": ${failure.problems.join(
          "; "
        )}`
      );
    }
    if (failures.length > 30) {
      console.error(`...and ${failures.length - 30} more`);
    }
    process.exitCode = 1;
  } else {
    console.log("Button overflow guard passed");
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
  const expected = expectedManifest.files.filter(
    (screen) => !overflowManifestExclusions.has(screen.name)
  );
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
