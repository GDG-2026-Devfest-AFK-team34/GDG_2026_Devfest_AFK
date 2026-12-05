import { DomainError, type IntentBody } from "@/domain";
import { resolveRestAuth } from "@/server/auth";
import { getChangeDetail, updateProposal } from "@/server/services";
import {
  extractIdempotencyKey,
  handleApiRoute,
  optString,
  readJsonObject,
  reqPositiveInt,
  reqString,
} from "../../_lib/http";

export async function GET(
  request: Request,
  context: { params: Promise<{ changeId: string }> },
) {
  return handleApiRoute(request, async () => {
    const ctx = await resolveRestAuth(request);
    const { changeId } = await context.params;
    return getChangeDetail(ctx, changeId);
  });
}

export async function PATCH(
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
      const reason = reqString(body, "reason", 2000);
      const title = optString(body, "title", 200);
      if (!body.proposedBody || typeof body.proposedBody !== "object" || Array.isArray(body.proposedBody)) {
        throw new DomainError(400, "INVALID_INPUT", '"proposedBody" must be a JSON object.', false, {
          field: "proposedBody",
        });
      }
      const idempotencyKey = extractIdempotencyKey(request, body);

      return updateProposal(
        ctx,
        changeId,
        {
          expectedRevision,
          proposedBody: body.proposedBody as IntentBody,
          reason,
          title,
        },
        idempotencyKey,
      );
    },
    { isMutation: true },
  );
}
