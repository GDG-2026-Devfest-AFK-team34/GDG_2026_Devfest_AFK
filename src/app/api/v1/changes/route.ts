import { DomainError, type IntentBody } from "@/domain";
import { resolveRestAuth } from "@/server/auth";
import { proposeChange } from "@/server/services";
import {
  extractIdempotencyKey,
  handleApiRoute,
  optString,
  readJsonObject,
  reqString,
} from "../_lib/http";

export async function POST(request: Request) {
  return handleApiRoute(
    request,
    async () => {
      const ctx = await resolveRestAuth(request);
      const body = await readJsonObject(request);
      const contractId = reqString(body, "contractId", 128);
      const baseVersionId = reqString(body, "baseVersionId", 128);
      const reason = reqString(body, "reason", 2000);
      const title = optString(body, "title", 200);
      if (!body.proposedBody || typeof body.proposedBody !== "object" || Array.isArray(body.proposedBody)) {
        throw new DomainError(400, "INVALID_INPUT", '"proposedBody" must be a JSON object.', false, {
          field: "proposedBody",
        });
      }
      const idempotencyKey = extractIdempotencyKey(request, body);

      const created = await proposeChange(
        ctx,
        {
          contractId,
          baseVersionId,
          proposedBody: body.proposedBody as IntentBody,
          reason,
          title,
        },
        idempotencyKey,
      );

      return { status: 201, data: created };
    },
    { isMutation: true },
  );
}
