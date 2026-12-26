import assert from "node:assert/strict";
import { checkCopy } from "./check-copy.mjs";

export async function checkProfile(page, baseUrl) {
  const createdAt = "2026-03-08T10:00:00.000Z";
  const expiresAt = "2030-03-01T10:00:00.000Z";
  const account = {
    id: "profile-admin",
    email: "admin@example.test",
    name: "Анна Смирнова",
    role: "admin",
    status: "active"
  };
  const other = {
    ...account,
    id: "profile-other",
    email: "member@example.test",
    name: "Иван Петров",
    role: "user"
  };
  const secret = "fixture-only-" + "x".repeat(62);
  const changes = [];
  const sessions = ["here", "other"].map((id, i) => ({
    id,
    current: i === 0,
    createdAt,
    expiresAt
  }));
  const tokens = [];
  let failNextTokenRead = false;
  let passwordPosts = 0;
  await page.route("**/api/v1/auth/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.slice("/api/v1/auth/".length);
    const method = request.method();
    const send = (json, status = 200) => route.fulfill({ json, status });
    assert.equal(request.headers().authorization, "Bearer ts_session_ui_guard");
    if (method === "GET") {
      if (path === "me") return send({ auth: { method: "session" }, user: account });
      if (path === "users") return send({ items: [other] });
      if (path === "sessions") return send({ items: sessions });
      if (path === "tokens" && failNextTokenRead) {
        failNextTokenRead = false;
        return send({}, 503);
      }
      if (path === "tokens") return send({ items: tokens });
    }
    changes.push(method + " " + path);
    if (method === "PATCH" && path === "me") {
      const body = request.postDataJSON();
      assert.deepEqual(Object.keys(body), ["name"]);
      account.name = body.name;
      return send({ user: account });
    }
    if (method === "POST" && (path === "password" || path === "users/profile-other/password")) {
      passwordPosts++;
      const body = request.postDataJSON();
      assert.deepEqual(Object.keys(body).sort(), ["currentPassword", "newPassword"]);
      return body.currentPassword === "bad" ? send({}, 422) : send({ kind: "password-changed" });
    }
    if (method === "DELETE" && path.startsWith("sessions"))
      return send({ kind: "session-revoked" });
    if (method === "POST" && path === "tokens") {
      const data = request.postDataJSON();
      assert.deepEqual(data.scopes, ["profile:read", "tokens:read"]);
      const token = { ...data, id: "one", createdAt, prefix: "fixture", status: "active" };
      tokens.push(token);
      return send({ token, secret }, 201);
    }
    if (method === "DELETE" && path === "tokens/one") {
      tokens[0].status = "revoked";
      return send({ token: tokens[0] });
    }
    return route.fulfill({ status: 404, json: {} });
  });
  const button = (root, name) => root.getByRole("button", { name, exact: true });
  const dialog = page.getByRole("dialog", { name: "Мой профиль" });
  const click = (name) => button(dialog, name).click();
  async function checkLayout(width) {
    const layout = await dialog.evaluate(async (node) => {
      await document.fonts.ready;
      const controls = [...node.querySelectorAll(".account-field input:not([type=checkbox])")].map(
        (e) => e.getBoundingClientRect()
      );
      const rect = node.getBoundingClientRect();
      return {
        aligned: controls.every((a) =>
          controls.every((b) =>
            Math.abs(a.x - b.x) <= 1
              ? Math.abs(a.right - b.right) <= 1
              : Math.abs(a.top - b.top) <= 1 && Math.abs(a.bottom - b.bottom) <= 1
          )
        ),
        fits:
          rect.left >= 0 &&
          rect.right <= innerWidth + 1 &&
          rect.top >= 0 &&
          rect.bottom <= innerHeight + 1 &&
          [...node.querySelectorAll(".account-content, .account-panel,button")].every(
            (e) => e.scrollWidth <= e.clientWidth + 1
          )
      };
    });
    assert.ok(
      layout.fits && layout.aligned,
      "Profile at " + width + "px: " + JSON.stringify(layout)
    );
  }
  await page.setViewportSize({ width: 1440, height: 950 });
  // Reload the app so the profile and PATCH use the same fixture account.
  await page.goto(baseUrl + "/?check=profile#settings/access", { waitUntil: "domcontentloaded" });
  const menu = button(page, "Мой профиль");
  await menu.click();
  await dialog.waitFor();
  await dialog.getByText(account.name, { exact: true }).waitFor();
  await page.keyboard.press("Shift+Tab");
  assert.ok(await dialog.evaluate((node) => node.contains(document.activeElement)));
  await dialog.getByLabel("Имя", { exact: true }).fill("Анна Л.");
  await click("Сохранить");
  await dialog.getByText("Имя сохранено.").waitFor();
  await checkLayout(1440);
  await click("Сменить пароль");
  const passwordFields = async (current, repeat = "new-password") => {
    await dialog.locator("[name=currentPassword]").fill(current);
    await dialog.locator("[name=newPassword]").fill("new-password");
    await dialog.locator("[name=repeatPassword]").fill(repeat);
  };
  await passwordFields("bad", "no-match");
  await click("Сменить пароль");
  await dialog.getByText("Пароли не совпадают.").waitFor();
  assert.equal(passwordPosts, 0);
  await passwordFields("bad");
  await click("Сменить пароль");
  await dialog.getByText("Неверный текущий пароль.").waitFor();
  await checkLayout(1440);
  await passwordFields("previous");
  await click("Сменить пароль");
  await dialog.getByText("Пароль изменён. Остальные сессии завершены.").waitFor();
  assert.equal(await dialog.locator("input").count(), 0);
  await click("Пользователи");
  await click("Сбросить пароль");
  await passwordFields("example-admin-password");
  await click("Сбросить пароль");
  await dialog.getByText(/Все сессии пользователя завершены/).waitFor();
  assert.equal(passwordPosts, 3);
  failNextTokenRead = true;
  await click("API-токены");
  await dialog.getByRole("alert").waitFor();
  await click("Обновить список");
  await click("Создать токен");
  for (const width of [1440, 820, 390, 320]) {
    await page.setViewportSize({ width, height: 830 });
    await checkLayout(width);
  }
  await page.setViewportSize({ width: 1440, height: 950 });
  await dialog.getByLabel("Название", { exact: true }).fill("Тестовый");
  await dialog.getByLabel("Просмотр списка токенов").check();
  await click("Создать");
  await dialog.getByText(secret).waitFor();
  const copy = dialog.locator(".copy-button");
  await checkCopy(copy, secret);
  assert.ok(
    await copy.evaluate(
      (node, value) =>
        !node.outerHTML.includes(value) &&
        !node.parentElement.querySelector(".copy-feedback")?.textContent.includes(value),
      secret
    ),
    "Do not repeat a token in the button or clipboard feedback"
  );
  await click("Готово");
  assert.equal(await page.getByText(secret).count(), 0);
  await click("Отозвать токен Тестовый");
  await click("Отозвать");
  await dialog.getByText("Отозван", { exact: true }).waitFor();
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "detached" });
  await button(page, "Сброс пароля").click();
  await dialog.getByText(other.email).waitFor();
  await click("Закрыть профиль");
  await page.setViewportSize({ width: 390, height: 844 });
  await button(page, "Открыть меню разделов").click();
  await menu.click();
  const sections = dialog.getByRole("navigation", { name: "Разделы профиля" });
  const sessionsTab = button(sections, "Сессии");
  await sessionsTab.click();
  assert.equal(await sessionsTab.getAttribute("aria-pressed"), "true");
  await click("Завершить");
  await click("Завершить сессию");
  await dialog.getByText("Сессия завершена.").waitFor();
  await checkLayout(390);
  await click("Выйти со всех устройств");
  await click("Выйти везде");
  await page.locator("#auth-email").waitFor();
  assert.equal(await page.evaluate(() => localStorage.getItem("testhistory.sessionToken")), null);
  assert.deepEqual(changes, [
    "PATCH me",
    "POST password",
    "POST password",
    "POST users/profile-other/password",
    "POST tokens",
    "DELETE tokens/one",
    "DELETE sessions/other",
    "DELETE sessions"
  ]);
}
