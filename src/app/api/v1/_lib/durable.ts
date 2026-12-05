/**
 * Runtime switch between the in-memory prototype routes and the durable
 * Postgres-backed API (`src/app/api/v1/[...path]/route.ts`).
 *
 * Next.js prefers a specific route file over the catch-all, so the prototype
 * routes would otherwise shadow the durable API. When `DATABASE_URL` is set,
 * every prototype route forwards the untouched request to the durable handler.
 */
import { GET as durableHandle } from "../[...path]/route";

/** A malformed escape is passed through unchanged, so the durable handler answers NOT_FOUND instead of throwing. */
function decodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

export function durableEnabled(): boolean {
  return Boolean(process.env.DATABASE_URL?.trim());
}

export function durableDispatch(request: Request): Promise<Response> {
  const tail = new URL(request.url).pathname.split("/api/v1/")[1] ?? "";
  const path = tail.split("/").filter(Boolean).map(decodeSegment);
  return durableHandle(request, { params: Promise.resolve({ path }) });
}
