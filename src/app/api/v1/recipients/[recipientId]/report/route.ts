import { DomainError, type ReportResolution } from "@/domain";
import { resolveRestAuth } from "@/server/auth";
import { reportCompletion } from "@/server/services";
import {
  extractIdempotencyKey,
  handleApiRoute,
  optBool,
  optString,
  optStringArray,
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
      const targetContractVersionId = optString(body, "targetContractVersionId", 128);

      // Support both flat fields (REST spec) and nested `report` object (MCP-compatible)
      const reportSource =
        body.report && typeof body.report === "object" && !Array.isArray(body.report)
          ? (body.report as Record<string, unknown>)
          : body;

      const resolution = reqString(reportSource, "resolution", 32) as ReportResolution;
      if (resolution !== "adapted" && resolution !== "not_applicable") {
        throw new DomainError(
          400,
          "INVALID_INPUT",
          'resolution must be "adapted" or "not_applicable".',
          false,
          { field: "resolution" },
        );
      }
      const summary = reqString(reportSource, "summary", 4000);
      const changedPaths = optStringArray(reportSource, "changedPaths", 100);
      const limitations = optStringArray(reportSource, "limitations", 50);
      const commitRef = optString(reportSource, "commitRef", 128);
      const testCommand = optString(reportSource, "testCommand", 500);
      const testOutputExcerpt = optString(reportSource, "testOutputExcerpt", 4000);
      const simulated = optBool(reportSource, "simulated");
      const idempotencyKey = extractIdempotencyKey(request, body);

      return reportCompletion(
        ctx,
        recipientId,
        {
          expectedRevision,
          targetContractVersionId,
          resolution,
          summary,
          changedPaths,
          limitations,
          commitRef,
          testCommand,
          testOutputExcerpt,
          simulated,
        },
        idempotencyKey,
      );
    },
    { isMutation: true },
  );
}
