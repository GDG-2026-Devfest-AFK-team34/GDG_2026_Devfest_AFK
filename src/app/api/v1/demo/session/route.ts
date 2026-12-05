import type { ApprovalPolicy } from "@/domain";
import { buildSessionCookieHeader } from "@/server/auth";
import { createDemoSession } from "@/server/services";
import { handleApiRoute, optString, readJsonObject } from "../../_lib/http";

export async function POST(request: Request) {
  return handleApiRoute(
    request,
    async () => {
      const body = await readJsonObject(request, { allowEmpty: true });
      const scenarioKey = optString(body, "scenarioKey", 64);
      const rawPolicy = optString(body, "approvalPolicy", 16);
      const approvalPolicy: ApprovalPolicy | undefined =
        rawPolicy === "auto" || rawPolicy === "manual" ? rawPolicy : undefined;

      const session = await createDemoSession({ scenarioKey, approvalPolicy });
      const cookieHeader = buildSessionCookieHeader(session.ownerToken, { request });

      return {
        status: 201,
        headers: {
          "Set-Cookie": cookieHeader,
        },
        data: {
          projectId: session.projectId,
          scenarioKey: session.scenarioKey,
          defaultProposal: session.defaultProposal,
          snapshot: session.snapshot,
        },
      };
    },
    { isMutation: true },
  );
}
