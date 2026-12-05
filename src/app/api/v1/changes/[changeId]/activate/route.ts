import type { DecidedBy } from "@/domain";
import { resolveRestAuth } from "@/server/auth";
import { activateChange } from "@/server/services";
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
      const rawBy = optString(body, "decidedBy", 32);
      const decidedBy: DecidedBy | undefined =
        rawBy === "human" || rawBy === "auto_policy" ? rawBy : undefined;
      const idempotencyKey = extractIdempotencyKey(request, body);

      const detail = await activateChange(
        ctx,
        changeId,
        { expectedRevision, decidedBy },
        idempotencyKey,
      );
      return {
        data: detail,
        meta: { changeRevision: detail.change.revision },
      };
    },
    { isMutation: true },
  );
}
