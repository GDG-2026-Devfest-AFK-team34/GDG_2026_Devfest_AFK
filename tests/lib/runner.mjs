// Check runner + summary for the smoke suite, with an explicit known-bug (XFAIL) list.
import { mkdirSync, writeFileSync } from "node:fs";

// Confirmed src/ bugs QA cannot fix (src/** is not QA-owned). They print as XFAIL and do not fail the
// run; STRICT=1 makes them fail. When one starts passing it prints XPASS: delete its entry here.
// Details + verified patch: docs/QA_RUBRIC_REPORT.md.
// `match` must fit the exact failure message of the known bug; any other failure in that check is a FAIL.
export const KNOWN_BUGS = {
  "6a": {
    reason: "BUG-1 CommonGroundWorkspace.tsx:117 save effect overwrites localStorage before load",
    match: /^localStorage overwritten with seed state on reload/,
  },
};
const STRICT = process.env.STRICT === "1";

export const results = [];

export async function check(name, fn) {
  const t0 = Date.now();
  const id = name.split(".")[0];
  const known = !STRICT ? KNOWN_BUGS[id] : undefined;
  try {
    const detail = await fn();
    results.push({ name, ok: true, status: known ? "XPASS" : "PASS",
      detail: known ? `${detail ?? ""} — now fixed: remove "${id}" from KNOWN_BUGS` : detail ?? "", ms: Date.now() - t0 });
  } catch (err) {
    const msg = String(err?.message ?? err).split("\n")[0];
    const expected = Boolean(known && known.match.test(msg));
    results.push({ name, ok: expected, status: expected ? "XFAIL" : "FAIL",
      detail: expected ? `${msg} [known: ${known.reason}]` : msg, ms: Date.now() - t0 });
  }
}

export const assert = (cond, msg) => { if (!cond) throw new Error(msg); };

/** Print the checklist, write the JSON artifact, return the process exit code. */
export function summarize({ baseUrl, artifacts, errors }) {
  const failed = results.filter((r) => !r.ok);
  console.log(`\nCommonGround E2E smoke — ${baseUrl}`);
  console.log("─".repeat(72));
  for (const r of results) console.log(`${r.status.padEnd(5)}  ${r.name}  (${r.ms}ms)\n      ${r.detail}`);
  console.log("─".repeat(72));
  const count = (s) => results.filter((r) => r.status === s).length;
  console.log(`${count("PASS")} pass, ${count("XFAIL")} xfail (known src bug), ${count("XPASS")} xpass, ${count("FAIL")} FAIL` +
    ` — ${failed.length ? "RESULT: FAIL" : "RESULT: OK"}${STRICT ? " [STRICT]" : ""}`);
  try {
    mkdirSync(artifacts, { recursive: true });
    writeFileSync(`${artifacts}/e2e-smoke-result.json`, JSON.stringify({ baseUrl, results, errors }, null, 2));
  } catch { /* artifacts are best-effort */ }
  return failed.length ? 1 : 0;
}
