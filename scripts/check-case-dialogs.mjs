import assert from "node:assert/strict";
import { checkAuthoringEditor } from "./check-testrail-authoring.mjs";

export async function fixedBounds(locator) {
  const initial = await locator.boundingBox();
  assert(initial, "Expected a visible dialog or control");
  return async () => {
    const current = await locator.boundingBox();
    assert(
      current && Object.keys(initial).every((key) => Math.abs(current[key] - initial[key]) <= 1),
      `${locator} moved or resized: ${JSON.stringify(initial)} → ${JSON.stringify(current)}`
    );
  };
}

export async function checkCaseSearchDialogs(page) {
  const button = (name) => page.getByRole("button", { name, exact: true });
  const items = Array.from({ length: 14 }, (_, index) => ({
    id: "case-" + index,
    name: "Регресс " + index
  }));
  await page.route("**/test-plans/preview", (route) => {
    const empty = route.request().postDataJSON().selector.thql.includes("missing");
    const cases = empty ? [] : items;
    return route.fulfill({ json: { items: cases, total: cases.length } });
  });
  await page.route("**/case-library", (route) =>
    route.fulfill({
      json: {
        canWrite: true,
        items: items.map((item) => ({ ...item, kind: "template", content: { manualSteps: [] } }))
      }
    })
  );
  await page.evaluate(() => document.fonts.ready);
  await button("Создать прогон").click();
  const run = page.locator(".runs-dialog");
  await run.locator(".runs-preview .runs-check").first().waitFor();
  const checkFrame = await fixedBounds(run);
  const checkFooter = await fixedBounds(run.locator("footer"));
  const search = run.getByLabel("Поиск внутри выборки");
  const checkInput = await fixedBounds(search);
  for (const query of ["case-12", "unknown", ""]) {
    await search.fill(query);
    await checkFrame();
    await checkFooter();
    await checkInput();
  }
  await run.getByPlaceholder("Все кейсы вне архива").fill('tag = "missing"');
  await run.getByText("Подбираем кейсы…").waitFor();
  await checkFrame();
  await run.getByText(/Нет совпадений/).waitFor();
  await checkFrame();
  await checkFooter();
  await checkInput();
  await run.getByRole("button", { name: "Отмена" }).click();

  await button("Создать тест-кейс").click();
  await button("Библиотека проекта").click();
  const library = page.locator(".case-library");
  await library.locator("article").first().waitFor();
  const checkLibrary = await fixedBounds(library);
  const lookup = library.getByLabel("Поиск в библиотеке");
  const checkSearch = await fixedBounds(lookup);
  for (const query of ["Регресс 12", "unknown", ""]) {
    await lookup.fill(query);
    await checkLibrary();
    await checkSearch();
  }
  await button("Закрыть библиотеку").click();
  await checkAuthoringEditor(page);
}
