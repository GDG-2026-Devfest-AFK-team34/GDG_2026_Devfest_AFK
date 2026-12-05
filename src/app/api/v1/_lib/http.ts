/**
 * Thin REST `/api/v1` Adapter Utilities (API-01 / INV-01 / INV-09).
 *
 * Enforces:
 * - Standard `{ data, meta: { requestId } }` and `{ error: { code, message, retryable, details }, meta }` envelopes
 * - `Cache-Control: no-store` on all responses
 * - Same-origin verification for cookie-authenticated mutations
 * - Strict zero-dependency request payload validation
 */

import { randomUUID } from "node:crypto";
import { durableDispatch, durableEnabled } from "./durable";
import { NextResponse } from "next/server";
import { DomainError, isDomainError, type ContractReference } from "@/domain";
import type { SnippetInput } from "@/server/services";

export interface ApiSuccessResult<T> {
  data: T;
  status?: number;
  headers?: Record<string, string>;
  meta?: Record<string, unknown>;
}

export function createRequestId(): string {
  return `req_${randomUUID().replace(/-/g, "").slice(0, 12)}`;
}

/**
 * Verifies same-origin for browser cookie-authenticated write requests.
 * Bearer-token requests (CLI/MCP/tests) and same-origin browser requests pass.
 */
export function assertSameOriginForMutation(request: Request): void {
  if (request.headers.has("authorization")) {
    return;
  }
  const origin = request.headers.get("origin");
  if (!origin) {
    return;
  }
  const host =
    request.headers.get("x-forwarded-host")?.split(",")[0].trim() ||
    request.headers.get("host")?.trim();
  if (!host) {
    return;
  }
  try {
    const originHost = new URL(origin).host;
    if (originHost !== host) {
      throw new DomainError(
        403,
        "FORBIDDEN",
        "Cross-origin state-changing request rejected.",
        false,
      );
    }
  } catch (err) {
    if (isDomainError(err)) throw err;
    throw new DomainError(403, "FORBIDDEN", "Invalid Origin header.", false);
  }
}

export async function handleApiRoute<T>(
  request: Request,
  fn: (requestId: string) => Promise<ApiSuccessResult<T> | T>,
  options: { isMutation?: boolean } = {},
): Promise<Response> {
  // Durable backend configured: the prototype route forwards to the Postgres-backed API.
  if (durableEnabled()) return durableDispatch(request);
  const requestId = createRequestId();

  try {
    if (options.isMutation) {
      assertSameOriginForMutation(request);
    }

    const result = await fn(requestId);
    const wrapped: ApiSuccessResult<T> =
      result !== null &&
      typeof result === "object" &&
      "data" in (result as Record<string, unknown>) &&
      Object.keys(result as Record<string, unknown>).every((k) =>
        ["data", "status", "headers", "meta"].includes(k),
      )
        ? (result as ApiSuccessResult<T>)
        : { data: result as T };

    const headers = new Headers({
      "Cache-Control": "no-store",
      "X-Request-Id": requestId,
    });
    if (wrapped.headers) {
      for (const [k, v] of Object.entries(wrapped.headers)) {
        headers.set(k, v);
      }
    }

    return NextResponse.json(
      {
        data: wrapped.data,
        meta: {
          requestId,
          ...(wrapped.meta ?? {}),
        },
      },
      {
        status: wrapped.status ?? 200,
        headers,
      },
    );
  } catch (err) {
    // Re-throw Next.js internal prerender / dynamic bailout signals cleanly
    if (
      err &&
      typeof err === "object" &&
      ("digest" in err ||
        (err instanceof Error && err.message.includes("bail out of prerendering")))
    ) {
      throw err;
    }

    if (isDomainError(err)) {
      return NextResponse.json(
        {
          ...err.toErrorEnvelope(),
          meta: { requestId },
        },
        {
          status: err.httpStatus,
          headers: {
            "Cache-Control": "no-store",
            "X-Request-Id": requestId,
          },
        },
      );
    }

    console.error(`[api/v1] Unexpected error (${requestId}):`, err instanceof Error ? err.message : "unknown");
    return NextResponse.json(
      {
        error: {
          code: "INTERNAL_ERROR",
          message: "An unexpected server error occurred.",
          retryable: true,
        },
        meta: { requestId },
      },
      {
        status: 500,
        headers: {
          "Cache-Control": "no-store",
          "X-Request-Id": requestId,
        },
      },
    );
  }
}

// ---------------------------------------------------------------------------
// Input Parsing & Validation Helpers
// ---------------------------------------------------------------------------

export async function readJsonObject(
  request: Request,
  options: { allowEmpty?: boolean } = {},
): Promise<Record<string, unknown>> {
  let rawText: string;
  try {
    rawText = await request.text();
  } catch {
    throw new DomainError(400, "INVALID_INPUT", "Failed to read request body.", false);
  }

  if (!rawText.trim()) {
    if (options.allowEmpty) return {};
    throw new DomainError(400, "INVALID_INPUT", "Request body must be a JSON object.", false);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new DomainError(400, "INVALID_INPUT", "Malformed JSON request body.", false);
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new DomainError(400, "INVALID_INPUT", "Request body must be a JSON object.", false);
  }

  return parsed as Record<string, unknown>;
}

export function extractIdempotencyKey(
  request: Request,
  body?: Record<string, unknown>,
): string | null {
  const headerKey = request.headers.get("idempotency-key")?.trim();
  if (headerKey) return headerKey.slice(0, 128);
  const bodyKey = typeof body?.idempotencyKey === "string" ? body.idempotencyKey.trim() : "";
  return bodyKey ? bodyKey.slice(0, 128) : null;
}

export function reqString(
  obj: Record<string, unknown>,
  field: string,
  maxLen = 4000,
): string {
  const val = obj[field];
  if (typeof val !== "string" || !val.trim()) {
    throw new DomainError(400, "INVALID_INPUT", `"${field}" must be a non-empty string.`, false, {
      field,
    });
  }
  if (val.length > maxLen) {
    throw new DomainError(
      400,
      "INVALID_INPUT",
      `"${field}" exceeds maximum length of ${maxLen}.`,
      false,
      { field, maxLen },
    );
  }
  return val.trim();
}

export function optString(
  obj: Record<string, unknown>,
  field: string,
  maxLen = 4000,
): string | undefined {
  const val = obj[field];
  if (val === undefined || val === null) return undefined;
  if (typeof val !== "string") {
    throw new DomainError(400, "INVALID_INPUT", `"${field}" must be a string.`, false, { field });
  }
  if (val.length > maxLen) {
    throw new DomainError(
      400,
      "INVALID_INPUT",
      `"${field}" exceeds maximum length of ${maxLen}.`,
      false,
      { field, maxLen },
    );
  }
  return val;
}

export function reqPositiveInt(obj: Record<string, unknown>, field: string): number {
  const val = obj[field];
  if (typeof val !== "number" || !Number.isInteger(val) || val < 1) {
    throw new DomainError(400, "INVALID_INPUT", `"${field}" must be a positive integer.`, false, {
      field,
    });
  }
  return val;
}

export function optBool(obj: Record<string, unknown>, field: string): boolean | undefined {
  const val = obj[field];
  if (val === undefined) return undefined;
  if (typeof val !== "boolean") {
    throw new DomainError(400, "INVALID_INPUT", `"${field}" must be a boolean.`, false, { field });
  }
  return val;
}

export function optStringArray(
  obj: Record<string, unknown>,
  field: string,
  maxItems = 50,
): string[] | undefined {
  const val = obj[field];
  if (val === undefined) return undefined;
  if (!Array.isArray(val) || val.some((x) => typeof x !== "string")) {
    throw new DomainError(400, "INVALID_INPUT", `"${field}" must be an array of strings.`, false, {
      field,
    });
  }
  if (val.length > maxItems) {
    throw new DomainError(
      400,
      "INVALID_INPUT",
      `"${field}" cannot contain more than ${maxItems} items.`,
      false,
      { field, maxItems },
    );
  }
  return val as string[];
}

export function parseContractRefsField(
  obj: Record<string, unknown>,
  field = "contractRefs",
): ContractReference[] | undefined {
  const val = obj[field];
  if (val === undefined) return undefined;
  if (!Array.isArray(val)) {
    throw new DomainError(400, "INVALID_INPUT", `"${field}" must be an array.`, false, { field });
  }
  return val.map((item, idx) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      throw new DomainError(400, "INVALID_INPUT", `${field}[${idx}] must be an object.`, false, {
        field: `${field}[${idx}]`,
      });
    }
    const rec = item as Record<string, unknown>;
    const contractId = reqString(rec, "contractId", 128);
    const role = rec.role;
    if (role !== "producer" && role !== "consumer") {
      throw new DomainError(
        400,
        "INVALID_INPUT",
        `${field}[${idx}].role must be "producer" or "consumer".`,
        false,
        { field: `${field}[${idx}].role` },
      );
    }
    const selectors = optStringArray(rec, "selectors", 32) ?? [];
    return { contractId, role, selectors };
  });
}

export function parseSnippetsField(
  obj: Record<string, unknown>,
  field = "snippets",
): SnippetInput[] | undefined {
  const val = obj[field];
  if (val === undefined) return undefined;
  if (!Array.isArray(val)) {
    throw new DomainError(400, "INVALID_INPUT", `"${field}" must be an array.`, false, { field });
  }
  return val.map((item, idx) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      throw new DomainError(400, "INVALID_INPUT", `${field}[${idx}] must be an object.`, false, {
        field: `${field}[${idx}]`,
      });
    }
    const rec = item as Record<string, unknown>;
    const id = optString(rec, "id", 128);
    const filePath = reqString(rec, "path", 500);
    if (typeof rec.text !== "string") {
      throw new DomainError(400, "INVALID_INPUT", `${field}[${idx}].text must be a string.`, false, {
        field: `${field}[${idx}].text`,
      });
    }
    return { id, path: filePath, text: rec.text };
  });
}
