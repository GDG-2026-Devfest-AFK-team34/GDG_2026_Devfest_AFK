import { createHash } from "node:crypto";
import type {
  AnalysisErrorCode, AnalysisInput, AnalysisSnapshot, ContractDocument, ContractReference, SourceSnippet, TaskSnapshot,
} from "./types";

const maxTextLength = 30_000;
const maxSnippetLength = 4_000;
const methods = new Set(["GET", "POST", "PUT", "PATCH", "DELETE"]);
const schemaTypes = new Set(["object", "string", "number", "integer", "boolean", "null"]);

export class AnalysisError extends Error {
  constructor(readonly code: AnalysisErrorCode, message: string, readonly field?: string) {
    super(message);
  }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" &&
    [Object.prototype, null].includes(Object.getPrototypeOf(value));
}

export function sha256(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

export function isNonblank(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function inputError(field: string, message: string): never {
  throw new AnalysisError("INVALID_INPUT", message, field);
}

function unsupported(field: string): never {
  throw new AnalysisError("UNSUPPORTED_CONTRACT", "Expected a supported ContractDocument schema of depth at most 5.", field);
}

function checkSize(length: number, limit: number, field: string, unit: string): void {
  if (length > limit) throw new AnalysisError("INPUT_TOO_LARGE", `Limit is ${limit} ${unit}.`, field);
}

function text(value: unknown, field: string, allowBlank = false): string {
  if (typeof value !== "string" || (!allowBlank && !isNonblank(value))) {
    inputError(field, allowBlank ? "Expected text." : "Expected a nonblank string.");
  }
  checkSize(value.length, maxTextLength, field, "UTF-16 code units");
  return value;
}

function revision(value: unknown, field: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    inputError(field, "Expected a nonnegative integer revision.");
  }
  return value;
}

function parseSchema(value: unknown, field: string, depth = 1): Record<string, unknown> {
  if (depth > 5 || !isRecord(value) || typeof value.type !== "string" || !schemaTypes.has(value.type)) {
    unsupported(field);
  }
  return Object.fromEntries(Object.keys(value).sort().map((key) => {
    const item = value[key];
    const childField = `${field}/${escapePointer(key)}`;
    switch (key) {
      case "type":
        return [key, item];
      case "description":
        return [key, text(item, childField, true)];
      case "properties":
        if (value.type !== "object" || !isRecord(item)) unsupported(childField);
        return [key, Object.fromEntries(Object.keys(item).sort().map((name) => [
          name, parseSchema(item[name], `${childField}/${escapePointer(name)}`, depth + 1),
        ]))];
      case "required":
        if (value.type !== "object" || !Array.isArray(item) ||
            !Array.from(item).every((name) => typeof name === "string") || new Set(item).size !== item.length) {
          unsupported(childField);
        }
        return [key, Array.from(item, (name) => text(name, childField, true))];
      case "additionalProperties":
        if (value.type !== "object") unsupported(childField);
        return [key, typeof item === "boolean" ? item : parseSchema(item, childField, depth + 1)];
      case "enum":
        if (!Array.isArray(item) || item.length === 0) unsupported(childField);
        return [key, Array.from(item, (entry: unknown) => {
          if (entry === null || typeof entry === "boolean") return entry;
          if (typeof entry === "number" && Number.isFinite(entry)) return Object.is(entry, -0) ? 0 : entry;
          if (typeof entry === "string") return text(entry, childField, true);
          unsupported(childField);
        })];
      default:
        unsupported(childField);
    }
  }));
}

export function parseContract(value: unknown, field: string): ContractDocument {
  let parsed = value;
  if (typeof value === "string") {
    checkSize(value.length, maxTextLength, field, "UTF-16 code units");
    try {
      parsed = JSON.parse(value) as unknown;
    } catch {
      inputError(field, "Contract text must be valid JSON.");
    }
  }
  if (!isRecord(parsed)) inputError(field, "Expected a contract object.");
  if (Object.keys(parsed).some((key) => !["contractKey", "method", "path", "description", "responseSchema"].includes(key))) {
    unsupported(field);
  }
  const method = parsed.method;
  if (typeof method !== "string" || !methods.has(method)) inputError(`${field}.method`, "Unsupported HTTP method.");
  const path = text(parsed.path, `${field}.path`);
  if (!path.startsWith("/") || path.startsWith("//") || path.includes("\\")) unsupported(`${field}.path`);
  const contract: ContractDocument = {
    contractKey: text(parsed.contractKey, `${field}.contractKey`),
    method: method as ContractDocument["method"],
    path,
    description: text(parsed.description, `${field}.description`, true),
    responseSchema: parseSchema(parsed.responseSchema, `${field}.responseSchema`),
  };
  checkSize(JSON.stringify(contract).length, maxTextLength, field, "UTF-16 code units");
  return contract;
}

export function escapePointer(token: string): string {
  return token.replaceAll("~", "~0").replaceAll("/", "~1");
}

function parseReference(value: unknown, field: string): ContractReference {
  if (!isRecord(value) || (value.role !== "producer" && value.role !== "consumer") || !Array.isArray(value.selectors)) {
    inputError(field, "Expected a producer or consumer reference with selectors.");
  }
  const selectors = Array.from(value.selectors, (selector: unknown) => {
    const pointer = text(selector, `${field}.selectors`, true);
    if (pointer !== "" && (!pointer.startsWith("/") || /~(?![01])/u.test(pointer))) {
      inputError(`${field}.selectors`, "Expected an RFC 6901 JSON Pointer.");
    }
    return pointer;
  });
  return { contractId: text(value.contractId, `${field}.contractId`), role: value.role, selectors };
}

function parseSource(value: unknown, field: string): SourceSnippet {
  if (!isRecord(value)) inputError(field, "Expected an original source snippet.");
  const rawText = text(value.text, `${field}.text`, true);
  checkSize(rawText.length, maxSnippetLength, `${field}.text`, "UTF-16 code units");
  const normalized = rawText.replace(/\r\n?/gu, "\n");
  const hash = sha256(normalized);
  if (value.sha256 !== hash) inputError(`${field}.sha256`, "Stored source hash does not match LF-normalized text.");
  return {
    id: text(value.id, `${field}.id`),
    path: text(value.path, `${field}.path`),
    text: normalized,
    sha256: hash,
    capturedAt: text(value.capturedAt, `${field}.capturedAt`),
  };
}

function parseTask(value: unknown, field: string): TaskSnapshot {
  if (!isRecord(value) || !Array.isArray(value.contractRefs) || !Array.isArray(value.snippets) ||
      typeof value.referencesDeclared !== "boolean" || (!value.referencesDeclared && value.contractRefs.length > 0)) {
    inputError(field, "Expected task declarations and snippets.");
  }
  checkSize(value.snippets.length, 4, `${field}.snippets`, "snippets");
  return {
    id: text(value.id, `${field}.id`),
    ownerAgentId: text(value.ownerAgentId, `${field}.ownerAgentId`),
    title: text(value.title, `${field}.title`),
    description: text(value.description, `${field}.description`, true),
    revision: revision(value.revision, `${field}.revision`),
    referencesDeclared: value.referencesDeclared,
    contractRefs: Array.from(value.contractRefs, (item, index) => parseReference(item, `${field}.contractRefs.${index}`)),
    snippets: Array.from(value.snippets, (item, index) => parseSource(item, `${field}.snippets.${index}`)),
  };
}

export type ParsedInput = AnalysisInput & { active: ContractDocument; proposed: ContractDocument };

export function parseInput(value: unknown): ParsedInput {
  if (!isRecord(value) || !Array.isArray(value.tasks)) inputError("tasks", "Expected an analysis input with tasks.");
  checkSize(value.tasks.length, 12, "tasks", "tasks");
  const input = {
    contractId: text(value.contractId, "contractId"),
    proposalRevision: revision(value.proposalRevision, "proposalRevision"),
    projectContextRevision: revision(value.projectContextRevision, "projectContextRevision"),
    baseVersionId: text(value.baseVersionId, "baseVersionId"),
    active: parseContract(value.active, "active"),
    proposed: parseContract(value.proposed, "proposed"),
    reason: text(value.reason, "reason"),
    tasks: Array.from(value.tasks, (task, index) => parseTask(task, `tasks.${index}`)),
  };
  const canonical = JSON.stringify(input);
  // Count the larger of canonical and raw contract text so whitespace cannot bypass the budget.
  const extra = (["active", "proposed"] as const).reduce((total, field) =>
    total + (typeof value[field] === "string" ? Math.max(0, value[field].length - JSON.stringify(input[field]).length) : 0), 0);
  checkSize(canonical.length + extra, maxTextLength, "input", "UTF-16 code units");
  const taskIds = input.tasks.map(({ id }) => id);
  const sourceIds = input.tasks.flatMap(({ snippets }) => snippets.map(({ id }) => id));
  if (new Set(taskIds).size !== taskIds.length) inputError("tasks", "Task IDs must be unique.");
  if (new Set(sourceIds).size !== sourceIds.length) inputError("tasks", "Source IDs must be unique in the snapshot.");
  return input;
}

export function snapshotOf(input: ParsedInput): AnalysisSnapshot {
  const { proposalRevision, projectContextRevision, baseVersionId, proposed, tasks } = input;
  const orderedTasks = [...tasks].sort((left, right) => left.id < right.id ? -1 : left.id > right.id ? 1 : 0);
  return {
    proposalRevision,
    projectContextRevision,
    baseVersionId,
    proposedBodyHash: sha256(JSON.stringify(proposed)),
    inputHash: sha256(JSON.stringify({ ...input, tasks: orderedTasks })),
    taskRevisions: Object.fromEntries(orderedTasks.map(({ id, revision }) => [id, revision])),
    analyzedTaskIds: tasks.map(({ id }) => id),
    repositoryScanned: false,
  };
}
