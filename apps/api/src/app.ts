import swagger from "@fastify/swagger";
import swaggerUi from "@fastify/swagger-ui";
import { defaultArtifactPolicy } from "@testhistory/artifacts";
import Fastify from "fastify";
import { registerUploadTransport } from "./routes/uploadTransport.js";
import { registerUploadIngress } from "./uploadIngress.js";
import { registerApiRoutes } from "./routes/index.js";
import { createAppStore, type AppStore } from "./store.js";

export async function createApiApp(store: AppStore = createAppStore()) {
  const artifactPolicy = defaultArtifactPolicy();
  const bodyLimit = Math.max(1_048_576, artifactPolicy.chunkBytes * 2);
  const app = Fastify({
    logger: process.env.NODE_ENV !== "test",
    // Imported cases may use an entire qualified test name as their route ID.
    routerOptions: { maxParamLength: 2048 },
    bodyLimit
  });

  registerUploadIngress(
    app,
    store,
    bodyLimit,
    artifactPolicy.chunkBytes,
    artifactPolicy.maxUploadConcurrency
  );
  registerUploadTransport(app, bodyLimit, artifactPolicy.chunkBytes);

  await app.register(swagger, {
    openapi: {
      info: {
        title: "TestHistory API",
        description: "Allure-compatible Test Intelligence Platform API",
        version: "0.1.0"
      },
      tags: [
        { name: "system" },
        { name: "auth" },
        { name: "projects" },
        { name: "launches" },
        { name: "uploads" },
        { name: "artifacts" },
        { name: "test-cases" },
        { name: "test-plans" },
        { name: "test-runs" },
        { name: "milestones" },
        { name: "automation-jobs" },
        { name: "integrations" },
        { name: "quality-gates" },
        { name: "defects" },
        { name: "query" },
        { name: "analytics" },
        { name: "dashboards" },
        { name: "security" },
        { name: "mcp" }
      ]
    }
  });

  await app.register(swaggerUi, {
    routePrefix: "/docs",
    uiConfig: {
      docExpansion: "list",
      deepLinking: true
    }
  });

  app.addHook("onClose", async () => {
    await store.closePersistence?.();
  });

  await registerApiRoutes(app, store);
  return app;
}
