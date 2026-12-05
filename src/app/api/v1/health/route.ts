import { connection } from "next/server";

export async function GET() {
  await connection();
  return Response.json({ data: { status: "ok" }, meta: { requestId: crypto.randomUUID() } }, { headers: { "Cache-Control": "no-store" } });
}
