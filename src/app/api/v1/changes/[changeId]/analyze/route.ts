import { resolveRestAuth } from "@/server/auth";
import { analyzeChange } from "@/server/services";
import {
  extractIdempotencyKey,
  handleApiRoute,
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
      const idempotencyKey = extractIdempotencyKey(request, body);

      const detail = await analyzeChange(ctx, changeId, { expectedRevision }, idempotencyKey);
      return {
        data: detail,
        meta: {
          changeRevision: detail.change.revision,
        },
      };
    },
    { isMutation: true },
  );
}
