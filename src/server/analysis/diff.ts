import { escapePointer, isRecord, parseContract } from "./input";
import type { ContractDiff, ContractDocument, JsonValue } from "./types";

function compare(before: JsonValue | undefined, after: JsonValue | undefined, path: string, diff: ContractDiff[]) {
  if (before === after) return;
  if (before === undefined && after !== undefined) {
    diff.push({ op: "add", path, after });
  } else if (after === undefined && before !== undefined) {
    diff.push({ op: "remove", path, before });
  } else if (Array.isArray(before) && Array.isArray(after)) {
    for (let index = 0; index < Math.max(before.length, after.length); index++) {
      compare(before[index], after[index], `${path}/${index}`, diff);
    }
  } else if (isRecord(before) && isRecord(after)) {
    const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].sort();
    for (const key of keys) {
      const previous = Object.hasOwn(before, key) ? before[key] as JsonValue : undefined;
      const next = Object.hasOwn(after, key) ? after[key] as JsonValue : undefined;
      compare(previous, next, `${path}/${escapePointer(key)}`, diff);
    }
  } else if (before !== undefined && after !== undefined) {
    diff.push({ op: "replace", path, before, after });
  }
}

export function diffDocuments(active: ContractDocument, proposed: ContractDocument): ContractDiff[] {
  const diff: ContractDiff[] = [];
  compare({ ...active } as JsonValue, { ...proposed } as JsonValue, "", diff);
  return diff;
}

export function diffContracts(active: ContractDocument | string, proposed: ContractDocument | string): ContractDiff[] {
  return diffDocuments(parseContract(active, "active"), parseContract(proposed, "proposed"));
}

export function valueAt(value: unknown, pointer: string): unknown {
  for (const token of pointer === "" ? [] : pointer.slice(1).split("/")) {
    const key = token.replaceAll("~1", "/").replaceAll("~0", "~");
    if (Array.isArray(value) && /^(0|[1-9]\d*)$/u.test(key)) {
      value = value[Number(key)];
    } else if (isRecord(value) && Object.hasOwn(value, key)) {
      value = value[key];
    } else {
      return undefined;
    }
  }
  return value;
}
