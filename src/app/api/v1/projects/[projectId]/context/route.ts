import { resolveRestAuth } from "@/server/auth";
import { getProjectContext } from "@/server/services";
import { handleApiRoute } from "../../../_lib/http";

export async function GET(
  request: Request,
  context: { params: Promise<{ projectId: string }> },
) {
  return handleApiRoute(request, async () => {
    const ctx = await resolveRestAuth(request);
    const { projectId } = await context.params;
    return getProjectContext(ctx, projectId);
  });
}
