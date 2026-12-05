import { resolveRestAuth } from "@/server/auth";
import { updateTask } from "@/server/services";
import {
  extractIdempotencyKey,
  handleApiRoute,
  optBool,
  optString,
  parseContractRefsField,
  parseSnippetsField,
  readJsonObject,
  reqPositiveInt,
} from "../../_lib/http";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ taskId: string }> },
) {
  return handleApiRoute(
    request,
    async () => {
      const ctx = await resolveRestAuth(request);
      const { taskId } = await context.params;
      const body = await readJsonObject(request);
      const expectedRevision = reqPositiveInt(body, "expectedRevision");
      const title = optString(body, "title", 200);
      const description = optString(body, "description", 2000);
      const referencesDeclared = optBool(body, "referencesDeclared");
      const contractRefs = parseContractRefsField(body, "contractRefs");
      const snippets = parseSnippetsField(body, "snippets");
      const idempotencyKey = extractIdempotencyKey(request, body);

      return updateTask(
        ctx,
        taskId,
        {
          expectedRevision,
          title,
          description,
          referencesDeclared,
          contractRefs,
          snippets,
        },
        idempotencyKey,
      );
    },
    { isMutation: true },
  );
}
