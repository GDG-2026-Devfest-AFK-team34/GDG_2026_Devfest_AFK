import { buildSessionCookieHeader } from "@/server/auth";
import { connectOwnerSession } from "@/server/services";
import { handleApiRoute, readJsonObject, reqString } from "../../_lib/http";

export async function POST(request: Request) {
  return handleApiRoute(
    request,
    async () => {
      const body = await readJsonObject(request);
      const token = reqString(body, "token", 256);
      const connected = await connectOwnerSession(token);
      const cookieHeader = buildSessionCookieHeader(token, { request });

      return {
        status: 200,
        headers: {
          "Set-Cookie": cookieHeader,
        },
        data: connected,
      };
    },
    { isMutation: true },
  );
}
