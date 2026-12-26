import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { checkArchitecture } from "./guard-architecture.mjs";

function checkFixture(t, sources) {
  const root = mkdtempSync(path.join(tmpdir(), "testhistory-architecture-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const [file, text] of Object.entries({ "apps/web/src/main.tsx": "", ...sources })) {
    const target = path.join(root, file);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, text);
  }
  return checkArchitecture(root).violations;
}

test("follows mixed imports, re-exports and lazy TSX modules while excluding test-only files", (t) => {
  const violations = checkFixture(t, {
    "apps/web/src/main.tsx": 'import Page, { type Props } from "./page.js"; export default Page;',
    "apps/web/src/page.ts": 'export { type Props, default } from "./PageView.js";',
    "apps/web/src/PageView.tsx":
      'export type Props = {}; export default () => import("./Lazy.js");',
    "apps/web/src/Lazy.tsx":
      'import { type Props } from "./page.js"; export type LazyProps = Props;',
    "apps/web/src/PageView.test.tsx": "",
    "apps/web/src/PageView.spec.tsx": "",
    "apps/web/src/fixtures/Example.tsx": "",
    "apps/web/src/surfaceReadiness.helpers.tsx": "",
    "apps/api/src/testrail/adapter.test.ts": 'import type { FastifyRequest } from "fastify";'
  });
  assert.deepEqual(violations, []);
});

test("the web entry cannot reach a test fixture through a re-export", (t) => {
  const violations = checkFixture(t, {
    "apps/web/src/main.tsx": 'import "./api.js";',
    "apps/web/src/api.ts": 'export { demo } from "./testSupport/example.js";',
    "apps/web/src/testSupport/example.ts": 'export const demo = "example";'
  });
  assert.deepEqual(violations, [
    "Production UI imports test code: apps/web/src/testSupport/example.ts"
  ]);
});

test("type-only and test-only imports cannot make a production TSX module reachable", (t) => {
  const violations = checkFixture(t, {
    "apps/web/src/main.tsx": [
      'import type { Props } from "./Orphan.js";',
      'export { type Props as Options } from "./Orphan.js";',
      'type T = typeof import("./Orphan.js");',
      '// import "./Orphan.js";'
    ].join("\n"),
    "apps/web/src/example.test.tsx": 'import "./Orphan.js";',
    "apps/web/src/Orphan.tsx": 'import "./main.js"; export type Props = {};'
  });
  assert.deepEqual(violations, [
    "Unreachable from apps/web/src/main.tsx at runtime: apps/web/src/Orphan.tsx"
  ]);
});

test("detects self-cycles and cross-workspace runtime cycles even outside the web entry point", (t) => {
  const violations = checkFixture(t, {
    "packages/a/package.json": '{"name":"@example/a","main":"dist/index.js"}',
    "packages/a/src/index.ts": 'export type A = {}; export * from "./bridge.js";',
    "packages/a/src/bridge.ts": 'export const load = () => import("../../b/src/item.js");',
    "packages/b/src/item.ts": 'import { type A, load } from "@example/a"; export { load };',
    "apps/worker/src/self.ts": 'import "./self.js";'
  });
  assert.deepEqual(violations, [
    "Runtime cycle: apps/worker/src/self.ts -> apps/worker/src/self.ts",
    "Runtime cycle: packages/a/src/bridge.ts -> packages/b/src/item.ts -> packages/a/src/index.ts -> packages/a/src/bridge.ts"
  ]);
});

test("traces service dependencies through type-only barrels, inline import types and cycles", (t) => {
  const violations = checkFixture(t, {
    "apps/api/src/testrail/job.ts":
      'import type { Route } from "../bridge.js"; export type Job = Route;',
    "apps/api/src/bridge.ts": [
      'export type { Route } from "./routes/run.js";',
      'export type Request = import("fastify").FastifyRequest;',
      'export type { Job } from "./testrail/job.js";'
    ].join("\n"),
    "apps/api/src/routes/run.ts": "export type Route = {};",
    "apps/api/src/testManagement/run.ts": 'import { type Auth } from "../requestAuthContext.js";',
    "apps/api/src/requestAuthContext.ts": "export type Auth = {};"
  });
  assert.deepEqual(violations.sort(), [
    "Service depends on HTTP layer: apps/api/src/testManagement/run.ts -> apps/api/src/requestAuthContext.ts",
    "Service depends on HTTP layer: apps/api/src/testrail/job.ts -> apps/api/src/bridge.ts -> apps/api/src/routes/run.ts",
    "Service depends on HTTP layer: apps/api/src/testrail/job.ts -> apps/api/src/bridge.ts -> fastify"
  ]);
});
