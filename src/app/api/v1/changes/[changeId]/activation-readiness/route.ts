import { resolveRestAuth } from "@/server/auth";
import { getActivationReadiness } from "@/server/services";
import { handleApiRoute } from "../../../_lib/http";

export async function GET(
  request: Request,
  context: { params: Promise<{ changeId: string }> },
) {
  return handleApiRoute(request, async () => {
    const ctx = await resolveRestAuth(request);
    const { changeId } = await context.params;
    return getActivationReadiness(ctx, changeId);
  });
}
