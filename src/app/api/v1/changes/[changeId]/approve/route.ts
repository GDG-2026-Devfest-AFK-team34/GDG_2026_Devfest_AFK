import {
  DomainError,
  type DecidedBy,
  type ExcludedFinding,
  type RecipientPlanItem,
} from "@/domain";
import { resolveRestAuth } from "@/server/auth";
import { approveChange } from "@/server/services";
import {
  extractIdempotencyKey,
  handleApiRoute,
  optString,
  optStringArray,
  readJsonObject,
  reqPositiveInt,
  reqString,
} from "../../../_lib/http";

function parseRecipientPlan(raw: unknown): RecipientPlanItem[] {
  if (!Array.isArray(raw)) {
    throw new DomainError(400, "INVALID_INPUT", '"recipientPlan" must be an array.', false, {
      field: "recipientPlan",
    });
  }
  return raw.map((item, idx) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      throw new DomainError(400, "INVALID_INPUT", `recipientPlan[${idx}] must be an object.`, false);
    }
    const rec = item as Record<string, unknown>;
    const agentId = reqString(rec, "agentId", 128);
    const taskIds = optStringArray(rec, "taskIds", 50);
    if (!taskIds || taskIds.length === 0) {
      throw new DomainError(
        400,
        "INVALID_INPUT",
        `recipientPlan[${idx}].taskIds must be a non-empty array of strings.`,
        false,
      );
    }
    if (typeof rec.required !== "boolean") {
      throw new DomainError(
        400,
        "INVALID_INPUT",
        `recipientPlan[${idx}].required must be a boolean.`,
        false,
      );
    }
    const requestText = reqString(rec, "request", 2000);
    return {
      agentId,
      taskIds,
      required: rec.required,
      request: requestText,
    };
  });
}

function parseExcludedFindings(raw: unknown): ExcludedFinding[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) {
    throw new DomainError(400, "INVALID_INPUT", '"excludedFindings" must be an array.', false, {
      field: "excludedFindings",
    });
  }
  return raw.map((item, idx) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      throw new DomainError(400, "INVALID_INPUT", `excludedFindings[${idx}] must be an object.`, false);
    }
    const rec = item as Record<string, unknown>;
    return {
      taskId: reqString(rec, "taskId", 128),
      reason: reqString(rec, "reason", 1000),
    };
  });
}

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
      const analysisId = reqString(body, "analysisId", 128);
      const recipientPlan = parseRecipientPlan(body.recipientPlan);
      const excludedFindings = parseExcludedFindings(body.excludedFindings);
      const rawDecidedBy = optString(body, "decidedBy", 32);
      const decidedBy: DecidedBy | undefined =
        rawDecidedBy === "human" || rawDecidedBy === "auto_policy" ? rawDecidedBy : undefined;
      const idempotencyKey = extractIdempotencyKey(request, body);

      const detail = await approveChange(
        ctx,
        changeId,
        {
          expectedRevision,
          analysisId,
          recipientPlan,
          excludedFindings,
          decidedBy,
        },
        idempotencyKey,
      );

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
