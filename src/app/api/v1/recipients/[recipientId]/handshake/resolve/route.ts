import { resolveRestAuth } from "@/server/auth";
import { resolveHandshake } from "@/server/services";
import {
  extractIdempotencyKey,
  handleApiRoute,
  readJsonObject,
  reqPositiveInt,
  reqString,
} from "../../../../_lib/http";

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
      const note = reqString(body, "note", 2000);
      const idempotencyKey = extractIdempotencyKey(request, body);

      return resolveHandshake(ctx, recipientId, { expectedRevision, note }, idempotencyKey);
    },
    { isMutation: true },
  );
}
