import { parseArgs } from "node:util";
import { analyzeRail, listRailProjects } from "../apps/api/src/testrail/analyze.ts";
import { RailError, TestRailReader } from "../apps/api/src/testrail/client.ts";

const controller = new AbortController();
process.once("SIGINT", () => controller.abort());
process.once("SIGTERM", () => controller.abort());
try {
  const { values } = parseArgs({
    options: {
      project: { type: "string" },
      detailed: { type: "boolean" },
      help: { type: "boolean" }
    }
  });
  const { TESTRAIL_URL, TESTRAIL_EMAIL, TESTRAIL_API_KEY, TESTRAIL_DEPLOYMENT } = process.env;
  if (values.help) {
    console.log(
      "Set TESTRAIL_URL, TESTRAIL_EMAIL, TESTRAIL_API_KEY and TESTRAIL_DEPLOYMENT (cloud/server). Run npm run --silent testrail:analyze -- [--project ID] [--detailed]. See docs/testrail.md."
    );
  } else {
    if (
      !TESTRAIL_URL ||
      !TESTRAIL_EMAIL ||
      !TESTRAIL_API_KEY ||
      !["cloud", "server"].includes(TESTRAIL_DEPLOYMENT)
    )
      throw new RailError("missing-environment");
    if (
      values.project !== undefined &&
      (!/^[1-9]\d*$/.test(values.project) || !Number.isSafeInteger(Number(values.project)))
    )
      throw new RailError("invalid-project");
    if (values.detailed && !values.project) throw new RailError("project-required");
    const reader = new TestRailReader(
      {
        baseUrl: TESTRAIL_URL,
        email: TESTRAIL_EMAIL,
        apiKey: TESTRAIL_API_KEY,
        deployment: TESTRAIL_DEPLOYMENT
      },
      AbortSignal.any([controller.signal, AbortSignal.timeout(3_600_000)]),
      100_000
    );
    const output = values.project
      ? await analyzeRail(reader, Number(values.project), Boolean(values.detailed))
      : { projects: await listRailProjects(reader) };
    console.log(JSON.stringify(output, null, 2));
    if (output.status === "partial") process.exitCode = 2;
  }
} catch (error) {
  console.error(
    "TestRail analysis failed (%s). See docs/testrail.md.",
    error instanceof RailError ? error.reason : "invalid-input-or-internal-error"
  );
  process.exitCode = 1;
}
