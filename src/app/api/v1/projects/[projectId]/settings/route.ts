import { DomainError, type ApprovalPolicy } from "@/domain";
import { resolveRestAuth } from "@/server/auth";
import { updateApprovalPolicy } from "@/server/services";
import {
  extractIdempotencyKey,
  handleApiRoute,
  readJsonObject,
  reqString,
} from "../../../_lib/http";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ projectId: string }> },
) {
  return handleApiRoute(
    request,
    async () => {
      const ctx = await resolveRestAuth(request);
      const { projectId } = await context.params;
      const body = await readJsonObject(request);
      const rawPolicy = reqString(body, "approvalPolicy", 16);
      if (rawPolicy !== "manual" && rawPolicy !== "auto") {
        throw new DomainError(
          400,
          "INVALID_INPUT",
          'approvalPolicy must be "manual" or "auto".',
          false,
          { field: "approvalPolicy" },
        );
      }
      const idempotencyKey = extractIdempotencyKey(request, body);
      return updateApprovalPolicy(ctx, projectId, rawPolicy as ApprovalPolicy, idempotencyKey);
    },
    { isMutation: true },
  );
}
