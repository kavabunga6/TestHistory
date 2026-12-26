import ts from "typescript";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const repoRoot = process.cwd();
const sourceRoots = ["apps", "packages", "scripts"];
const sourceExtensions = new Set([".ts", ".tsx", ".js", ".mjs", ".mts", ".css"]);
const ignoredSegments = new Set([
  ".git",
  "coverage",
  "dist",
  "dist-types",
  "node_modules",
  ".turbo",
  ".vite"
]);

const defaultLimits = {
  productionLines: 700,
  testLines: 1200,
  scriptLines: 650,
  styleLines: 1000,
  functionLines: 400
};

const files = sourceRoots.flatMap((root) => listSourceFiles(path.join(repoRoot, root)));
const violations = [];

for (const absolutePath of files) {
  const relativePath = normalizePath(path.relative(repoRoot, absolutePath));
  const text = readFileSync(absolutePath, "utf8");
  const lineCount = countLines(text);
  const limit = limitFor(relativePath);
  if (
    lineCount > defaultLimits.functionLines &&
    !isTest(relativePath) &&
    !relativePath.endsWith(".css")
  ) {
    checkFunctionSizes(relativePath, text);
  }
  if (lineCount > limit) {
    violations.push(
      `${relativePath}: ${lineCount} lines exceeds ${limit}. Split by feature/package before adding more code.`
    );
  }
}

if (violations.length > 0) {
  console.error(["Module size guard failed:", ...violations.map((item) => `- ${item}`)].join("\n"));
  process.exit(1);
}

console.log("Module size guard passed for " + files.length + " files.");

function checkFunctionSizes(file, source) {
  const module = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  function visit(node) {
    if (ts.isFunctionLike(node) && node.body) {
      const first = module.getLineAndCharacterOfPosition(node.getStart(module)).line + 1;
      const lines = module.getLineAndCharacterOfPosition(node.end).line - first + 2;
      if (lines > defaultLimits.functionLines) {
        const name = node.name?.getText(module) ?? node.parent.name?.getText(module) ?? "callback";
        violations.push(
          file +
            ":" +
            first +
            " " +
            name +
            " spans " +
            lines +
            " lines. Extract responsibilities into functions of at most " +
            defaultLimits.functionLines +
            " lines."
        );
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(module);
}

function isTest(file) {
  return /\.(test|spec)\./.test(file);
}

function listSourceFiles(root) {
  if (!statSafe(root)?.isDirectory()) {
    return [];
  }

  const found = [];
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (ignoredSegments.has(entry.name)) {
      continue;
    }

    const absolutePath = path.join(root, entry.name);
    if (entry.isDirectory()) {
      found.push(...listSourceFiles(absolutePath));
      continue;
    }

    if (entry.isFile() && sourceExtensions.has(path.extname(entry.name))) {
      found.push(absolutePath);
    }
  }
  return found;
}

function limitFor(relativePath) {
  if (relativePath.startsWith("scripts/")) {
    return defaultLimits.scriptLines;
  }
  if (isTest(relativePath)) {
    return defaultLimits.testLines;
  }
  if (relativePath.endsWith(".css")) {
    return defaultLimits.styleLines;
  }
  return defaultLimits.productionLines;
}

function countLines(text) {
  if (text.length === 0) {
    return 0;
  }
  return text.split(/\r\n|\r|\n/).length;
}

function normalizePath(filePath) {
  return filePath.split(path.sep).join("/");
}

function statSafe(filePath) {
  try {
    return statSync(filePath);
  } catch {
    return undefined;
  }
}
