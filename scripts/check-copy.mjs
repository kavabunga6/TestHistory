import assert from "node:assert/strict";

// Never use the workstation clipboard. Only synthetic identifiers are compared.
export async function checkCopy(control, expectedValue) {
  const id =
    expectedValue ??
    (await control.evaluate((button) => button.parentElement.querySelector("code")?.title));
  await control.page().evaluate((expected) => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        wroteExpectedValue: false,
        async writeText(value) {
          if (!value || (expected && value !== expected)) throw new Error("Unexpected copy value");
          this.wroteExpectedValue = true;
        }
      }
    });
  }, id);
  await control.click();
  await control.and(control.page().locator('[data-state="copied"]')).waitFor();
  assert.ok(
    await control.evaluate(() => navigator.clipboard.wroteExpectedValue),
    "No clipboard write"
  );
  const status = control.locator("..").locator(".copy-feedback").first();
  await status.waitFor();
  assert.ok(
    await status.evaluate((el) => el.getAttribute("role") === "status" && !!el.textContent?.trim())
  );
}
