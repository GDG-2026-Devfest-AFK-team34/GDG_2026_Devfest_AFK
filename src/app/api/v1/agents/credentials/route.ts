/**
 * POST /api/v1/agents/credentials (owner only, durable backend only).
 * Issues a project-scoped agent credential for the MCP endpoint. Body is either
 * `{ agentId }` (existing agent) or `{ displayName, program }` (new agent).
 * The raw token is returned once.
 */
import { z } from "zod";
import { httpStatus } from "@/domain/api";
import { uuid } from "@/domain/contracts";
import { durableAuth } from "@/server/auth/durable";
import { BusinessError, ensure } from "@/server/services/core";
import { backend } from "@/server/services/integration";

const label = z.string().trim().min(1).max(120);
const BodySchema = z.union([
  z.strictObject({ agentId: uuid }),
  z.strictObject({ displayName: label, program: label }),
]);

export async function POST(request: Request) {
  const requestId = crypto.randomUUID();
  const headers = { "Cache-Control": "no-store" };
  try {
    const { db } = backend();
    const auth = durableAuth(db);
    const ctx = await auth.resolve(request);
    ensure(ctx.role === "owner", "FORBIDDEN", "Only the project owner can issue agent credentials");
    const origin = process.env.APP_ORIGIN ?? new URL(request.url).origin;
    ensure(request.headers.get("Origin") === origin, "FORBIDDEN", "Invalid request origin");
    let body: unknown;
    try { body = await request.json(); } catch { throw new BusinessError("INVALID_INPUT", "Expected JSON request body"); }
    const data = await auth.issueAgentCredential(ctx, BodySchema.parse(body));
    return Response.json({ data, meta: { requestId } }, { status: 201, headers });
  } catch (e) {
    const error = e instanceof BusinessError ? e
      : e instanceof z.ZodError ? new BusinessError("INVALID_INPUT", "Request did not match the API schema", e.issues)
      : new BusinessError("INTERNAL_ERROR");
    if (error !== e && error.code === "INTERNAL_ERROR") console.error("[commonground/auth] credential issuance failed:", e instanceof Error ? e.message : e);
    return Response.json(
      { error: { code: error.code, message: error.message, retryable: httpStatus[error.code] >= 500, details: error.details }, meta: { requestId } },
      { status: httpStatus[error.code], headers },
    );
  }
}
