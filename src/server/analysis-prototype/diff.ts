/**
 * Deterministic Intent & Contract Validation, Input Limit Enforcement, and Structural Diff
 * (CG-05 / ARC-04 Step 1).
 *
 * Enforces:
 * - ContractDocument schema max nesting depth <= 5
 * - Rejects `$ref`, `oneOf`, `anyOf`, `allOf`, and external schema URLs with `422 UNSUPPORTED_CONTRACT`
 * - Supports RequirementDocument (`kind: "requirement"`) statement & terms diff
 * - Enforces analysis input limits (<= 12 tasks, <= 4 snippets/task, <= 4000 chars/snippet,
 *   <= 30000 total chars) with `413 INPUT_TOO_LARGE`
 */

import {
  ALLOWED_HTTP_METHODS,
  DomainError,
  isRequirementDocument,
  type ContractDocument,
  type DiffRow,
  type HttpMethod,
  type IntentBody,
  type RequirementDocument,
  type TaskSnapshot,
} from "@/domain";

export const ANALYSIS_LIMITS = {
  MAX_SCHEMA_DEPTH: 5,
  MAX_TASKS: 12,
  MAX_SNIPPETS_PER_TASK: 4,
  MAX_SNIPPET_CHARS: 4000,
  MAX_TOTAL_CHARS: 30_000,
} as const;

const UNSUPPORTED_SCHEMA_KEYWORDS = new Set(["$ref", "oneOf", "anyOf", "allOf"]);
const EXTERNAL_URL_RE = /^(https?:|file:|ftp:)\/\//i;

// ---------------------------------------------------------------------------
// Document Validation (422 UNSUPPORTED_CONTRACT)
// ---------------------------------------------------------------------------

function inspectContractSchema(node: unknown, depth: number, pointer: string): void {
  if (depth > ANALYSIS_LIMITS.MAX_SCHEMA_DEPTH) {
    throw new DomainError(
      422,
      "UNSUPPORTED_CONTRACT",
      `responseSchema exceeds maximum nesting depth (${ANALYSIS_LIMITS.MAX_SCHEMA_DEPTH}) at ${pointer}.`,
      false,
      { path: pointer, maxDepth: ANALYSIS_LIMITS.MAX_SCHEMA_DEPTH },
    );
  }

  if (node === null || node === undefined) {
    return;
  }

  if (typeof node === "string") {
    if (EXTERNAL_URL_RE.test(node.trim())) {
      throw new DomainError(
        422,
        "UNSUPPORTED_CONTRACT",
        `External URL references are not supported in responseSchema at ${pointer}.`,
        false,
        { path: pointer },
      );
    }
    return;
  }

  if (typeof node !== "object") {
    return;
  }

  if (Array.isArray(node)) {
    for (let i = 0; i < node.length; i += 1) {
      inspectContractSchema(node[i], depth + 1, `${pointer}/${i}`);
    }
    return;
  }

  const obj = node as Record<string, unknown>;
  for (const [key, val] of Object.entries(obj)) {
    const nextPath = `${pointer}/${key}`;
    if (UNSUPPORTED_SCHEMA_KEYWORDS.has(key)) {
      throw new DomainError(
        422,
        "UNSUPPORTED_CONTRACT",
        `Schema keyword "${key}" is not supported in ContractDocument.responseSchema (${nextPath}).`,
        false,
        { path: nextPath, keyword: key },
      );
    }
    if (key === "$schema" || key === "$id") {
      if (typeof val === "string" && EXTERNAL_URL_RE.test(val.trim())) {
        throw new DomainError(
          422,
          "UNSUPPORTED_CONTRACT",
          `External schema URL in "${key}" is not supported (${nextPath}).`,
          false,
          { path: nextPath, keyword: key },
        );
      }
    }
    inspectContractSchema(val, depth + 1, nextPath);
  }
}

export function validateContractDocument(body: unknown): ContractDocument {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new DomainError(
      422,
      "UNSUPPORTED_CONTRACT",
      "ContractDocument must be a JSON object.",
      false,
    );
  }

  const doc = body as Record<string, unknown>;
  if (typeof doc.contractKey !== "string" || !doc.contractKey.trim()) {
    throw new DomainError(
      422,
      "UNSUPPORTED_CONTRACT",
      "ContractDocument requires a non-empty contractKey.",
      false,
      { field: "contractKey" },
    );
  }
  const methodUpper = typeof doc.method === "string" ? doc.method.trim().toUpperCase() : "";
  if (!ALLOWED_HTTP_METHODS.includes(methodUpper as HttpMethod)) {
    throw new DomainError(
      422,
      "UNSUPPORTED_CONTRACT",
      `Unsupported HTTP method "${String(doc.method)}".`,
      false,
      { field: "method", allowed: ALLOWED_HTTP_METHODS },
    );
  }
  if (typeof doc.path !== "string" || !doc.path.trim()) {
    throw new DomainError(
      422,
      "UNSUPPORTED_CONTRACT",
      "ContractDocument requires a non-empty path.",
      false,
      { field: "path" },
    );
  }
  if (typeof doc.description !== "string") {
    throw new DomainError(
      422,
      "UNSUPPORTED_CONTRACT",
      "ContractDocument description must be a string.",
      false,
      { field: "description" },
    );
  }
  if (
    !doc.responseSchema ||
    typeof doc.responseSchema !== "object" ||
    Array.isArray(doc.responseSchema)
  ) {
    throw new DomainError(
      422,
      "UNSUPPORTED_CONTRACT",
      "ContractDocument responseSchema must be a JSON object.",
      false,
      { field: "responseSchema" },
    );
  }

  inspectContractSchema(doc.responseSchema, 0, "/responseSchema");

  return {
    contractKey: doc.contractKey.trim(),
    method: methodUpper as HttpMethod,
    path: doc.path.trim(),
    description: doc.description,
    responseSchema: doc.responseSchema as Record<string, unknown>,
  };
}

export function validateRequirementDocument(body: unknown): RequirementDocument {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new DomainError(
      422,
      "UNSUPPORTED_CONTRACT",
      "RequirementDocument must be a JSON object.",
      false,
    );
  }
  const doc = body as Record<string, unknown>;
  if (doc.kind !== "requirement") {
    throw new DomainError(
      422,
      "UNSUPPORTED_CONTRACT",
      'RequirementDocument must have kind: "requirement".',
      false,
      { field: "kind" },
    );
  }
  if (typeof doc.contractKey !== "string" || !doc.contractKey.trim()) {
    throw new DomainError(
      422,
      "UNSUPPORTED_CONTRACT",
      "RequirementDocument requires a non-empty contractKey.",
      false,
      { field: "contractKey" },
    );
  }
  if (typeof doc.statement !== "string" || !doc.statement.trim()) {
    throw new DomainError(
      422,
      "UNSUPPORTED_CONTRACT",
      "RequirementDocument requires a non-empty statement.",
      false,
      { field: "statement" },
    );
  }
  if (doc.terms !== undefined) {
    if (!Array.isArray(doc.terms) || doc.terms.some((t) => typeof t !== "string")) {
      throw new DomainError(
        422,
        "UNSUPPORTED_CONTRACT",
        "RequirementDocument terms must be an array of strings.",
        false,
        { field: "terms" },
      );
    }
  }

  return {
    kind: "requirement",
    contractKey: doc.contractKey.trim(),
    statement: doc.statement.trim(),
    ...(doc.terms !== undefined ? { terms: doc.terms.map((t) => t.trim()).filter(Boolean) } : {}),
  };
}

export function validateIntentDocument(body: unknown): IntentBody {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new DomainError(
      422,
      "UNSUPPORTED_CONTRACT",
      "Intent document must be a JSON object.",
      false,
    );
  }
  if (isRequirementDocument(body as IntentBody)) {
    return validateRequirementDocument(body);
  }
  return validateContractDocument(body);
}

// ---------------------------------------------------------------------------
// Input Size Enforcement (413 INPUT_TOO_LARGE)
// ---------------------------------------------------------------------------

export function enforceSnippetLimits(snippets: Array<{ text: string; path?: string }>): void {
  if (snippets.length > ANALYSIS_LIMITS.MAX_SNIPPETS_PER_TASK) {
    throw new DomainError(
      413,
      "INPUT_TOO_LARGE",
      `A task can register at most ${ANALYSIS_LIMITS.MAX_SNIPPETS_PER_TASK} source snippets (received ${snippets.length}).`,
      false,
      { maxSnippetsPerTask: ANALYSIS_LIMITS.MAX_SNIPPETS_PER_TASK, actual: snippets.length },
    );
  }
  for (let i = 0; i < snippets.length; i += 1) {
    const len = snippets[i].text.length;
    if (len > ANALYSIS_LIMITS.MAX_SNIPPET_CHARS) {
      throw new DomainError(
        413,
        "INPUT_TOO_LARGE",
        `Snippet #${i + 1} exceeds the ${ANALYSIS_LIMITS.MAX_SNIPPET_CHARS}-character limit (${len} chars).`,
        false,
        { maxSnippetChars: ANALYSIS_LIMITS.MAX_SNIPPET_CHARS, actual: len, index: i },
      );
    }
  }
}

export function enforceAnalysisInputLimits(
  baseBody: IntentBody,
  proposedBody: IntentBody,
  tasks: TaskSnapshot[],
): { totalChars: number } {
  if (tasks.length > ANALYSIS_LIMITS.MAX_TASKS) {
    throw new DomainError(
      413,
      "INPUT_TOO_LARGE",
      `Analysis supports at most ${ANALYSIS_LIMITS.MAX_TASKS} tasks per project (found ${tasks.length}).`,
      false,
      { maxTasks: ANALYSIS_LIMITS.MAX_TASKS, actual: tasks.length },
    );
  }

  let totalChars = JSON.stringify(baseBody).length + JSON.stringify(proposedBody).length;

  for (const task of tasks) {
    if (task.snippets.length > ANALYSIS_LIMITS.MAX_SNIPPETS_PER_TASK) {
      throw new DomainError(
        413,
        "INPUT_TOO_LARGE",
        `Task "${task.id}" exceeds the ${ANALYSIS_LIMITS.MAX_SNIPPETS_PER_TASK}-snippet limit (${task.snippets.length}).`,
        false,
        { taskId: task.id, maxSnippetsPerTask: ANALYSIS_LIMITS.MAX_SNIPPETS_PER_TASK, actual: task.snippets.length },
      );
    }
    totalChars += task.title.length + task.description.length;
    for (const snippet of task.snippets) {
      if (snippet.text.length > ANALYSIS_LIMITS.MAX_SNIPPET_CHARS) {
        throw new DomainError(
          413,
          "INPUT_TOO_LARGE",
          `Snippet "${snippet.id}" on task "${task.id}" exceeds ${ANALYSIS_LIMITS.MAX_SNIPPET_CHARS} characters (${snippet.text.length}).`,
          false,
          { taskId: task.id, sourceId: snippet.id, maxSnippetChars: ANALYSIS_LIMITS.MAX_SNIPPET_CHARS, actual: snippet.text.length },
        );
      }
      totalChars += snippet.path.length + snippet.text.length;
    }
  }

  if (totalChars > ANALYSIS_LIMITS.MAX_TOTAL_CHARS) {
    throw new DomainError(
      413,
      "INPUT_TOO_LARGE",
      `Total analysis input (${totalChars} chars) exceeds the ${ANALYSIS_LIMITS.MAX_TOTAL_CHARS}-character limit.`,
      false,
      { maxTotalChars: ANALYSIS_LIMITS.MAX_TOTAL_CHARS, actual: totalChars },
    );
  }

  return { totalChars };
}

// ---------------------------------------------------------------------------
// Deterministic Structural & Requirement Diff
// ---------------------------------------------------------------------------

function formatDiffValue(value: unknown): string | null {
  return value === undefined ? null : JSON.stringify(value);
}

function escapePointerSegment(segment: string): string {
  return segment.replace(/~/g, "~0").replace(/\//g, "~1");
}

function walkJsonDiff(a: unknown, b: unknown, pointer: string, rows: DiffRow[]): void {
  const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object";

  if (Array.isArray(a) && Array.isArray(b)) {
    const maxLen = Math.max(a.length, b.length);
    for (let i = 0; i < maxLen; i += 1) {
      walkJsonDiff(a[i], b[i], `${pointer}/${i}`, rows);
    }
    return;
  }

  if (isObj(a) && isObj(b) && !Array.isArray(a) && !Array.isArray(b)) {
    const keys = Array.from(new Set([...Object.keys(a), ...Object.keys(b)])).sort();
    for (const key of keys) {
      const nextPointer = `${pointer}/${escapePointerSegment(key)}`;
      const inA = Object.prototype.hasOwnProperty.call(a, key);
      const inB = Object.prototype.hasOwnProperty.call(b, key);
      if (inA && !inB) {
        rows.push({ path: nextPointer, before: formatDiffValue(a[key]), after: null, kind: "removed" });
      } else if (!inA && inB) {
        rows.push({ path: nextPointer, before: null, after: formatDiffValue(b[key]), kind: "added" });
      } else {
        walkJsonDiff(a[key], b[key], nextPointer, rows);
      }
    }
    return;
  }

  if (JSON.stringify(a) === JSON.stringify(b)) {
    return;
  }
  if (a === undefined) {
    rows.push({ path: pointer, before: null, after: formatDiffValue(b), kind: "added" });
  } else if (b === undefined) {
    rows.push({ path: pointer, before: formatDiffValue(a), after: null, kind: "removed" });
  } else {
    rows.push({ path: pointer, before: formatDiffValue(a), after: formatDiffValue(b), kind: "changed" });
  }
}

export function computeContractDiff(before: ContractDocument, after: ContractDocument): DiffRow[] {
  const rows: DiffRow[] = [];
  walkJsonDiff(before, after, "", rows);
  return rows;
}

export function computeRequirementDiff(
  before: RequirementDocument,
  after: RequirementDocument,
): DiffRow[] {
  const rows: DiffRow[] = [];
  if (before.contractKey !== after.contractKey) {
    rows.push({
      path: "/contractKey",
      before: before.contractKey,
      after: after.contractKey,
      kind: "changed",
    });
  }
  if (before.statement !== after.statement) {
    rows.push({
      path: "/statement",
      before: before.statement,
      after: after.statement,
      kind: "changed",
    });
  }
  const prevTerms = new Set(before.terms ?? []);
  const nextTerms = new Set(after.terms ?? []);
  for (const term of prevTerms) {
    if (!nextTerms.has(term)) {
      rows.push({ path: "/terms", before: term, after: null, kind: "removed" });
    }
  }
  for (const term of nextTerms) {
    if (!prevTerms.has(term)) {
      rows.push({ path: "/terms", before: null, after: term, kind: "added" });
    }
  }
  return rows;
}

export function computeIntentDiff(before: IntentBody, after: IntentBody): DiffRow[] {
  if (isRequirementDocument(before) && isRequirementDocument(after)) {
    return computeRequirementDiff(before, after);
  }
  if (!isRequirementDocument(before) && !isRequirementDocument(after)) {
    return computeContractDiff(before, after);
  }
  throw new DomainError(
    422,
    "UNSUPPORTED_CONTRACT",
    "Base intent document and proposed document must be of the same kind (API_CONTRACT or REQUIREMENT).",
    false,
  );
}

// ---------------------------------------------------------------------------
// Diff Signal Extractors (Used by Rule Engine & Handshake Alignment)
// ---------------------------------------------------------------------------

/** Extracts removed or modified field names from ContractDocument JSON pointer diffs. */
export function extractTouchedResponseFields(diff: DiffRow[]): string[] {
  const fields = new Set<string>();
  for (const row of diff) {
    const propMatch = /^\/responseSchema\/properties\/([^/]+)/.exec(row.path);
    if (propMatch && row.kind !== "added") {
      fields.add(propMatch[1]);
    }
    if (/^\/responseSchema\/required\/\d+$/.test(row.path) && row.before) {
      try {
        const parsed = JSON.parse(row.before);
        if (typeof parsed === "string" && parsed.trim()) {
          fields.add(parsed);
        }
      } catch {
        // ignore non-JSON string
      }
    }
  }
  return Array.from(fields);
}

/** Extracts newly added field names from ContractDocument JSON pointer diffs. */
export function extractAddedResponseFields(diff: DiffRow[]): string[] {
  const fields = new Set<string>();
  for (const row of diff) {
    const propMatch = /^\/responseSchema\/properties\/([^/]+)/.exec(row.path);
    if (propMatch && row.kind === "added") {
      fields.add(propMatch[1]);
    }
  }
  return Array.from(fields);
}

/** Extracts responseSchema property names referenced in a changed description. */
export function extractSemanticDescriptionFields(
  before: ContractDocument,
  after: ContractDocument,
): string[] {
  if (before.description === after.description) {
    return [];
  }
  const schemaProps = (before.responseSchema as { properties?: Record<string, unknown> }).properties;
  if (!schemaProps || typeof schemaProps !== "object") {
    return [];
  }
  const combinedDesc = `${before.description} ${after.description}`.toLowerCase();
  return Object.keys(schemaProps).filter((prop) => combinedDesc.includes(prop.toLowerCase()));
}

const STOP_WORDS = new Set([
  "the",
  "and",
  "for",
  "can",
  "are",
  "was",
  "were",
  "with",
  "that",
  "this",
  "from",
  "into",
  "only",
  "must",
  "should",
]);

/** Extracts newly introduced meaningful tokens between two requirement statements. */
export function extractAddedWords(before: string, after: string): string[] {
  const clean = (word: string) =>
    word
      .replace(/[.,!?·"'()[\]{}:;]/g, "")
      .replace(/(은|는|이|가|을|를|과|와|만|에게|의|으로|로)$/, "")
      .trim();

  const prev = new Set(before.split(/\s+/).map((w) => clean(w).toLowerCase()).filter(Boolean));
  const seen = new Set<string>();
  const added: string[] = [];

  for (const raw of after.split(/\s+/)) {
    const cleaned = clean(raw);
    const lower = cleaned.toLowerCase();
    if (cleaned.length < 2 || prev.has(lower) || STOP_WORDS.has(lower) || seen.has(lower)) {
      continue;
    }
    seen.add(lower);
    added.push(cleaned);
  }
  return added;
}

/** Extracts concise key change points for Semantic Handshake alignment checks. */
export function extractAlignmentKeyPoints(
  baseBody: IntentBody | null | undefined,
  proposedBody: IntentBody,
  diff: DiffRow[],
): string[] {
  if (baseBody && isRequirementDocument(baseBody) && isRequirementDocument(proposedBody)) {
    const added = extractAddedWords(baseBody.statement, proposedBody.statement);
    if (added.length > 0) {
      return added.slice(0, 4);
    }
  }

  const points: string[] = [];
  const seen = new Set<string>();
  const push = (token: string) => {
    const t = token.trim();
    if (!t || seen.has(t.toLowerCase())) return;
    seen.add(t.toLowerCase());
    points.push(t);
  };

  for (const field of extractTouchedResponseFields(diff)) push(field);
  for (const field of extractAddedResponseFields(diff)) push(field);

  if (baseBody && !isRequirementDocument(baseBody) && !isRequirementDocument(proposedBody)) {
    for (const field of extractSemanticDescriptionFields(baseBody, proposedBody)) {
      push(field);
    }
    if (baseBody.description !== proposedBody.description) {
      for (const word of extractAddedWords(baseBody.description, proposedBody.description)) {
        push(word);
      }
    }
  }

  if (points.length === 0) {
    for (const row of diff) {
      const seg = row.path.split("/").pop() ?? "";
      if (seg && !/^\d+$/.test(seg) && seg !== "properties" && seg !== "required") {
        push(seg);
      }
    }
  }

  return points.slice(0, 4);
}
