// Shared helpers for the CommonGround E2E smoke suite.
// Every locator tries a data-testid first, then accessible role/text fallbacks,
// so the suite passes before and after the UI is split into modules.
import { existsSync } from "node:fs";

export const DEFAULT_CHROME =
  "/home/pj/.cache/ms-playwright/chromium-1248/chrome-linux64/chrome";

export function chromeExecutable() {
  const fromEnv = process.env.CHROME_PATH;
  if (fromEnv && existsSync(fromEnv)) return fromEnv;
  return existsSync(DEFAULT_CHROME) ? DEFAULT_CHROME : undefined;
}

/** Return the first candidate locator that is visible within `timeout` ms. */
export async function firstVisible(candidates, { timeout = 6000, label = "element" } = {}) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    for (const make of candidates) {
      const loc = make().first();
      try {
        if (await loc.isVisible()) return loc;
      } catch {
        // detached / invalid selector for this UI version: try the next one
      }
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`not found: ${label}`);
}

/** Tab metadata: testid + accessible-name patterns (Korean + English). */
export const TABS = [
  { key: "impact", testid: "tab-impact", name: /영향 분석 \(Impact|^\s*Impact( Engine| Analysis)?\s*$/i,
    ready: /1-Click|프리셋|Preset|영향 분석 결과/i },
  { key: "inbox", testid: "tab-inbox", name: /에이전트 인박스|Agent Inbox|^\s*Inbox/i,
    ready: /수락|Accept|전체 \(|All \(/i },
  { key: "dashboard", testid: "tab-dashboard", name: /승인 관제|Human Dashboard|^\s*Dashboard/i,
    ready: /최종 승인|Approve/i },
  { key: "memory", testid: "tab-memory", name: /공유 기억|Shared Memory/i,
    ready: /공유 결정|Shared Memory에 추가|Add Decision|Decision/i },
  { key: "contracts", testid: "tab-contracts", name: /API 계약|Contract/i,
    ready: /Before|After|Schema/i },
];

/** Locate a navigation tab without matching in-panel buttons. */
export function tabLocator(page, tab) {
  const nav = page.locator('header, nav, [role="tablist"]');
  return firstVisible(
    [
      () => page.getByTestId(tab.testid),
      () => page.getByRole("tab", { name: tab.name }),
      () => nav.getByRole("button", { name: tab.name }),
      () => nav.getByRole("link", { name: tab.name }),
    ],
    { label: `tab ${tab.key}` }
  );
}

export async function openTab(page, tab) {
  const loc = await tabLocator(page, tab);
  await loc.click();
  await page.waitForTimeout(250);
  const main = page.locator("main").first();
  const scope = (await main.count()) ? main : page.locator("body");
  await scope.getByText(tab.ready).first().waitFor({ state: "visible", timeout: 6000 });
  const text = (await scope.innerText()).trim();
  if (text.length < 20) throw new Error(`tab ${tab.key} rendered near-empty content`);
  return text;
}

export const sel = {
  presetButtons: (page) => [
    () => page.locator('[data-testid^="preset-"]'),
    () => page.getByRole("button", { name: /시나리오|정책 변경|미들웨어|Scenario|Preset/i }),
  ],
  titleInput: (page) => [
    () => page.getByTestId("proposal-title-input"),
    () => page.getByTestId("proposal-title"),
    () => page.getByLabel(/변경 제목|Change title|Title/i),
    () => page.locator('label:has-text("변경 제목") + input'),
  ],
  afterSpec: (page) => [
    () => page.getByTestId("proposal-after-spec"),
    () => page.getByTestId("proposal-after"),
    () => page.getByLabel(/After Spec/i),
    () => page.locator('label:has-text("After Spec") + textarea'),
  ],
  runButton: (page) => [
    () => page.getByTestId("run-analysis"),
    () => page.getByTestId("proposal-submit"),
    () => page.getByRole("button", { name: /영향 분석 실행|Run (Impact|Analysis)|Analyze/i }),
  ],
  resultPanel: (page) => [
    () => page.getByTestId("impact-result"),
    () => page.getByTestId("impact-panel"),
    () => page.locator("section.rounded-xl, div.rounded-xl", { hasText: /영향 분석 결과/ }).filter({ has: page.locator("h2") }),
  ],
  completeButton: (page) => [
    () => page.getByTestId("inbox-complete"),
    () => page.locator('[data-testid^="inbox-complete-"]'),
    () => page.getByRole("button", { name: /검증 완료 보고|Report Completion|Complete/i }),
  ],
  approveButton: (page) => [
    () => page.getByTestId("approve-proposal"),
    () => page.getByRole("button", { name: /^\s*최종 승인\s*$|^\s*Approve\s*$/i }),
  ],
  resetButton: (page) => [
    () => page.getByTestId("reset-workspace"),
    () => page.getByRole("button", { name: /초기화|Reset/i }),
  ],
};

/** Collects console errors, uncaught page errors and failed /api/ calls. */
export function attachErrorWatchers(page, bucket) {
  page.on("console", (msg) => {
    if (msg.type() === "error") bucket.console.push(msg.text().slice(0, 300));
  });
  page.on("pageerror", (err) => bucket.pageErrors.push(String(err).slice(0, 300)));
  page.on("requestfailed", (req) => {
    if (req.url().includes("/api/")) bucket.api.push(`${req.method()} ${req.url()} failed: ${req.failure()?.errorText}`);
  });
  page.on("response", (res) => {
    if (res.url().includes("/api/") && res.status() >= 400) bucket.api.push(`${res.request().method()} ${res.url()} -> ${res.status()}`);
  });
}

export function newBucket() {
  return { console: [], pageErrors: [], api: [] };
}

export function bucketSize(b) {
  return b.console.length + b.pageErrors.length + b.api.length;
}

/** All localStorage entries whose key contains "commonground" (key name may change across versions). */
export async function readStorage(page, hint = "commonground") {
  return page.evaluate((h) => {
    const out = {};
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.toLowerCase().includes(h)) out[k] = localStorage.getItem(k);
    }
    return out;
  }, hint);
}
