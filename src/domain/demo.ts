import type { ContractDocument, ImpactVerdict, IntentContent } from "./contracts";

const profile: ContractDocument = { contractKey: "user.read", method: "GET", path: "/api/users/{id}", description: "Read a user profile", responseSchema: { type: "object", properties: { id: { type: "string", format: "uuid" }, name: { type: "string" } }, required: ["id", "name"], additionalProperties: false } };
const fullName: ContractDocument = { ...profile, responseSchema: { ...profile.responseSchema, properties: { id: { type: "string", format: "uuid" }, fullName: { type: "string" } }, required: ["id", "fullName"] } };
const session: ContractDocument = { contractKey: "auth.session", method: "GET", path: "/api/session", description: "Read the current session", responseSchema: { type: "object", properties: { userId: { type: "string" } }, required: ["userId"] } };
const amount: ContractDocument = { contractKey: "invoice.read", method: "GET", path: "/api/invoices/{id}", description: "amount는 원 단위", responseSchema: { type: "object", properties: { amount: { type: "number" } }, required: ["amount"] } };
export interface DemoTask { label: string; title: string; description: string; reference?: { key: string; role: "producer" | "consumer"; selectors: string[] }; source?: { path: string; text: string }; expectedVerdicts: ImpactVerdict[] }
export interface DemoFixture { name: string; active: IntentContent; proposed: IntentContent; otherContracts: ContractDocument[]; reason: string; tasks: DemoTask[]; defaultRecipients: string[] }
const exportTask: DemoTask = { label: "Export", title: "CSV export", description: "", expectedVerdicts: ["unknown"] };
/** Synthetic analysis inputs only. Expected verdicts are for tests, never runtime results. */
export const demoFixtures = {
  "post-delete-policy": { name: "Post deletion policy", active: "All authenticated users can delete posts.", proposed: "Only authors and administrators can delete posts.", reason: "Prevent unauthorized deletion.", otherContracts: [], defaultRecipients: ["Frontend", "Backend", "Testing"], tasks: [
    { label: "Frontend", title: "Post actions", description: "Show the delete button to every authenticated user.", reference: { key: "posts.delete", role: "consumer", selectors: [] }, expectedVerdicts: ["affected", "possible"] },
    { label: "Backend", title: "Authorize post deletion", description: "Allow authenticated callers to delete posts without checking ownership.", reference: { key: "posts.delete", role: "producer", selectors: [] }, expectedVerdicts: ["affected", "possible"] },
    { label: "Testing", title: "Post deletion tests", description: "Verify authenticated deletion; add coverage for authorization policies.", reference: { key: "posts.delete", role: "consumer", selectors: [] }, expectedVerdicts: ["affected", "possible"] },
    { label: "Accessibility", title: "Keyboard navigation on sign-in", description: "Test focus order on the sign-in page only.", expectedVerdicts: ["no_evidence"] },
  ] },
  "user-name-to-full-name": { name: "User profile field rename", active: profile, proposed: fullName, otherContracts: [session], reason: "Replace the response field name with fullName and remove name.", defaultRecipients: ["Frontend", "Backend", "Testing", "Export"], tasks: [
    { label: "Frontend", title: "Profile display", description: "Display a user's label", reference: { key: "user.read", role: "consumer", selectors: ["/responseSchema/properties/name"] }, source: { path: "src/ProfileCard.tsx", text: "const label = user.name;" }, expectedVerdicts: ["affected"] },
    { label: "Backend", title: "User response", description: "Build the profile response", reference: { key: "user.read", role: "producer", selectors: ["/responseSchema/properties/name"] }, source: { path: "src/users.ts", text: "return { id: user.id, name: user.name };" }, expectedVerdicts: ["affected"] },
    { label: "Testing", title: "User response test", description: "Check the response shape", reference: { key: "user.read", role: "consumer", selectors: ["/responseSchema/properties/name"] }, source: { path: "tests/users.test.ts", text: "expect(body.name).toBeDefined();" }, expectedVerdicts: ["affected"] },
    { label: "Auth", title: "Session check", description: "Check the session user ID", reference: { key: "auth.session", role: "consumer", selectors: ["/responseSchema/properties/userId"] }, source: { path: "src/session.ts", text: "const id = session.userId;" }, expectedVerdicts: ["no_evidence"] },
    exportTask,
  ] },
  "amount-unit": { name: "Invoice amount unit change", active: amount, proposed: { ...amount, description: "amount는 천 원 단위" }, otherContracts: [], reason: "amount의 단위를 원에서 천 원으로 변경합니다.", defaultRecipients: ["Frontend", "Export"], tasks: [
    { label: "Frontend", title: "Amount display", description: "금액에 원을 붙여 화면에 표시", reference: { key: "invoice.read", role: "consumer", selectors: ["/responseSchema/properties/amount"] }, source: { path: "src/Invoice.tsx", text: 'const display = body.amount + "원";' }, expectedVerdicts: ["possible", "affected"] }, exportTask,
  ] },
} satisfies Record<string, DemoFixture>;
export type DemoScenarioKey = keyof typeof demoFixtures;
