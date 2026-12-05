import { DomainError, type ApprovalPolicy } from "@/domain";
import { bootstrapDevProject } from "@/server/services";
import { handleApiRoute, optBool, optString, readJsonObject } from "../../_lib/http";

export async function POST(request: Request) {
  return handleApiRoute(
    request,
    async () => {
      const body = await readJsonObject(request, { allowEmpty: true });
      const name = optString(body, "name", 120);
      const rawPolicy = optString(body, "approvalPolicy", 16);
      const approvalPolicy: ApprovalPolicy | undefined =
        rawPolicy === "auto" || rawPolicy === "manual" ? rawPolicy : undefined;
      const seedInitialContracts = optBool(body, "seedInitialContracts");

      let agents:
        | Array<{ id?: string; displayName: string; scope: string; program?: string | null }>
        | undefined;
      if (body.agents !== undefined) {
        if (!Array.isArray(body.agents)) {
          throw new DomainError(400, "INVALID_INPUT", '"agents" must be an array.', false, {
            field: "agents",
          });
        }
        agents = body.agents.map((a, idx) => {
          if (!a || typeof a !== "object" || Array.isArray(a)) {
            throw new DomainError(400, "INVALID_INPUT", `agents[${idx}] must be an object.`, false);
          }
          const rec = a as Record<string, unknown>;
          return {
            id: optString(rec, "id", 64),
            displayName: typeof rec.displayName === "string" && rec.displayName.trim() ? rec.displayName.trim() : `Agent ${idx + 1}`,
            scope: typeof rec.scope === "string" ? rec.scope.trim() : "",
            program: optString(rec, "program", 64) ?? "mcp",
          };
        });
      }

      const bootstrap = await bootstrapDevProject({
        name,
        approvalPolicy,
        agents,
        seedInitialContracts,
      });

      return {
        status: 201,
        data: {
          projectId: bootstrap.projectId,
          ownerToken: bootstrap.ownerToken,
          agentTokens: bootstrap.agentTokens,
          snapshot: bootstrap.snapshot,
        },
      };
    },
    { isMutation: true },
  );
}
