import { globSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const webRoot = "apps/web/src";
const catalog = /^i18n\/([a-zA-Z]+Text)\.ts$/;
// The server persists these exact v1 identifiers, including Russian values.
const wireFormat = "referenceScreens/dashboardStorageValues.ts";
const isTest =
  /(?:\.(?:test|spec)\.|^testSupport\/|^surfaceReadiness\.|^m1Workspace\.testResponses\.ts$)/;
const visibleAttrs = new Set([
  "aria-label",
  "alt",
  "title",
  "label",
  "actionLabel",
  "placeholder",
  "data-label",
  "emptyText",
  "description",
  "readyText",
  "emptyMessage",
  "copy",
  "body",
  "text"
]);

function tokens(value) {
  return (value.match(/\{\w+\}/g) ?? []).sort().join(" ");
}

function checkCatalogEntry(node, report) {
  const value = node.initializer;
  if (
    !ts.isCallExpression(value) ||
    !ts.isIdentifier(value.expression) ||
    !["message", "text", "searchable"].includes(value.expression.text) ||
    value.arguments.length !== 2 ||
    !value.arguments.every((arg) => ts.isStringLiteralLike(arg) && arg.text.trim())
  ) {
    report(node, "expected a Russian and an English string");
    return;
  }
  const [ru, en] = value.arguments.map((arg) => arg.text);
  const properName = ru === en && ["Русский", "English"].includes(ru);
  if (!properName && (/[а-яё]/i.test(en) || ru === en)) {
    report(node, "untranslated English label");
  }
  if (tokens(ru) !== tokens(en)) report(node, "placeholders differ between translations");
  const indices = ru.match(/\{\d+\}/g) ?? [];
  if (
    indices.length > 0 !== (value.expression.text === "message") ||
    indices.some((part, i) => part !== "{" + i + "}")
  ) {
    report(node, "numbered placeholders must be consecutive and use message()");
  }
}

// Follow values rendered by JSX, leaving condition operands and protocol identifiers alone.
function isDisplayedValue(node) {
  let value = node;
  for (;;) {
    const parent = value.parent;
    if (
      ts.isParenthesizedExpression(parent) ||
      (ts.isConditionalExpression(parent) && parent.condition !== value) ||
      (ts.isBinaryExpression(parent) &&
        parent.right === value &&
        [
          ts.SyntaxKind.AmpersandAmpersandToken,
          ts.SyntaxKind.BarBarToken,
          ts.SyntaxKind.QuestionQuestionToken
        ].includes(parent.operatorToken.kind))
    ) {
      value = parent;
      continue;
    }
    const container = ts.isJsxExpression(parent) ? parent.parent : parent;
    return (
      ts.isJsxElement(container) ||
      ts.isJsxFragment(container) ||
      (ts.isJsxAttribute(container) && visibleAttrs.has(container.name.getText()))
    );
  }
}

function inspectSource(file, source, report, record) {
  const asCatalog = catalog.exec(file)?.[1];
  function visit(node) {
    if (asCatalog) {
      if (ts.isPropertyAssignment(node)) {
        record.define(asCatalog + "." + node.name.getText(source), node);
        checkCatalogEntry(node, report);
      }
    } else {
      if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression)) {
        record.use(node.expression.text + "." + node.name.text);
      }
      const jsx = ts.isJsxText(node);
      const literal = ts.isStringLiteralLike(node);
      if (
        jsx ||
        literal ||
        ts.isTemplateHead(node) ||
        ts.isTemplateMiddle(node) ||
        ts.isTemplateTail(node)
      ) {
        const label = node.text.trim();
        if (/[а-яё]/i.test(label) || (/\p{L}/u.test(label) && isDisplayedValue(node))) {
          report(node, "move UI text to a translation catalog");
        }
        if (label === "ru-RU" || label === "en-US") report(node, "use the document locale");
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
}

export function inspectTranslations(files) {
  const violations = [];
  const defined = new Map(),
    used = new Set();
  for (const [file, contents] of files) {
    if (isTest.test(file) || file === wireFormat || file === "i18n/language.ts") continue;
    if (file.endsWith(".css")) {
      if (/content:\s*["'][^"']*[а-яё]|\[(?:aria-label|title)=["'][^"']*[а-яё]/i.test(contents)) {
        violations.push(file + " - use semantic selectors and translated data-label attributes");
      }
      continue;
    }
    const source = ts.createSourceFile(file, contents, ts.ScriptTarget.Latest, true);
    const location = (node) =>
      file + ":" + (source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1);
    inspectSource(file, source, (node, why) => violations.push(location(node) + " - " + why), {
      define(key, node) {
        defined.set(key, location(node));
      },
      use(key) {
        used.add(key);
      }
    });
  }
  for (const [key, location] of defined) {
    if (!used.has(key)) violations.push(location + " - unused translation " + key);
  }
  return { violations, entries: defined.size };
}

if (path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const files = globSync("**/*.{tsx,ts,css}", { cwd: webRoot }).map((file) => [
    file.split(path.sep).join("/"),
    readFileSync(path.join(webRoot, file), "utf8")
  ]);
  const { violations, entries } = inspectTranslations(files);
  if (violations.length || !entries) {
    console.error(["UI translation guard failed", ...violations].join("\n"));
    process.exitCode = 1;
  } else console.log("UI translation guard passed (" + entries + " messages, ru/en)");
}
