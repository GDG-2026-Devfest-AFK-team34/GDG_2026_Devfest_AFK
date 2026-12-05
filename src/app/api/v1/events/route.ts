import { resolveRestAuth } from "@/server/auth";
import { getEvents } from "@/server/services";
import { handleApiRoute } from "../_lib/http";

export async function GET(request: Request) {
  return handleApiRoute(request, async () => {
    const ctx = await resolveRestAuth(request);
    const url = new URL(request.url);
    const afterCursor = url.searchParams.get("afterCursor") ?? "0";
    const limitParam = url.searchParams.get("limit");
    const limit = limitParam ? Number.parseInt(limitParam, 10) : undefined;
    return getEvents(ctx, { afterCursor, limit });
  });
}
