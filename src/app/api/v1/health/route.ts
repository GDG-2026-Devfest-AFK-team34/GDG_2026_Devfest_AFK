import { handleApiRoute } from "../_lib/http";

export async function GET(request: Request) {
  return handleApiRoute(request, async () => ({
    status: "ok",
    service: "commonground-api-v1",
    demoEnabled: process.env.DEMO_ENABLED !== "false",
    aiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
    timestamp: new Date().toISOString(),
  }));
}
