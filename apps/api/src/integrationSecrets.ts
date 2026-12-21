import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

export function encryptIntegrationSecret(
  secret: string,
  env: NodeJS.ProcessEnv = process.env,
  context?: string
): string | undefined {
  const masterKey = integrationMasterKey(env);
  if (masterKey === undefined) return undefined;
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", masterKey, iv);
  if (context !== undefined) cipher.setAAD(Buffer.from(context, "utf8"));
  const ciphertext = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1.${iv.toString("base64url")}.${tag.toString("base64url")}.${ciphertext.toString("base64url")}`;
}

export function decryptIntegrationSecret(
  value: string,
  env: NodeJS.ProcessEnv = process.env,
  context?: string
): string | undefined {
  const masterKey = integrationMasterKey(env);
  if (masterKey === undefined) return undefined;
  const [version, ivValue, tagValue, ciphertextValue, extra] = value.split(".");
  if (version !== "v1" || !ivValue || !tagValue || !ciphertextValue || extra !== undefined)
    return undefined;
  try {
    const iv = Buffer.from(ivValue, "base64url");
    const tag = Buffer.from(tagValue, "base64url");
    const ciphertext = Buffer.from(ciphertextValue, "base64url");
    if (
      iv.length !== 12 ||
      tag.length !== 16 ||
      iv.toString("base64url") !== ivValue ||
      tag.toString("base64url") !== tagValue ||
      ciphertext.toString("base64url") !== ciphertextValue
    )
      return undefined;
    const decipher = createDecipheriv("aes-256-gcm", masterKey, iv, { authTagLength: 16 });
    if (context !== undefined) decipher.setAAD(Buffer.from(context, "utf8"));
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
  } catch {
    return undefined;
  }
}

export function hasIntegrationMasterKey(env: NodeJS.ProcessEnv = process.env): boolean {
  return integrationMasterKey(env) !== undefined;
}

function integrationMasterKey(env: NodeJS.ProcessEnv): Buffer | undefined {
  const value = env.TESTHISTORY_INTEGRATION_MASTER_KEY;
  if (value === undefined || value.length < 32) return undefined;
  return createHash("sha256").update(value).digest();
}
