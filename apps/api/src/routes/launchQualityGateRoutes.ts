import {
  evaluateQualityGate,
  type DefectMuteRecord,
  type Launch as DomainLaunch,
  type QualityGateDefectMuteRule,
  type QualityGateRule,
  type QualityGateThresholds
} from "@testhistory/domain";
import type { FastifyInstance } from "fastify";
import type { AppStore } from "../store.js";
import { defectMuteRecordSchema, qualityGateThresholdSchema } from "./launchHelpers.js";
import { activeMutesForProject, resolveLaunchRead } from "./launchReadAccess.js";

type QualityGateEvaluationRequestBody = {
  rules?: QualityGateRule[];
  thresholds?: QualityGateThresholds;
  defectMutes?: DefectMuteRecord[];
  defectMuteRules?: QualityGateDefectMuteRule[];
};

const persistedDefectMuteRules: QualityGateDefectMuteRule[] = [
  "newFailures",
  "failedBrokenTotal",
  "criticalFailures"
].map((metric) => ({
  code: `persisted-quarantine-${metric}`,
  reasonCode: `quality_gate.${metric}`,
  mode: "exclude_muted_affected_tests"
}));

persistedDefectMuteRules.push(
  {
    code: "persisted-quarantine-failed",
    reasonCode: "quality_gate.rule.failed.lte",
    mode: "exclude_muted_affected_tests"
  },
  {
    code: "persisted-quarantine-broken",
    reasonCode: "quality_gate.rule.broken.lte",
    mode: "exclude_muted_affected_tests"
  }
);

export function registerLaunchQualityGateRoutes(app: FastifyInstance, store: AppStore) {
  app.get<{ Params: { launchId: string } }>(
    "/api/v1/launches/:launchId/quality-gate",
    {
      preValidation: (request, _reply, done) => {
        (request as { body: QualityGateEvaluationRequestBody }).body ??= {};
        done();
      },
      schema: {
        tags: ["quality-gates"],
        params: {
          type: "object",
          required: ["launchId"],
          properties: { launchId: { type: "string" } }
        }
      }
    },
    async (request, reply) => {
      const access = resolveLaunchRead(store, request, "quality-gates:evaluate");
      if (access.statusCode !== undefined) return reply.code(access.statusCode).send(access.body);
      const { launch } = access;

      return evaluateQualityGate(launch as DomainLaunch, {
        defectMutes: await activeMutesForProject(store, launch.projectId),
        defectMuteRules: persistedDefectMuteRules
      });
    }
  );

  app.post<{ Params: { launchId: string }; Body?: QualityGateEvaluationRequestBody }>(
    "/api/v1/launches/:launchId/quality-gate",
    {
      schema: {
        tags: ["quality-gates"],
        params: {
          type: "object",
          required: ["launchId"],
          properties: { launchId: { type: "string" } }
        },
        body: {
          anyOf: [
            {
              type: "object",
              additionalProperties: false,
              properties: {
                rules: {
                  type: "array",
                  items: {
                    type: "object",
                    required: ["metric", "op", "value", "severity"],
                    additionalProperties: false,
                    properties: {
                      metric: {
                        type: "string",
                        enum: ["failed", "broken", "unknown", "passRate", "total"]
                      },
                      op: { type: "string", enum: ["lte", "gte"] },
                      value: { type: "number" },
                      severity: { type: "string", enum: ["warn", "fail"] }
                    }
                  }
                },
                thresholds: {
                  type: "object",
                  additionalProperties: false,
                  properties: {
                    newFailures: qualityGateThresholdSchema(),
                    failedBrokenTotal: qualityGateThresholdSchema(),
                    criticalFailures: qualityGateThresholdSchema(),
                    flakyTests: qualityGateThresholdSchema(),
                    durationRegressions: qualityGateThresholdSchema(),
                    unknown: qualityGateThresholdSchema(),
                    passRate: qualityGateThresholdSchema(),
                    criticalLabels: {
                      type: "object",
                      additionalProperties: {
                        type: "array",
                        items: { type: "string" }
                      }
                    }
                  }
                },
                defectMutes: {
                  type: "array",
                  items: defectMuteRecordSchema()
                },
                defectMuteRules: {
                  type: "array",
                  items: {
                    type: "object",
                    required: ["code", "reasonCode", "mode"],
                    additionalProperties: false,
                    properties: {
                      code: { type: "string" },
                      reasonCode: { type: "string" },
                      mode: {
                        type: "string",
                        enum: ["exclude_muted_affected_tests"]
                      }
                    }
                  }
                }
              }
            },
            { type: "null" }
          ]
        }
      }
    },
    async (request, reply) => {
      const access = resolveLaunchRead(store, request, "quality-gates:evaluate");
      if (access.statusCode !== undefined) return reply.code(access.statusCode).send(access.body);
      const { launch } = access;

      const persistedMutes = await activeMutesForProject(store, launch.projectId);
      const body = request.body;
      if (
        body?.thresholds !== undefined ||
        body?.defectMutes !== undefined ||
        body?.defectMuteRules !== undefined ||
        persistedMutes.length > 0
      ) {
        return evaluateQualityGate(launch as DomainLaunch, {
          ...(body?.rules !== undefined ? { rules: body.rules } : {}),
          ...(body?.thresholds !== undefined ? { thresholds: body.thresholds } : {}),
          defectMutes: body?.defectMutes ?? persistedMutes,
          defectMuteRules: body?.defectMuteRules ?? persistedDefectMuteRules
        });
      }

      return evaluateQualityGate(launch as DomainLaunch, body?.rules);
    }
  );
}
