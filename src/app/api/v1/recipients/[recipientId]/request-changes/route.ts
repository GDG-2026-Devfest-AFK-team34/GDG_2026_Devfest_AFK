import { resolveRestAuth } from "@/server/auth";
import { requestChanges } from "@/server/services";
import {
  extractIdempotencyKey,
  handleApiRoute,
  readJsonObject,
  reqPositiveInt,
  reqString,
} from "../../../_lib/http";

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
      const reason = reqString(body, "reason", 2000);
      const idempotencyKey = extractIdempotencyKey(request, body);

      return requestChanges(ctx, recipientId, { expectedRevision, reason }, idempotencyKey);
    },
    { isMutation: true },
  );
}
