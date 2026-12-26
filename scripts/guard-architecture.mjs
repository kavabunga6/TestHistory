import { globSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const webEntry = "apps/web/src/main.tsx";
const services = /^apps\/api\/src\/(testrail|testManagement)\//;
const fastify = /^(fastify(?:\/|$)|@fastify\/)/;

function isTest(file) {
  return /\.(test|spec)\./.test(file) || /\/(__tests__|tests|testSupport)\//.test(file);
}

function isWebComponent(file) {
  return (
    file.startsWith("apps/web/src/") &&
    file.endsWith(".tsx") &&
    !isTest(file) &&
    !/\/(__fixtures__|fixtures)\/|fixtures?\.tsx$/i.test(file) &&
    file !== "apps/web/src/surfaceReadiness.helpers.tsx"
  );
}

function isHttpDependency(file) {
  return (
    fastify.test(file) ||
    file.startsWith("apps/api/src/routes/") ||
    file === "apps/api/src/requestAuthContext.ts"
  );
}

function sourceResolver(root, files) {
  // Resolve NodeNext's .js specifiers and workspace entry points against sources, even before build.
  const paths = {};
  for (const manifest of globSync("{apps,packages}/*/package.json", { cwd: root })) {
    const { name, main = "dist/index.js" } = JSON.parse(
      readFileSync(path.join(root, manifest), "utf8")
    );
    const dir = path.dirname(manifest).split(path.sep).join("/");
    paths[name] = [dir + "/" + main.replace(/^(?:\.\/)?dist\//, "src/")];
    paths[name + "/*"] = [dir + "/src/*", dir + "/*"];
    paths[name + "/dist/*"] = [dir + "/src/*"];
  }
  const options = {
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    allowJs: true,
    baseUrl: ".",
    paths
  };
  const host = { fileExists: (name) => files.has(name), readFile: () => undefined };
  return (file, specifier) => {
    if (fastify.test(specifier)) return specifier;
    return ts.resolveModuleName(specifier, file, options, host).resolvedModule?.resolvedFileName;
  };
}

function onlyTypes(bindings) {
  return bindings?.elements?.length > 0 && bindings.elements.every((item) => item.isTypeOnly);
}

function dependencies(source, add) {
  function visit(node) {
    if (ts.isImportDeclaration(node)) {
      const clause = node.importClause;
      add(
        node.moduleSpecifier,
        clause?.isTypeOnly || (!clause?.name && onlyTypes(clause?.namedBindings))
      );
    } else if (ts.isExportDeclaration(node)) {
      add(node.moduleSpecifier, node.isTypeOnly || onlyTypes(node.exportClause));
    } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) {
      add(node.argument.literal, true);
    } else if (
      ts.isImportEqualsDeclaration(node) &&
      ts.isExternalModuleReference(node.moduleReference)
    ) {
      add(node.moduleReference.expression, node.isTypeOnly);
    } else if (
      ts.isCallExpression(node) &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) && node.expression.text === "require"))
    ) {
      add(node.arguments[0], false);
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
}

function buildGraphs(root, files) {
  const resolve = sourceResolver(root, files);
  const all = new Map();
  const runtime = new Map();
  for (const file of files) {
    const text = readFileSync(path.join(root, file), "utf8");
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest);
    all.set(file, new Set());
    runtime.set(file, new Set());
    dependencies(source, (literal, typeOnly) => {
      if (!literal || !ts.isStringLiteralLike(literal)) return;
      const target = resolve(file, literal.text);
      if (!target) return;
      all.get(file).add(target);
      if (!typeOnly && !source.isDeclarationFile && files.has(target))
        runtime.get(file).add(target);
    });
  }
  return { all, runtime };
}

function findCycles(graph) {
  const done = new Set();
  const active = new Map();
  const stack = [];
  const cycles = [];
  function visit(file) {
    if (done.has(file)) return;
    if (active.has(file)) {
      cycles.push([...stack.slice(active.get(file)), file].join(" -> "));
      return;
    }
    active.set(file, stack.length);
    stack.push(file);
    for (const target of graph.get(file)) visit(target);
    stack.pop();
    active.delete(file);
    done.add(file);
  }
  for (const file of graph.keys()) visit(file);
  return cycles;
}

// A multi-source breadth-first search keeps one shortest explanation per forbidden dependency.
function reachable(graph, roots, stopAt) {
  const parents = new Map(roots.map((file) => [file, null]));
  for (const file of parents.keys()) {
    if (stopAt?.(file)) continue;
    for (const target of graph.get(file) ?? []) {
      if (!parents.has(target)) parents.set(target, file);
    }
  }
  return parents;
}

export function checkArchitecture(root) {
  const sources = globSync("{apps,packages}/*/src/**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}", {
    cwd: root
  });
  const files = new Set(sources.map((file) => file.split(path.sep).join("/")).sort());
  const { all, runtime } = buildGraphs(root, files);
  const violations = findCycles(runtime).map((chain) => "Runtime cycle: " + chain);
  const serviceFiles = [...files].filter((file) => services.test(file) && !isTest(file));
  const parents = reachable(all, serviceFiles, isHttpDependency);
  for (const target of parents.keys()) {
    if (!isHttpDependency(target)) continue;
    const chain = [];
    for (let file = target; file; file = parents.get(file)) chain.push(file);
    violations.push("Service depends on HTTP layer: " + chain.reverse().join(" -> "));
  }
  if (!files.has(webEntry)) {
    violations.push("Missing web entry point: " + webEntry);
  } else {
    const web = reachable(runtime, [webEntry]);
    for (const file of files) {
      if (web.has(file) && (isTest(file) || file.endsWith("/surfaceReadiness.helpers.tsx"))) {
        violations.push("Production UI imports test code: " + file);
      }
      if (isWebComponent(file) && !web.has(file)) {
        violations.push("Unreachable from " + webEntry + " at runtime: " + file);
      }
    }
  }
  return { fileCount: files.size, violations };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { fileCount, violations } = checkArchitecture(process.cwd());
  if (violations.length) {
    console.error(
      ["Architecture guard failed:", ...violations.map((item) => "- " + item)].join("\n")
    );
    process.exitCode = 1;
  } else {
    console.log("Architecture guard passed for " + fileCount + " modules.");
  }
}
