import type { FastifyReply, FastifyRequest } from "fastify";
import { caseContentError } from "../testManagement/caseContent.js";

// Reject malformed replacements before Fastify can drop unknown keys or coerce
// scalars, which would otherwise let a typo silently erase saved properties.
export async function validateCaseProperties(request: FastifyRequest, reply: FastifyReply) {
  const message = caseContentError(request.body);
  if (message) return reply.code(400).send({ message });
}
