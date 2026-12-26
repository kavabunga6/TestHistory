import type { PostgresPersistenceConfig } from "./postgres.js";

const inspectCustom = Symbol.for("nodejs.util.inspect.custom");

export function redactPostgresConnectionString(connectionString: string): string {
  try {
    const url = new URL(connectionString);
    if (url.password.length > 0) {
      url.password = "REDACTED";
    }
    return url.toString();
  } catch {
    return connectionString.replace(/(:\/\/[^:\s/?#]+:)([^@\s/?#]+)(@)/, "$1REDACTED$3");
  }
}

export function sanitizeDatabaseError(
  error: unknown,
  message: string,
  config: PostgresPersistenceConfig
): Error {
  const originalMessage = error instanceof Error ? error.message : String(error);
  const redactedMessage = redactSecrets(originalMessage, config.connectionString);
  return new Error(`${message} for ${describePostgresConfig(config)}: ${redactedMessage}`);
}

function redactSecrets(value: string, connectionString: string): string {
  return value
    .replaceAll(connectionString, redactPostgresConnectionString(connectionString))
    .replace(/(:\/\/[^:\s/?#]+:)([^@\s/?#]+)(@)/g, "$1REDACTED$3");
}

function describePostgresConfig(config: PostgresPersistenceConfig): string {
  return JSON.stringify(toRedactedConfig(config));
}

export function withRedactedInspect(config: PostgresPersistenceConfig): PostgresPersistenceConfig {
  const redacted = () => toRedactedConfig(config);
  Object.defineProperty(config, "toJSON", { value: redacted });
  Object.defineProperty(config, inspectCustom, { value: redacted });
  return config;
}

function toRedactedConfig(config: PostgresPersistenceConfig) {
  return {
    driver: config.driver,
    connectionString: redactPostgresConnectionString(config.connectionString),
    schema: config.schema,
    migrationsTable: config.migrationsTable,
    advisoryLockKey: config.advisoryLockKey,
    requireSsl: config.requireSsl
  };
}
