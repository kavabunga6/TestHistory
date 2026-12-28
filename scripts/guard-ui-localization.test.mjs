import test from "node:test";
import assert from "node:assert/strict";
import { inspectTranslations } from "./guard-ui-localization.mjs";

const check = (entry, view) =>
  inspectTranslations([
    ["i18n/demoText.ts", "export const demoText = { greeting: " + entry + " };"],
    ["Demo.tsx", view],
    ["Demo.test.tsx", 'expect(value).toBe("Привет");']
  ]).violations;

test("translation guard accepts reordered parameters and requires production usage", () => {
  const entry = 'message("От {0} до {1}", "To {1} from {0}")';
  assert.deepEqual(check(entry, "<h1>{demoText.greeting(1,2)}</h1>"), []);
  assert.equal(check(entry, "<h1/>").length, 1);
  assert.deepEqual(
    check(entry, '<button>{state === "busy" ? demoText.greeting(1,2) : null}</button>'),
    []
  );
  assert.equal(
    check(entry, '<button title={demoText.greeting(1,2)}>{busy ? "Saving" : "Save"}</button>')
      .length,
    2
  );
});

test("translation guard rejects missing texts, extra or lost placeholders, and label literals", () => {
  for (const entry of [
    'text("Привет", "")',
    'text("Вход", "Вход")',
    'message("{0} файлов", "Files")',
    'message("{1} файлов", "{1} files")',
    'message("{0} файл", "{0} and {0}")',
    'text("Имя {value}", "Name")'
  ]) {
    assert.ok(check(entry, "<h1>{demoText.greeting}</h1>").length > 0, entry);
  }
  for (const jsx of [
    "<p>Привет</p>",
    "<p>Welcome</p>",
    "<strong>TestHistory</strong>",
    '<small>{"THQL"}</small>',
    '<input placeholder={"qa-lead"}/>',
    '<input aria-label={enabled ? "Save" : null}/>',
    '<button>{failed && "Retry"}</button>',
    '<p>{message ?? "Missing"}</p>',
    '<input placeholder="https://tracker.example/browse/{value}"/>',
    '<input placeholder="Name"/>',
    '<button aria-label="Закрыть"/>',
    'alert("\\u041f\\u0440")',
    'value.toLocaleString("ru-RU")'
  ]) {
    assert.equal(check('text("Привет", "Hello")', "void demoText.greeting;" + jsx).length, 1, jsx);
  }
  assert.equal(
    inspectTranslations([["a.css", ".a::before{content: 'Дни';}"]]).violations.length,
    1
  );
});
