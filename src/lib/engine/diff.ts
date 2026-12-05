export interface DiffChange {
  type: "renamed" | "removed" | "added" | "modified";
  fromKey?: string;
  toKey?: string;
  detail: string;
}

type Flat = Map<string, unknown>;

function tryParseJsonObject(raw: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return null;
  } catch {
    return null;
  }
}

/** Flattens nested objects to dot paths (`profile.address.city`). Arrays are leaves. */
function flatten(obj: Record<string, unknown>, prefix = "", out: Flat = new Map()): Flat {
  for (const [key, value] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === "object" && !Array.isArray(value) && Object.keys(value).length > 0) {
      flatten(value as Record<string, unknown>, path, out);
    } else {
      out.set(path, value);
    }
  }
  return out;
}

function parentOf(path: string): string {
  const idx = path.lastIndexOf(".");
  return idx === -1 ? "" : path.slice(0, idx);
}

function typeLabel(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  return typeof value;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Pairs removed/added paths into renames: same parent + same value, or a lone pair per parent. */
function pairRenames(removed: string[], added: string[], before: Flat, after: Flat) {
  const renames: Array<[string, string]> = [];
  const usedR = new Set<string>();
  const usedA = new Set<string>();

  for (const r of removed) {
    const match = added.find(
      (a) => !usedA.has(a) && parentOf(a) === parentOf(r) && same(before.get(r), after.get(a))
    );
    if (match) {
      renames.push([r, match]);
      usedR.add(r);
      usedA.add(match);
    }
  }

  const parents = new Set(removed.filter((r) => !usedR.has(r)).map(parentOf));
  for (const parent of parents) {
    const rs = removed.filter((r) => !usedR.has(r) && parentOf(r) === parent);
    const as = added.filter((a) => !usedA.has(a) && parentOf(a) === parent);
    if (rs.length === 1 && as.length === 1) {
      renames.push([rs[0], as[0]]);
      usedR.add(rs[0]);
      usedA.add(as[0]);
    }
  }

  return {
    renames,
    removed: removed.filter((r) => !usedR.has(r)),
    added: added.filter((a) => !usedA.has(a)),
  };
}

function diffJson(beforeObj: Record<string, unknown>, afterObj: Record<string, unknown>): DiffChange[] {
  const before = flatten(beforeObj);
  const after = flatten(afterObj);
  const removedPaths = [...before.keys()].filter((k) => !after.has(k));
  const addedPaths = [...after.keys()].filter((k) => !before.has(k));
  const { renames, removed, added } = pairRenames(removedPaths, addedPaths, before, after);
  const changes: DiffChange[] = [];

  for (const [from, to] of renames) {
    changes.push({ type: "renamed", fromKey: from, toKey: to, detail: `${from} → ${to}` });
  }
  for (const key of removed) {
    changes.push({ type: "removed", fromKey: key, detail: `필드 제거: ${key}` });
  }
  for (const key of added) {
    changes.push({ type: "added", toKey: key, detail: `필드 추가: ${key}` });
  }
  for (const [key, value] of before) {
    if (!after.has(key) || same(value, after.get(key))) continue;
    const tb = typeLabel(value);
    const ta = typeLabel(after.get(key));
    changes.push({
      type: "modified",
      fromKey: key,
      toKey: key,
      detail: tb !== ta ? `타입 변경: ${key} (${tb} → ${ta})` : `값/타입 변경: ${key}`,
    });
  }
  return changes;
}

const IDENT_ARROW = /([A-Za-z_][\w.]*)\s*(?:->|→|=>)\s*([A-Za-z_][\w.]*)/g;
const looksLikeField = (s: string) => s.includes(".") || /[a-z][A-Z]/.test(s) || /[a-z]_[a-z]/.test(s);

/** Detects `user.name → user.fullName` style renames inside natural-language specs. */
function detectTextRenames(text: string): DiffChange[] {
  const out: DiffChange[] = [];
  for (const m of text.matchAll(IDENT_ARROW)) {
    const [, from, to] = m;
    if (from !== to && looksLikeField(from) && looksLikeField(to)) {
      out.push({ type: "renamed", fromKey: from, toKey: to, detail: `${from} → ${to}` });
    }
  }
  return out;
}

/**
 * Computes structural (nested) JSON diffs when specs are JSON objects, and falls
 * back to natural-language change hints (+ explicit `a → b` field renames).
 */
export function computeSpecDiffDeep(beforeSpec: string, afterSpec: string, title = ""): DiffChange[] {
  const beforeObj = tryParseJsonObject(beforeSpec.trim());
  const afterObj = tryParseJsonObject(afterSpec.trim());
  if (beforeObj && afterObj) return diffJson(beforeObj, afterObj);

  if (beforeSpec.trim() === afterSpec.trim()) return [];
  const renames = detectTextRenames(`${title}\n${afterSpec}`);
  const unique = renames.filter((r, i) => renames.findIndex((x) => x.detail === r.detail) === i);
  return [{ type: "modified", detail: "자연어 스펙/정책 변경 감지" }, ...unique];
}

export function isStructuredSpec(beforeSpec: string, afterSpec: string): boolean {
  return Boolean(tryParseJsonObject(beforeSpec.trim()) && tryParseJsonObject(afterSpec.trim()));
}
