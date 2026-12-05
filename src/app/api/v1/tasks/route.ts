import { resolveRestAuth } from "@/server/auth";
import { createTask } from "@/server/services";
import {
  extractIdempotencyKey,
  handleApiRoute,
  optBool,
  optString,
  parseContractRefsField,
  parseSnippetsField,
  readJsonObject,
  reqString,
} from "../_lib/http";

export async function POST(request: Request) {
  return handleApiRoute(
    request,
    async () => {
      const ctx = await resolveRestAuth(request);
      const body = await readJsonObject(request);
      const title = reqString(body, "title", 200);
      const description = optString(body, "description", 2000);
      const ownerAgentId = optString(body, "ownerAgentId", 128);
      const referencesDeclared = optBool(body, "referencesDeclared");
      const contractRefs = parseContractRefsField(body, "contractRefs");
      const snippets = parseSnippetsField(body, "snippets");
      const idempotencyKey = extractIdempotencyKey(request, body);

      const task = await createTask(
        ctx,
        {
          title,
          description,
          ownerAgentId,
          referencesDeclared,
          contractRefs,
          snippets,
        },
        idempotencyKey,
      );

      return { status: 201, data: task };
    },
    { isMutation: true },
  );
}
