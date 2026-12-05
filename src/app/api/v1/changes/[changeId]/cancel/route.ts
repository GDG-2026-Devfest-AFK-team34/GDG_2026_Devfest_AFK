import { resolveRestAuth } from "@/server/auth";
import { cancelChange } from "@/server/services";
import {
  extractIdempotencyKey,
  handleApiRoute,
  optString,
  readJsonObject,
  reqPositiveInt,
} from "../../../_lib/http";

export async function POST(
  request: Request,
  context: { params: Promise<{ changeId: string }> },
) {
  return handleApiRoute(
    request,
    async () => {
      const ctx = await resolveRestAuth(request);
      const { changeId } = await context.params;
      const body = await readJsonObject(request);
      const expectedRevision = reqPositiveInt(body, "expectedRevision");
      const reason = optString(body, "reason", 2000);
      const idempotencyKey = extractIdempotencyKey(request, body);

      const detail = await cancelChange(ctx, changeId, { expectedRevision, reason }, idempotencyKey);
      return {
        data: detail,
        meta: { changeRevision: detail.change.revision },
      };
    },
    { isMutation: true },
  );
}
