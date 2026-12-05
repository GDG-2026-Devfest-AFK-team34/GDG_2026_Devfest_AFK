import { resolveRestAuth } from "@/server/auth";
import { getInbox } from "@/server/services";
import { handleApiRoute } from "../_lib/http";

export async function GET(request: Request) {
  return handleApiRoute(request, async () => {
    const ctx = await resolveRestAuth(request);
    const url = new URL(request.url);
    const limitParam = url.searchParams.get("limit");
    const limit = limitParam ? Number.parseInt(limitParam, 10) : undefined;
    return getInbox(ctx, { limit });
  });
}
