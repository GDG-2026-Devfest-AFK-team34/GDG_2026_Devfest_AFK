import { DomainError, type ActivitySource, type RespondAction } from "@/domain";
import { resolveRestAuth } from "@/server/auth";
import { respondToChange } from "@/server/services";
import {
  extractIdempotencyKey,
  handleApiRoute,
  optString,
  readJsonObject,
  reqPositiveInt,
  reqString,
} from "../../../_lib/http";

const ACTIONS = new Set<RespondAction>(["acknowledge", "start", "block", "resume"]);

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
      const action = reqString(body, "action", 32) as RespondAction;
      if (!ACTIONS.has(action)) {
        throw new DomainError(
          400,
          "INVALID_INPUT",
          'action must be one of "acknowledge", "start", "block", "resume".',
          false,
          { field: "action" },
        );
      }
      const expectedRevision = reqPositiveInt(body, "expectedRevision");
      const reason = optString(body, "reason", 2000);
      const rawSource = optString(body, "source", 32);
      const source: ActivitySource | undefined =
        rawSource === "mcp" || rawSource === "browser_simulated" || rawSource === "seed"
          ? rawSource
          : undefined;
      const idempotencyKey = extractIdempotencyKey(request, body);

      return respondToChange(
        ctx,
        recipientId,
        { action, expectedRevision, reason, source },
        idempotencyKey,
      );
    },
    { isMutation: true },
  );
}
