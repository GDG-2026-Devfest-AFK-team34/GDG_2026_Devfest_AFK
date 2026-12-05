import { resolveRestAuth } from "@/server/auth";
import { getContract } from "@/server/services";
import { handleApiRoute } from "../../_lib/http";

export async function GET(
  request: Request,
  context: { params: Promise<{ contractId: string }> },
) {
  return handleApiRoute(request, async () => {
    const ctx = await resolveRestAuth(request);
    const { contractId } = await context.params;
    return getContract(ctx, contractId);
  });
}
