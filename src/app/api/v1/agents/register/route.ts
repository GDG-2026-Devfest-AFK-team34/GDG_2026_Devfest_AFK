import { resolveRestAuth } from "@/server/auth";
import { registerAgent } from "@/server/services";
import {
  extractIdempotencyKey,
  handleApiRoute,
  optString,
  optStringArray,
  readJsonObject,
  reqString,
} from "../../_lib/http";

export async function POST(request: Request) {
  return handleApiRoute(
    request,
    async () => {
      const ctx = await resolveRestAuth(request);
      const body = await readJsonObject(request);
      const displayName = reqString(body, "displayName", 120);
      const program = optString(body, "program", 64);
      const scope = optString(body, "scope", 300);
      const capabilities = optStringArray(body, "capabilities", 32);
      const idempotencyKey = extractIdempotencyKey(request, body);

      return registerAgent(
        ctx,
        { displayName, program, scope, capabilities },
        idempotencyKey,
      );
    },
    { isMutation: true },
  );
}
