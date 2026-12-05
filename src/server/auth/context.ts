/**
 * Server Authentication Context & Cookie / Bearer Token Utilities (CG-02 / INV-09).
 *
 * Security Invariants:
 * - Resolves `AuthContext` strictly from HMAC-SHA256 hashed credentials (Bearer or HttpOnly cookie).
 * - NEVER trusts client-supplied `projectId`, `agentId`, or `role`.
 * - NEVER logs raw tokens, cookies, or secrets.
 * - Cross-project access always throws consistent `404 NOT_FOUND` to hide existence.
 */

import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import {
  DomainError,
  type AuthContext,
  type CredentialRecord,
  type ProjectRecord,
} from "@/domain";
import { findCredentialByTokenHash } from "@/server/repositories/store";

export const SESSION_COOKIE_NAME = "cg_session";
const DEFAULT_SESSION_MAX_AGE_SECONDS = 60 * 60 * 24; // 24 hours
const DEV_FALLBACK_SECRET = "commonground-dev-fallback-token-hash-secret-do-not-use-in-prod";

let warnedMissingSecret = false;

function getTokenHashSecret(): string {
  const configured = process.env.TOKEN_HASH_SECRET?.trim();
  if (configured && configured.length >= 16) {
    return configured;
  }
  if (!warnedMissingSecret) {
    warnedMissingSecret = true;
    console.warn(
      "[commonground/auth] TOKEN_HASH_SECRET is not set (or <16 chars); using development fallback secret.",
    );
  }
  return configured || DEV_FALLBACK_SECRET;
}

/** Computes server-side HMAC-SHA256 hex digest for a raw opaque token. */
export function hashToken(rawToken: string): string {
  return createHmac("sha256", getTokenHashSecret())
    .update(rawToken, "utf8")
    .digest("hex");
}

/** Generates a cryptographically random opaque token (returned once at creation). */
export function generateOpaqueToken(prefix = "cg_tok"): string {
  return `${prefix}_${randomBytes(24).toString("base64url")}`;
}

/** Constant-time comparison of two hex digests. */
export function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length || a.length % 2 !== 0) return false;
  try {
    const bufA = Buffer.from(a, "hex");
    const bufB = Buffer.from(b, "hex");
    if (bufA.length !== bufB.length) return false;
    return timingSafeEqual(bufA, bufB);
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// HttpOnly Cookie Helpers (`cg_session`, SameSite=Lax, HttpOnly, Path=/)
// ---------------------------------------------------------------------------

export function isSecureRequest(request?: Request): boolean {
  if (request) {
    const forwardedProto = request.headers.get("x-forwarded-proto");
    if (forwardedProto) {
      return forwardedProto.split(",")[0].trim().toLowerCase() === "https";
    }
    try {
      const url = new URL(request.url);
      if (url.protocol === "https:") return true;
      if (url.hostname === "localhost" || url.hostname === "127.0.0.1") return false;
    } catch {
      // ignore invalid URL
    }
  }
  return process.env.NODE_ENV === "production" && process.env.CG_COOKIE_INSECURE !== "1";
}

export interface SessionCookieOptions {
  maxAgeSeconds?: number;
  secure?: boolean;
  request?: Request;
}

export function buildSessionCookieHeader(
  rawToken: string,
  options: SessionCookieOptions = {},
): string {
  const maxAge = options.maxAgeSeconds ?? DEFAULT_SESSION_MAX_AGE_SECONDS;
  const secure = options.secure ?? isSecureRequest(options.request);
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${Math.max(0, Math.floor(maxAge))}`,
  ];
  if (secure) {
    parts.push("Secure");
  }
  return parts.join("; ");
}

export function buildClearSessionCookieHeader(
  options: { secure?: boolean; request?: Request } = {},
): string {
  const secure = options.secure ?? isSecureRequest(options.request);
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    "Max-Age=0",
  ];
  if (secure) {
    parts.push("Secure");
  }
  return parts.join("; ");
}

export function parseCookieHeader(cookieHeader: string | null): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const segment of cookieHeader.split(";")) {
    const idx = segment.indexOf("=");
    if (idx <= 0) continue;
    const key = segment.slice(0, idx).trim();
    const rawVal = segment.slice(idx + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(rawVal);
    } catch {
      out[key] = rawVal;
    }
  }
  return out;
}

export function extractBearerToken(request: Request): string | null {
  const authHeader = request.headers.get("authorization");
  if (!authHeader) return null;
  const match = /^\s*Bearer\s+(\S+)\s*$/i.exec(authHeader);
  return match ? match[1] : null;
}

export function extractSessionCookieToken(request: Request): string | null {
  const cookies = parseCookieHeader(request.headers.get("cookie"));
  const token = cookies[SESSION_COOKIE_NAME]?.trim();
  return token || null;
}

// ---------------------------------------------------------------------------
// AuthContext Resolution
// ---------------------------------------------------------------------------

export type CredentialLookupFn = (
  tokenHash: string,
) => Promise<{ credential: CredentialRecord; project: ProjectRecord } | null>;

async function resolveFromRawToken(
  rawToken: string,
  lookup: CredentialLookupFn,
): Promise<AuthContext> {
  const tokenHash = hashToken(rawToken);
  const resolved = await lookup(tokenHash);
  if (!resolved) {
    throw new DomainError(401, "UNAUTHORIZED", "Invalid or unknown authentication token.", false);
  }

  const { credential, project } = resolved;
  if (!timingSafeEqualHex(credential.tokenHash, tokenHash)) {
    throw new DomainError(401, "UNAUTHORIZED", "Invalid authentication token.", false);
  }

  const now = Date.now();
  if (credential.revokedAt !== null) {
    throw new DomainError(401, "UNAUTHORIZED", "Authentication token has been revoked.", false);
  }
  if (credential.expiresAt !== null && Date.parse(credential.expiresAt) <= now) {
    throw new DomainError(401, "UNAUTHORIZED", "Authentication token has expired.", false);
  }
  if (project.expiresAt !== null && Date.parse(project.expiresAt) <= now) {
    throw new DomainError(401, "UNAUTHORIZED", "Project session has expired.", false);
  }
  if (credential.role === "agent" && !credential.agentId) {
    throw new DomainError(401, "UNAUTHORIZED", "Malformed agent credential.", false);
  }

  return {
    projectId: credential.projectId,
    actorId: credential.actorId,
    actorKind: credential.role,
    role: credential.role,
    agentId: credential.role === "agent" ? credential.agentId : null,
    demo: project.demo,
  };
}

/**
 * Resolves REST `AuthContext`:
 * 1. Checks `Authorization: Bearer <token>` first (if header is present, never falls back to cookie).
 * 2. Otherwise checks HttpOnly `cg_session` cookie.
 */
export async function resolveRestAuth(
  request: Request,
  lookup: CredentialLookupFn = findCredentialByTokenHash,
): Promise<AuthContext> {
  const hasAuthHeader = request.headers.has("authorization");
  if (hasAuthHeader) {
    const bearer = extractBearerToken(request);
    if (!bearer) {
      throw new DomainError(
        401,
        "UNAUTHORIZED",
        "Authorization header must use Bearer token format.",
        false,
      );
    }
    return resolveFromRawToken(bearer, lookup);
  }

  const cookieToken = extractSessionCookieToken(request);
  if (!cookieToken) {
    throw new DomainError(
      401,
      "UNAUTHORIZED",
      "Authentication required. Provide Bearer token or valid session cookie.",
      false,
    );
  }

  return resolveFromRawToken(cookieToken, lookup);
}

/**
 * Resolves MCP Agent `AuthContext`:
 * Strictly accepts `Authorization: Bearer <token>` ONLY and requires `role === "agent"`.
 * Owner credentials and browser cookies are rejected (INV-09).
 */
export async function resolveAgentBearerAuth(
  request: Request,
  lookup: CredentialLookupFn = findCredentialByTokenHash,
): Promise<AuthContext & { role: "agent"; actorKind: "agent"; agentId: string }> {
  const bearer = extractBearerToken(request);
  if (!bearer) {
    throw new DomainError(
      401,
      "UNAUTHORIZED",
      "Agent Bearer token is required in Authorization header.",
      false,
    );
  }

  const ctx = await resolveFromRawToken(bearer, lookup);
  return requireAgent(ctx);
}

// ---------------------------------------------------------------------------
// Authorization Guards (INV-09)
// ---------------------------------------------------------------------------

export function requireOwner(
  ctx: AuthContext,
): AuthContext & { role: "owner"; actorKind: "owner" } {
  if (ctx.role !== "owner" || ctx.actorKind !== "owner") {
    throw new DomainError(
      403,
      "FORBIDDEN",
      "This action requires project owner permissions.",
      false,
    );
  }
  return ctx as AuthContext & { role: "owner"; actorKind: "owner" };
}

export function requireAgent(
  ctx: AuthContext,
): AuthContext & { role: "agent"; actorKind: "agent"; agentId: string } {
  if (ctx.role !== "agent" || ctx.actorKind !== "agent" || !ctx.agentId) {
    throw new DomainError(
      403,
      "FORBIDDEN",
      "This action requires an authenticated agent credential.",
      false,
    );
  }
  return ctx as AuthContext & { role: "agent"; actorKind: "agent"; agentId: string };
}

/**
 * Enforces project isolation: cross-project access ALWAYS throws `404 NOT_FOUND`
 * so existence of resources in other projects is never leaked (INV-09).
 */
export function assertSameProject(
  ctx: AuthContext,
  resourceProjectId: string | null | undefined,
): void {
  if (!resourceProjectId || ctx.projectId !== resourceProjectId) {
    throw new DomainError(404, "NOT_FOUND", "Resource not found.", false);
  }
}
