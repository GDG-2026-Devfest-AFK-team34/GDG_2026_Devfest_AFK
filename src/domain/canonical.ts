/**
 * Deterministic Canonical JSON Serialization, Hashing & Domain Errors.
 *
 * Enforces:
 * - ARC-02 / development.md §6.3: key-sorted canonical JSON + UTF-8 SHA-256
 * - LF line normalization for SourceSnippet (preserving whitespace)
 * - Structured DomainError matching REST API error envelope
 */

import { createHash } from "node:crypto";
import {
  ALLOWED_HTTP_METHODS,
  isRequirementDocument,
  type HttpMethod,
  type IntentBody,
} from "./types";

// ---------------------------------------------------------------------------
// Line Normalization & Hashing
// ---------------------------------------------------------------------------

/** Normalizes CRLF and lone CR to LF without stripping internal or trailing whitespace. */
export function normalizeLineEndings(input: string): string {
  return input.replace(/\r\n?/g, "\n");
}

/** Computes lowercase hex UTF-8 SHA-256 digest. */
export function sha256Utf8(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

/** Normalizes snippet text to LF and computes its canonical UTF-8 SHA-256 hash. */
export function hashSnippetText(text: string): { text: string; sha256: string } {
  const normalized = normalizeLineEndings(text);
  return {
    text: normalized,
    sha256: sha256Utf8(normalized),
  };
}

// ---------------------------------------------------------------------------
// Deterministic Key-Sorted Canonical JSON Serializer
// ---------------------------------------------------------------------------

function serializeCanonical(value: unknown, seen: Set<object>): string {
  if (value === null || value === undefined) {
    return "null";
  }

  const kind = typeof value;
  if (kind === "boolean") {
    return value ? "true" : "false";
  }
  if (kind === "number") {
    if (!Number.isFinite(value as number)) {
      throw new DomainError(
        422,
        "CANONICALIZATION_ERROR",
        "Non-finite numbers cannot be canonically serialized.",
        false,
      );
    }
    return Object.is(value, -0) ? "0" : JSON.stringify(value);
  }
  if (kind === "string") {
    return JSON.stringify(value);
  }
  if (kind === "bigint") {
    return JSON.stringify((value as bigint).toString(10));
  }

  if (typeof value === "object") {
    const obj = value as Record<string, unknown> & { toJSON?: () => unknown };
    if (typeof obj.toJSON === "function") {
      return serializeCanonical(obj.toJSON(), seen);
    }

    if (seen.has(obj)) {
      throw new DomainError(
        422,
        "CANONICALIZATION_ERROR",
        "Circular reference detected during canonical JSON serialization.",
        false,
      );
    }
    seen.add(obj);

    try {
      if (Array.isArray(obj)) {
        const items = obj.map((item) =>
          item === undefined || typeof item === "function" || typeof item === "symbol"
            ? "null"
            : serializeCanonical(item, seen),
        );
        return `[${items.join(",")}]`;
      }

      const keys = Object.keys(obj).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
      const pairs: string[] = [];
      for (const key of keys) {
        const propVal = obj[key];
        if (
          propVal === undefined ||
          typeof propVal === "function" ||
          typeof propVal === "symbol"
        ) {
          continue;
        }
        pairs.push(`${JSON.stringify(key)}:${serializeCanonical(propVal, seen)}`);
      }
      return `{${pairs.join(",")}}`;
    } finally {
      seen.delete(obj);
    }
  }

  return "null";
}

/**
 * Produces a deterministic UTF-8 JSON representation with lexicographically
 * sorted object keys and no superfluous whitespace.
 */
export function canonicalizeJson(value: unknown): string {
  return serializeCanonical(value, new Set<object>());
}

/** Computes server-side deterministic SHA-256 hash over canonical JSON. */
export function canonicalHash(value: unknown): string {
  return sha256Utf8(canonicalizeJson(value));
}

// ---------------------------------------------------------------------------
// IntentBody Structural Guard (ARC-04 Step 1: depth <= 5, no $ref)
// ---------------------------------------------------------------------------

function inspectSchemaTree(node: unknown, depth: number, path: string): void {
  if (depth > 5) {
    throw new DomainError(
      422,
      "SCHEMA_DEPTH_EXCEEDED",
      `responseSchema exceeds maximum nesting depth of 5 at ${path}.`,
      false,
      { path, maxDepth: 5 },
    );
  }
  if (node === null || typeof node !== "object") {
    return;
  }
  if (Array.isArray(node)) {
    for (let i = 0; i < node.length; i += 1) {
      inspectSchemaTree(node[i], depth + 1, `${path}[${i}]`);
    }
    return;
  }
  for (const [key, val] of Object.entries(node as Record<string, unknown>)) {
    if (key === "$ref") {
      throw new DomainError(
        422,
        "UNSUPPORTED_SCHEMA_REF",
        `$ref is not supported in ContractDocument.responseSchema (${path}).`,
        false,
        { path },
      );
    }
    inspectSchemaTree(val, depth + 1, `${path}/${key}`);
  }
}

/** Validates IntentBody structure (ContractDocument or RequirementDocument). */
export function validateIntentBody(body: IntentBody): void {
  if (!body || typeof body !== "object") {
    throw new DomainError(422, "INVALID_INTENT_BODY", "Intent body must be an object.", false);
  }

  if (isRequirementDocument(body)) {
    if (typeof body.contractKey !== "string" || !body.contractKey.trim()) {
      throw new DomainError(422, "INVALID_INTENT_BODY", "Requirement contractKey is required.", false);
    }
    if (typeof body.statement !== "string" || !body.statement.trim()) {
      throw new DomainError(422, "INVALID_INTENT_BODY", "Requirement statement is required.", false);
    }
    if (body.terms !== undefined && (!Array.isArray(body.terms) || body.terms.some((t) => typeof t !== "string"))) {
      throw new DomainError(422, "INVALID_INTENT_BODY", "Requirement terms must be an array of strings.", false);
    }
    return;
  }

  if (typeof body.contractKey !== "string" || !body.contractKey.trim()) {
    throw new DomainError(422, "INVALID_CONTRACT_BODY", "Contract contractKey is required.", false);
  }
  const methodUpper = typeof body.method === "string" ? body.method.toUpperCase() : "";
  if (!ALLOWED_HTTP_METHODS.includes(methodUpper as HttpMethod)) {
    throw new DomainError(
      422,
      "INVALID_CONTRACT_METHOD",
      `Unsupported HTTP method: ${String(body.method)}.`,
      false,
      { allowed: ALLOWED_HTTP_METHODS },
    );
  }
  if (typeof body.path !== "string" || !body.path.trim()) {
    throw new DomainError(422, "INVALID_CONTRACT_BODY", "Contract path is required.", false);
  }
  if (typeof body.description !== "string") {
    throw new DomainError(422, "INVALID_CONTRACT_BODY", "Contract description must be a string.", false);
  }
  if (!body.responseSchema || typeof body.responseSchema !== "object" || Array.isArray(body.responseSchema)) {
    throw new DomainError(
      422,
      "INVALID_CONTRACT_SCHEMA",
      "Contract responseSchema must be a JSON object.",
      false,
    );
  }
  inspectSchemaTree(body.responseSchema, 0, "/responseSchema");
}

// ---------------------------------------------------------------------------
// DomainError
// ---------------------------------------------------------------------------

export type DomainErrorCode =
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "VALIDATION_ERROR"
  | "PAYLOAD_TOO_LARGE"
  | "UNPROCESSABLE_ENTITY"
  | "REVISION_CONFLICT"
  | "ALREADY_APPROVED"
  | "INVALID_STATE_TRANSITION"
  | "IDEMPOTENCY_MISMATCH"
  | "REQUEST_IN_PROGRESS"
  | "ANALYSIS_STALE"
  | "ANALYSIS_FAILED"
  | "ACTIVATION_BLOCKED"
  | "CANONICALIZATION_ERROR"
  | "SCHEMA_DEPTH_EXCEEDED"
  | "UNSUPPORTED_SCHEMA_REF"
  | "INVALID_INTENT_BODY"
  | "INVALID_CONTRACT_BODY"
  | "INVALID_CONTRACT_METHOD"
  | "INVALID_CONTRACT_SCHEMA"
  | "INTERNAL_ERROR"
  | (string & {});

export interface DomainErrorEnvelope {
  error: {
    code: string;
    message: string;
    retryable: boolean;
    details?: unknown;
  };
}

export class DomainError extends Error {
  public readonly httpStatus: number;
  public readonly code: DomainErrorCode;
  public readonly retryable: boolean;
  public readonly details?: unknown;

  constructor(
    httpStatus: number,
    code: DomainErrorCode,
    message: string,
    retryable = false,
    details?: unknown,
  ) {
    super(message);
    this.name = "DomainError";
    this.httpStatus = httpStatus;
    this.code = code;
    this.retryable = retryable;
    this.details = details;
  }

  toErrorEnvelope(): DomainErrorEnvelope {
    return {
      error: {
        code: this.code,
        message: this.message,
        retryable: this.retryable,
        ...(this.details !== undefined ? { details: this.details } : {}),
      },
    };
  }
}

export function isDomainError(err: unknown): err is DomainError {
  return err instanceof DomainError;
}
