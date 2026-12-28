import type { FastifyInstance, FastifyRequest } from "fastify";
import { promisify } from "node:util";
import { gunzip } from "node:zlib";
import { isAuthRoute } from "../requestAuthContext.js";
import { chunkRoute, jsonRoute } from "../uploadIngress.js";

const unpack = promisify(gunzip);
const binaryParts = new WeakMap<FastifyRequest, Buffer>();

function badInput(statusCode: number, message: string): never {
  throw Object.assign(new Error(message), { statusCode });
}

async function decode(request: FastifyRequest, bytes: Buffer, limit: number) {
  const coding = request.headers["content-encoding"]?.trim().toLowerCase();
  if (!coding || coding === "identity") {
    if (bytes.length > limit) badInput(413, "Request too large");
    return bytes;
  }
  if (coding !== "gzip" || ![chunkRoute, jsonRoute].includes(request.routeOptions.url ?? "")) {
    badInput(415, "Unsupported content encoding");
  }
  try {
    return await unpack(bytes, { maxOutputLength: limit });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ERR_BUFFER_TOO_LARGE")
      badInput(413, "Request too large");
    badInput(400, "Invalid compressed request");
  }
}

export function readBinaryPart(request: FastifyRequest) {
  const bytes = binaryParts.get(request);
  binaryParts.delete(request);
  return bytes;
}

// Fastify limits wire bytes independently. The decoded limit also applies to concatenated gzip members.
export function registerUploadTransport(
  app: FastifyInstance,
  bodyLimit: number,
  chunkLimit: number
) {
  app.removeContentTypeParser("application/json");
  app.addContentTypeParser(
    "application/json",
    { parseAs: "buffer" },
    async (request: FastifyRequest, body: Buffer) => {
      const source = (await decode(request, body, bodyLimit)).toString("utf8");
      if (
        !isAuthRoute(request) &&
        request.routeOptions.url !== jsonRoute &&
        request.routeOptions.url !== chunkRoute
      )
        (request as typeof request & { rawBody?: string }).rawBody = source;
      try {
        return JSON.parse(source);
      } catch {
        // Parsing errors must never echo submitted credentials or report contents.
        badInput(400, "Invalid JSON");
      }
    }
  );
  app.addContentTypeParser(
    "application/octet-stream",
    { parseAs: "buffer", bodyLimit: chunkLimit },
    async (request: FastifyRequest, body: Buffer) => {
      if (request.routeOptions.url !== chunkRoute) badInput(415, "Unsupported content type");
      const pathHeader = request.headers["x-testhistory-path"];
      const sha256 = request.headers["x-testhistory-sha256"];
      if (
        typeof pathHeader !== "string" ||
        !pathHeader ||
        typeof sha256 !== "string" ||
        !/^[0-9a-f]{64}$/.test(sha256)
      ) {
        badInput(400, "Expected a file path and checksum");
      }
      let path: string;
      try {
        path = decodeURIComponent(pathHeader);
      } catch {
        badInput(400, "Invalid file path");
      }
      binaryParts.set(request, await decode(request, body, chunkLimit));
      return { path, sha256, content: "" };
    }
  );
}
