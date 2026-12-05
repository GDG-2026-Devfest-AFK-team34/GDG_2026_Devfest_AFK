import assert from "node:assert/strict";
import { test } from "node:test";
import { ContractDocumentSchema, IntentContentSchema } from "../src/domain/contracts";
import { CursorSchema, DemoSessionSchema } from "../src/domain/api";
import { demoFixtures } from "../src/domain/demo";

test("fixtures contain valid small contract documents and references", () => {
  for (const fixture of Object.values(demoFixtures)) {
    const contracts = [fixture.active, ...fixture.otherContracts];
    for (const contract of [...contracts, fixture.proposed]) IntentContentSchema.parse(contract);
    for (const task of fixture.tasks) {
      const reference = "reference" in task ? task.reference : undefined;
      if (reference) assert(contracts.some(c => typeof c === "string" ? reference.key === "posts.delete" : c.contractKey === reference.key));
    }
  }
});
test("rejects JSON Schema references and missing required fields", () => {
  const doc = demoFixtures["user-name-to-full-name"].active;
  assert.equal(ContractDocumentSchema.safeParse({ ...doc, responseSchema: { ...doc.responseSchema, $ref: "other.json" } }).success, false);
  assert.equal(ContractDocumentSchema.safeParse({ ...doc, responseSchema: { ...doc.responseSchema, required: ["missing"] } }).success, false);
});
test("rename fixture distinguishes missing input from no evidence", () => {
  const fixture = demoFixtures["user-name-to-full-name"];
  assert.deepEqual(fixture.tasks.map(t => t.expectedVerdicts[0]), ["affected", "affected", "affected", "no_evidence", "unknown"]);
  assert.deepEqual(fixture.defaultRecipients, ["Frontend", "Backend", "Testing", "Export"]);
});
test("cursor is a bounded decimal string; demo has a default scenario", () => {
  assert.equal(CursorSchema.parse(undefined), "0");
  assert.equal(CursorSchema.safeParse("9223372036854775808").success, false);
  assert.equal(CursorSchema.safeParse("01").success, false);
  assert.equal(DemoSessionSchema.parse({}).scenarioKey, "post-delete-policy");
});
