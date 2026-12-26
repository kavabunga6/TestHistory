import type {
  AutomatedTestSelector,
  Milestone,
  MilestoneRepository,
  TestRun,
  TestRunCase
} from "@testhistory/domain";
import type { FastifyInstance } from "fastify";
import type { AppStore } from "../store.js";
import { resolveCaseSelector } from "./caseSelector.js";
import {
  legacyResult,
  selectConfigurations,
  type RunContext,
  type ManualResult,
  type ResultFile
} from "@testhistory/domain";
import { registerTestInventory } from "./testInventory.js";
import { linkedRuns } from "../testrail/linkedDetails.js";
import { actorIdHeader } from "./project-auth.js";
import { invalidFileName, maxRunCases } from "../testManagement/limits.js";
import {
  createPlanningWriter,
  planningProject,
  planningWriteDenial
} from "./testPlanningAccess.js";
import {
  milestoneCreateSchema,
  milestoneListSchema,
  milestonePatchSchema,
  planPreviewSchema,
  runCreateSchema,
  runItemSchema,
  runListSchema,
  runPatchSchema,
  validateSelectorInput
} from "./testPlanningSchemas.js";

type ProjectParams = { projectId: string };
type RunParams = ProjectParams & { runId: string };
type RunCreate = Pick<TestRun, "name" | "testPlanId" | "milestoneId"> & {
  selector?: AutomatedTestSelector;
  configurationIds?: string[];
  suiteId?: string;
  baselineId?: string;
};
type RunPatch = {
  status?: TestRun["status"];
  milestoneId?: string | null;
  caseId?: string;
  result?: TestRunCase["result"];
  comment?: string;
  files?: { name: string; contentBase64: string }[];
};
type MilestoneCreate = Pick<Milestone, "name" | "description" | "dueDate">;
type MilestonePatch = Partial<Pick<Milestone, "name" | "description" | "status">> & {
  dueDate?: string | null;
};

const basePath = "/api/v1/projects/:projectId";
const runsPath = basePath + "/test-runs";
const milestonesPath = basePath + "/milestones";

async function checkMilestone(milestones: MilestoneRepository, projectId: string, id: string) {
  const milestone = await milestones.findById(projectId, id, true);
  if (!milestone) return { code: 400, message: "Milestone not found in this project" } as const;
  if (milestone.status === "closed") return { code: 409, message: "Milestone is closed" } as const;
}

export function registerTestRunRoutes(app: FastifyInstance, store: AppStore) {
  registerTestInventory(app, store);
  const write = createPlanningWriter(store);

  app.post<{ Params: ProjectParams; Body: { selector: AutomatedTestSelector } }>(
    basePath + "/test-plans/preview",
    { schema: planPreviewSchema, preValidation: validateSelectorInput },
    async (request, reply) => {
      const project = planningProject(store, request, reply);
      if (!project) return reply;
      try {
        const items = await resolveCaseSelector(store, project.id, request.body.selector);
        return { items, total: items.length };
      } catch (error) {
        return reply.code(400).send({ message: (error as Error).message });
      }
    }
  );

  app.get<{ Params: ProjectParams; Querystring: { milestoneId?: string } }>(
    runsPath,
    { schema: runListSchema },
    async (request, reply) => {
      const project = planningProject(store, request, reply);
      if (!project) return reply;
      const items = await store.repositories.testRuns.listByProject(
        project.id,
        request.query.milestoneId
      );
      return {
        items: await linkedRuns(store.repositories.testInventory, project.id, items),
        canWrite: !planningWriteDenial(request, project)
      };
    }
  );

  app.get<{ Params: RunParams }>(
    runsPath + "/:runId",
    { schema: runItemSchema },
    async (request, reply) => {
      const project = planningProject(store, request, reply);
      if (!project) return reply;
      const run = await store.repositories.testRuns.findById(project.id, request.params.runId);
      return run
        ? (await linkedRuns(store.repositories.testInventory, project.id, [run]))[0]
        : reply.code(404).send({ message: "Test run not found" });
    }
  );

  app.post<{ Params: ProjectParams; Body: RunCreate }>(
    runsPath,
    { schema: runCreateSchema, preValidation: validateSelectorInput },
    async (request, reply) => {
      const project = planningProject(store, request, reply, true);
      if (!project) return reply;
      const { name, testPlanId, milestoneId, selector, suiteId, baselineId, configurationIds } =
        request.body;
      if ([selector, testPlanId, suiteId, baselineId].filter((x) => x !== undefined).length !== 1)
        return reply.code(400).send({ message: "Specify exactly one run source" });
      const inventory = store.repositories.testInventory;
      const context: RunContext = {};
      if (configurationIds) {
        const values = selectConfigurations(
          await inventory.listGroups(project.id),
          configurationIds
        );
        if (!values)
          return reply.code(400).send({ message: "Select one configuration per project group" });
        context.configurations = values;
      }
      const baseline = baselineId
        ? await inventory.findBaseline(project.id, baselineId)
        : undefined;
      if (baselineId && !baseline) return reply.code(400).send({ message: "Unknown baseline" });
      if (baseline) {
        context.suiteId = baseline.suiteId;
        context.baselineId = baseline.id;
      }
      let source = selector;
      const suite = suiteId ? await inventory.findSuite(project.id, suiteId) : undefined;
      if (suiteId && !suite?.caseIds.length)
        return reply.code(400).send({ message: "Unknown or empty suite" });
      if (suite) {
        source = { testCaseIds: suite.caseIds };
        context.suiteId = suite.id;
      }
      if (testPlanId !== undefined) {
        const plan = await store.repositories.testPlans.findById(project.id, testPlanId);
        if (plan?.status !== "active") {
          return reply.code(400).send({ message: "Active test plan not found in this project" });
        }
        source = plan.selector;
      }
      let cases: TestRunCase[];
      try {
        if (
          baseline?.cases.length &&
          (
            await resolveCaseSelector(store, project.id, {
              testCaseIds: baseline.cases.map((item) => item.id)
            })
          ).length !== baseline.cases.length
        )
          return reply.code(409).send({ message: "Baseline has missing or archived cases" });
        const items = baseline
          ? baseline.cases.map(({ id, name, automationId, automationIds }) => ({
              id,
              name,
              ...(automationId ? { automationId } : {}),
              ...(automationIds ? { automationIds } : {})
            }))
          : await resolveCaseSelector(store, project.id, source!);
        if (suite && items.length !== suite.caseIds.length)
          return reply.code(409).send({ message: "Suite has missing or archived cases" });
        if (!items.length || items.length > maxRunCases) {
          return reply
            .code(400)
            .send({ message: `Select between 1 and ${maxRunCases} cases for the test run` });
        }
        cases = items.map((item) => ({ ...item, result: "untested" }));
      } catch (error) {
        return reply.code(400).send({ message: (error as Error).message });
      }
      return write(request, reply, async ({ milestones }) => {
        if (milestoneId !== undefined) {
          const denied = await checkMilestone(milestones, project.id, milestoneId);
          if (denied) return denied;
        }
        return {
          resource: {
            id: crypto.randomUUID(),
            projectId: project.id,
            name: name.trim(),
            status: "open",
            createdAt: new Date().toISOString(),
            cases,
            ...(Object.keys(context).length ? { context } : {}),
            ...(testPlanId !== undefined ? { testPlanId } : {}),
            ...(milestoneId !== undefined ? { milestoneId } : {})
          }
        };
      });
    }
  );

  app.patch<{ Params: RunParams; Body: RunPatch }>(
    runsPath + "/:runId",
    {
      schema: runPatchSchema,
      preValidation: async (request, reply) => {
        const files = request.body?.files;
        if (
          files !== undefined &&
          (!Array.isArray(files) ||
            files.some(
              (file) => typeof file?.name !== "string" || typeof file?.contentBase64 !== "string"
            ))
        )
          return reply.code(400).send({ message: "Invalid manual result attachments" });
      }
    },
    async (request, reply) => {
      const project = planningProject(store, request, reply, true);
      if (!project) return reply;
      const { caseId, result, comment, status, milestoneId, files } = request.body;
      const grading = result !== undefined || comment !== undefined;
      const attachments: ResultFile[] = [];
      const bodies = new Map<string, string>();
      let totalBytes = 0;
      for (const { name, contentBase64 } of files ?? []) {
        const data = Buffer.from(contentBase64, "base64");
        totalBytes += data.length;
        if (
          !grading ||
          !data.length ||
          totalBytes > 2097152 ||
          data.toString("base64") !== contentBase64 ||
          invalidFileName.test(name) ||
          ["..", "."].includes(name.trim())
        )
          return reply.code(400).send({ message: "Invalid manual result attachment" });
        const id = crypto.randomUUID();
        attachments.push({ id, name: name.trim(), size: data.length });
        bodies.set(id, contentBase64);
      }
      if (grading !== (caseId !== undefined)) {
        return reply.code(400).send({ message: "Supply caseId and a result or comment together" });
      }
      if (!grading && status === undefined && milestoneId === undefined) {
        return reply.code(400).send({ message: "Test run update is empty" });
      }
      return write(request, reply, async ({ testRuns, milestones, testInventory }) => {
        const current = await testRuns.findById(project.id, request.params.runId, true);
        if (!current) return { code: 404, message: "Test run not found" };
        const run = { ...current, status: status ?? current.status };
        if (milestoneId === null) delete run.milestoneId;
        else if (milestoneId !== undefined && milestoneId !== current.milestoneId) {
          const denied = await checkMilestone(milestones, project.id, milestoneId);
          if (denied) return denied;
          run.milestoneId = milestoneId;
        }
        if (!grading) return { resource: run };
        if (current.status === "closed")
          return { code: 409, message: "Reopen the run before grading" };
        const index = current.cases.findIndex((item) => item.id === caseId);
        const item = current.cases[index];
        if (!item) return { code: 400, message: "Case is not part of this test run" };
        const changedCase = { ...item, result: result ?? item.result };
        if (comment !== undefined) {
          if (comment.trim()) changedCase.comment = comment.trim();
          else delete changedCase.comment;
        }
        run.cases = current.cases.slice();
        run.cases[index] = changedCase;
        const previous = current.context?.testRail ? [] : legacyResult(item);
        const entries: ManualResult[] =
          previous.length &&
          !(await testInventory.listResults(project.id, run.id, item.id, 1, 0)).length
            ? previous
            : [];
        entries.push({
          id: crypto.randomUUID(),
          caseId: item.id,
          kind: result === undefined ? "comment" : "result",
          result: changedCase.result,
          createdAt: new Date().toISOString(),
          actorId: actorIdHeader(request) ?? "system",
          ...(changedCase.comment ? { comment: changedCase.comment } : {}),
          ...(attachments.length ? { files: attachments } : {})
        });
        await testInventory.appendResults(project.id, run.id, entries, bodies);
        return { resource: run, changedCase };
      });
    }
  );

  app.get<{ Params: ProjectParams }>(
    milestonesPath,
    { schema: milestoneListSchema },
    async (request, reply) => {
      const project = planningProject(store, request, reply);
      if (!project) return reply;
      const items = await store.repositories.milestones.listByProject(project.id);
      return { items, canWrite: !planningWriteDenial(request, project) };
    }
  );

  app.post<{ Params: ProjectParams; Body: MilestoneCreate }>(
    milestonesPath,
    { schema: milestoneCreateSchema },
    async (request, reply) => {
      const project = planningProject(store, request, reply, true);
      if (!project) return reply;
      const { name, dueDate, description } = request.body;
      return write(request, reply, async () => ({
        resource: {
          id: crypto.randomUUID(),
          projectId: project.id,
          name: name.trim(),
          status: "open",
          createdAt: new Date().toISOString(),
          ...(description?.trim() ? { description: description.trim() } : {}),
          ...(dueDate !== undefined ? { dueDate } : {})
        }
      }));
    }
  );

  app.patch<{ Params: ProjectParams & { milestoneId: string }; Body: MilestonePatch }>(
    milestonesPath + "/:milestoneId",
    { schema: milestonePatchSchema },
    async (request, reply) => {
      const project = planningProject(store, request, reply, true);
      if (!project) return reply;
      const { name, dueDate, description, status } = request.body;
      if (!Object.keys(request.body).length)
        return reply.code(400).send({ message: "Milestone update is empty" });
      return write(request, reply, async ({ milestones }) => {
        const current = await milestones.findById(project.id, request.params.milestoneId, true);
        if (!current) return { code: 404, message: "Milestone not found" };
        const milestone = { ...current };
        if (name !== undefined) milestone.name = name.trim();
        if (status !== undefined) milestone.status = status;
        if (dueDate === null) delete milestone.dueDate;
        else if (dueDate !== undefined) milestone.dueDate = dueDate;
        if (description !== undefined) {
          if (description.trim()) milestone.description = description.trim();
          else delete milestone.description;
        }
        return { resource: milestone };
      });
    }
  );
}
