import assert from "node:assert/strict";

export async function checkInterfaceLanguage(browser, baseUrl, installApiMocks) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  try {
    await installApiMocks(page);
    const url = baseUrl + "/#settings/access";
    await page.goto(url, { waitUntil: "domcontentloaded" });
    await page.getByRole("tab", { name: "Вход", exact: true }).waitFor();
    await checkControl(page, ".auth-login", "#auth-email", "ru");
    await change(page, "en", "Применить язык");
    await page.getByRole("tab", { name: "Sign in", exact: true }).waitFor();
    assert.equal(page.url(), url);
    await checkControl(page, ".auth-login", "#auth-email", "en");
    await page.evaluate(() => {
      localStorage.setItem("testhistory.sessionToken", "ts_session_locale_guard");
      localStorage.setItem("testhistory.actorId", "admin");
      localStorage.setItem("testhistory.userRole", "admin");
    });
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.getByRole("heading", { name: "Project members", exact: true }).waitFor();
    await page.getByRole("button", { name: "My profile", exact: true }).click();
    await checkControl(page, ".account-dialog", ".account-field input[readonly]", "en");
    await change(page, "ru", "Apply language");
    await page.getByRole("heading", { name: "Участники проекта", exact: true }).waitFor();
    assert.equal(page.url(), url);
    await page.getByRole("button", { name: "Мой профиль", exact: true }).click();
    await checkControl(page, ".account-dialog", ".account-field input[readonly]", "ru");
    await checkLargeTokenControls(page, baseUrl);
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}

async function checkLargeTokenControls(page, baseUrl) {
  await page.goto(baseUrl + "/?check=typography#settings/tokens", {
    waitUntil: "domcontentloaded"
  });
  const form = page.locator(".project-settings__inline-form");
  await form.waitFor();
  const result = await form.evaluate(async (row) => {
    const root = document.documentElement;
    for (const role of ["title", "heading", "body", "meta"]) {
      root.style.setProperty("--th-font-" + role, "32px");
    }
    await document.fonts.ready;
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const input = row.querySelector("input");
    const field = input.getBoundingClientRect();
    const button = row.querySelector("button").getBoundingClientRect();
    const nav = document.querySelector(".sidebar-navigation");
    return {
      textFits: input.scrollWidth <= input.clientWidth + 1,
      sameHeight: Math.abs(field.height - button.height) <= 1,
      aligned: Math.abs(field.top - button.top) <= 1 && button.left > field.right,
      navigationFits: nav.scrollWidth <= nav.clientWidth + 1,
      pageFits: root.scrollWidth <= innerWidth + 1
    };
  });
  assert(Object.values(result).every(Boolean), "Large token controls " + JSON.stringify(result));
}

async function change(page, language, apply) {
  await page.locator(".language-picker select").selectOption(language);
  await page.getByRole("button", { name: apply, exact: true }).click();
  await page.locator('html[lang="' + language + '"]').waitFor({ state: "attached" });
}

async function checkControl(page, container, reference, language) {
  const picker = page.locator(container + " .language-picker");
  await picker.waitFor();
  assert.equal(await picker.locator("select").inputValue(), language);
  const label = language === "ru" ? "Язык интерфейса" : "Interface language";
  await picker.getByRole("combobox", { name: label }).waitFor();
  for (const width of [320, 390, 800, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const result = await page.locator(container).evaluate(async (surface, selector) => {
      await document.fonts.ready;
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const field = surface.querySelector(selector).getBoundingClientRect();
      const select = surface.querySelector(".language-picker select").getBoundingClientRect();
      const arrow = surface.querySelector(".language-picker__control svg").getBoundingClientRect();
      return {
        aligned: ["left", "right", "height"].every(
          (key) => Math.abs(field[key] - select[key]) <= 1
        ),
        inset: select.right - arrow.right,
        centered: Math.abs(select.top + select.height / 2 - arrow.top - arrow.height / 2) <= 1,
        fits:
          select.left >= 0 &&
          select.right <= innerWidth + 1 &&
          surface.scrollWidth <= surface.clientWidth + 1,
        reference: [field.x, field.width, field.height],
        target: [select.x, select.width, select.height]
      };
    }, reference);
    assert(
      result.aligned && result.centered && result.inset >= 10 && result.fits,
      language + " " + container + " at " + width + "px " + JSON.stringify(result)
    );
  }
}
