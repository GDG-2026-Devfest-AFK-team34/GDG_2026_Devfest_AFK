import { DomainError, type ActivitySource, type HandshakeStatus } from "@/domain";
import { resolveRestAuth } from "@/server/auth";
import { submitHandshake } from "@/server/services";
import {
  extractIdempotencyKey,
  handleApiRoute,
  optString,
  optStringArray,
  readJsonObject,
  reqPositiveInt,
  reqString,
} from "../../../_lib/http";

const STATUSES = new Set<HandshakeStatus>(["ACCEPTED", "NEEDS_CLARIFICATION", "OBJECTED"]);

export async function POST(
  request: Request,
  context: { params: Promise<{ recipientId: string }> },
) {
  return handleApiRoute(
    request,
    async () => {
      const ctx = await resolveRestAuth(request);
      const { recipientId } = await context.params;
      const body = await readJsonObject(request);
      const expectedRevision = reqPositiveInt(body, "expectedRevision");
      const understoodIntent = reqString(body, "understoodIntent", 4000);
      const responseStatus = reqString(body, "responseStatus", 32) as HandshakeStatus;
      if (!STATUSES.has(responseStatus)) {
        throw new DomainError(
          400,
          "INVALID_INPUT",
          'responseStatus must be "ACCEPTED", "NEEDS_CLARIFICATION", or "OBJECTED".',
          false,
          { field: "responseStatus" },
        );
      }
      const affectedTasks = optStringArray(body, "affectedTasks", 50);
      const plannedChanges = optStringArray(body, "plannedChanges", 50);
      const concerns = optStringArray(body, "concerns", 50);
      const rawSource = optString(body, "source", 32);
      const source: ActivitySource | undefined =
        rawSource === "mcp" || rawSource === "browser_simulated" || rawSource === "seed"
          ? rawSource
          : undefined;
      const idempotencyKey = extractIdempotencyKey(request, body);

      return submitHandshake(
        ctx,
        recipientId,
        {
          expectedRevision,
          understoodIntent,
          affectedTasks,
          plannedChanges,
          concerns,
          responseStatus,
          source,
        },
        idempotencyKey,
      );
    },
    { isMutation: true },
  );
}
