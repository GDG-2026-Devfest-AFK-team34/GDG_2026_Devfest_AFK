import type { DecidedBy } from "@/domain";
import { resolveRestAuth } from "@/server/auth";
import { confirmReport } from "@/server/services";
import {
  extractIdempotencyKey,
  handleApiRoute,
  optString,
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
      const reportHash = reqString(body, "reportHash", 128);
      const note = optString(body, "note", 2000);
      const rawBy = optString(body, "decidedBy", 32);
      const decidedBy: DecidedBy | undefined =
        rawBy === "human" || rawBy === "auto_policy" ? rawBy : undefined;
      const idempotencyKey = extractIdempotencyKey(request, body);

      return confirmReport(
        ctx,
        recipientId,
        { expectedRevision, reportHash, note, decidedBy },
        idempotencyKey,
      );
    },
    { isMutation: true },
  );
}
