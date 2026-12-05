// CommonGround E2E smoke suite — mimics the hackathon AI judge clicking through the deployed URL.
// Run: NODE_PATH=/media/pj/ssd-linux/tools/teardown-deps/node_modules BASE_URL=http://127.0.0.1:3098 node tests/e2e-smoke.mjs
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { assert, check, summarize } from "./lib/runner.mjs";
import {
  TABS, attachErrorWatchers, readStorage, bucketSize, chromeExecutable, firstVisible, newBucket, openTab, sel,
} from "./lib/harness.mjs";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const BASE_URL = (process.env.BASE_URL || "http://127.0.0.1:3099").replace(/\/$/, "");
const ARTIFACTS = process.env.ARTIFACTS_DIR || "/home/pj/dev/GDG_2026_Devfest_AFK/.workflow-runtime/artifacts";
const QA_TITLE = `QA custom proposal ${Date.now().toString(36)}`;


async function resultText(page) {
  const panel = await firstVisible(sel.resultPanel(page), { label: "impact result panel" });
  return (await panel.innerText()).trim();
}

const browser = await chromium.launch({ headless: true, executablePath: chromeExecutable() });
const errors = newBucket();
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();
attachErrorWatchers(page, errors);

try {
  // 1. Initial load
  await check("1. Initial load: HTTP 200 + non-empty content", async () => {
    const res = await page.goto(BASE_URL, { waitUntil: "networkidle", timeout: 30000 });
    assert(res && res.status() === 200, `status ${res?.status()}`);
    const text = (await page.locator("body").innerText()).trim();
    assert(text.length > 200, `body text too short (${text.length})`);
    assert(/CommonGround/i.test(text), "brand 'CommonGround' not visible");
    return `status 200, ${text.length} chars`;
  });

  // 2. API contract
  await check("2. POST /api/analyze returns proposal with impacts", async () => {
    const res = await context.request.post(`${BASE_URL}/api/analyze`, {
      data: {
        title: "E2E API probe: user.name -> user.fullName",
        authorAgentId: "agent-be",
        category: "api_contract",
        targetContractId: "contract-user-api",
        beforeSpec: '{ "user": { "id": "1", "name": "Kim" } }',
        afterSpec: '{ "user": { "id": "1", "fullName": "Kim" } }',
      },
    });
    assert(res.status() === 200, `status ${res.status()}`);
    const body = await res.json();
    assert(body?.proposal?.id, "missing proposal.id");
    assert(Array.isArray(body.proposal.impacts) && body.proposal.impacts.length > 0, "impacts empty");
    const bad = await context.request.post(`${BASE_URL}/api/analyze`, { data: {} });
    assert(bad.status() === 400, `invalid body should be 400, got ${bad.status()}`);
    const breaking = body.proposal.impacts.filter((i) => i.severity === "breaking").length;
    return `${body.proposal.impacts.length} impacts (${breaking} breaking), mode=${body.proposal.analysisMode}; empty body -> 400`;
  });

  // 3. All 5 tabs
  await check("3. All 5 core tabs render cleanly", async () => {
    const before = bucketSize(errors);
    for (const tab of TABS) await openTab(page, tab);
    await openTab(page, TABS[0]);
    assert(bucketSize(errors) === before, "errors raised while switching tabs");
    return TABS.map((t) => t.key).join(" → ");
  });

  // 4. Preset + custom proposal update results
  await check("4. Preset click + custom proposal update Impact results", async () => {
    const before = await resultText(page);
    const preset = await firstVisible([
      () => page.getByTestId("preset-preset-solo-pricing"),
      () => page.getByTestId("preset-solo-pricing"),
      () => page.getByRole("button", { name: /Pro 요금제|Pro plan/i }),
      () => page.locator('[data-testid^="preset-"]').nth(1),
    ], { label: "second preset" });
    await Promise.all([
      page.waitForResponse((r) => r.url().includes("/api/analyze"), { timeout: 15000 }),
      preset.click(),
    ]);
    await page.waitForTimeout(300);
    const afterPreset = await resultText(page);
    assert(afterPreset !== before, "result panel unchanged after preset click");
    assert(/Pro|요금제|tier/i.test(afterPreset), "preset title not reflected in result");

    const title = await firstVisible(sel.titleInput(page), { label: "title input" });
    await title.fill(QA_TITLE);
    const after = await firstVisible(sel.afterSpec(page), { label: "after spec textarea" });
    await after.fill('{ "user": { "userId": "1", "displayName": "Kim", "tier": "pro" } }');
    const run = await firstVisible(sel.runButton(page), { label: "run analysis button" });
    await Promise.all([
      page.waitForResponse((r) => r.url().includes("/api/analyze"), { timeout: 15000 }),
      run.click(),
    ]);
    await page.getByText(QA_TITLE).first().waitFor({ state: "visible", timeout: 8000 });
    const afterCustom = await resultText(page);
    assert(afterCustom.includes(QA_TITLE), "custom title not shown in result panel");
    return "preset + custom proposal both re-rendered results";
  });

  // 5. Inbox -> Dashboard approve
  await check("5. Inbox completion → Dashboard approve updates UI", async () => {
    await openTab(page, TABS[1]);
    const doneBefore = await page.getByText(/검증 완료$|^Verified$|Completed/).count();
    const complete = await firstVisible(sel.completeButton(page), { label: "inbox complete button" });
    await complete.click();
    await page.getByText(/report_completion|검증 완료|Verified|Completed/).first().waitFor({ timeout: 5000 });
    const doneAfter = await page.getByText(/검증 완료$|^Verified$|Completed/).count();
    assert(doneAfter > doneBefore, `inbox status did not change (${doneBefore} -> ${doneAfter})`);

    await openTab(page, TABS[2]);
    const approve = await firstVisible(sel.approveButton(page), { label: "approve button" });
    await approve.click();
    await page.waitForTimeout(300);
    const store = Object.values(await readStorage(page)).join("");
    assert(store.includes('"approvalStatus":"approved"'), "approved status not persisted in state");
    const approvedVisibleOnDashboard = await page.getByText(/최종 승인됨|Approved/).count();
    await openTab(page, TABS[0]);
    await page.getByText(/최종 승인됨|Approved/).first().waitFor({ timeout: 5000 });
    return `inbox completed ${doneBefore}→${doneAfter}; approved badge on dashboard=${approvedVisibleOnDashboard > 0}`;
  });

  // 6a. Persistence across reload
  await check("6a. localStorage state survives page.reload()", async () => {
    const stored = Object.values(await readStorage(page)).join("");
    assert(stored.includes(QA_TITLE), "custom proposal not written to localStorage");
    await page.reload({ waitUntil: "networkidle" });
    await page.waitForTimeout(500);
    const afterReload = Object.values(await readStorage(page)).join("");
    assert(afterReload.includes(QA_TITLE), "localStorage overwritten with seed state on reload (state lost)");
    await openTab(page, TABS[2]);
    await page.getByText(QA_TITLE).first().waitFor({ state: "visible", timeout: 5000 });
    return "custom proposal visible after reload";
  });

  // 6b. Reset (independent of 6a: re-creates the custom proposal if reload lost it)
  await check("6b. Reset clears custom state back to seed", async () => {
    await openTab(page, TABS[0]);
    if ((await page.getByText(QA_TITLE).count()) === 0) {
      const title = await firstVisible(sel.titleInput(page), { label: "title input" });
      await title.fill(QA_TITLE);
      const run = await firstVisible(sel.runButton(page), { label: "run analysis button" });
      await Promise.all([page.waitForResponse((r) => r.url().includes("/api/analyze")), run.click()]);
      await page.getByText(QA_TITLE).first().waitFor({ state: "visible", timeout: 8000 });
    }
    const reset = await firstVisible(sel.resetButton(page), { label: "reset button" });
    await reset.click();
    await page.waitForTimeout(400);
    assert((await page.getByText(QA_TITLE).count()) === 0, "custom proposal still visible after reset");
    const afterReset = Object.values(await readStorage(page)).join("");
    assert(!afterReset.includes(QA_TITLE), "custom proposal still in localStorage after reset");
    return "reset restored seed state";
  });

  // 8. Export button in a judge-like context (no clipboard permission granted)
  await check("8. AGENTS.md export click raises no uncaught error", async () => {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const p = await ctx.newPage();
    const local = newBucket();
    attachErrorWatchers(p, local);
    await p.goto(BASE_URL, { waitUntil: "networkidle" });
    const btn = await firstVisible([
      () => p.getByTestId("export-agents-md"),
      () => p.getByRole("button", { name: /AGENTS\.md/i }),
    ], { label: "AGENTS.md export button" });
    await btn.click();
    await p.waitForTimeout(800);
    const label = (await btn.innerText()).trim();
    await ctx.close();
    assert(local.pageErrors.length === 0, `uncaught: ${local.pageErrors[0]}`);
    assert(local.console.length === 0, `console error: ${local.console[0]}`);
    return `button label after click: "${label}"`;
  });

  // 7. Responsive screenshots
  mkdirSync(ARTIFACTS, { recursive: true });
  for (const vp of [
    { name: "desktop", width: 1440, height: 900, mobile: false },
    { name: "mobile", width: 390, height: 844, mobile: true },
  ]) {
    await check(`7. Responsive ${vp.name} ${vp.width}x${vp.height}: no overflow + screenshot`, async () => {
      const ctx = await browser.newContext({
        viewport: { width: vp.width, height: vp.height }, isMobile: vp.mobile, hasTouch: vp.mobile,
      });
      const p = await ctx.newPage();
      attachErrorWatchers(p, errors);
      await p.goto(BASE_URL, { waitUntil: "networkidle" });
      await openTab(p, TABS[0]);
      const { sw, iw } = await p.evaluate(() => ({
        sw: document.documentElement.scrollWidth, iw: window.innerWidth,
      }));
      const file = `${ARTIFACTS}/${vp.name}-impact.png`;
      await p.screenshot({ path: file, fullPage: true });
      await ctx.close();
      assert(sw <= iw + 8, `horizontal overflow: scrollWidth ${sw} > innerWidth ${iw} + 8`);
      return `scrollWidth ${sw} / innerWidth ${iw} → ${file}`;
    });
  }

  await check("0. Zero console errors / page errors / failed /api/ requests", async () => {
    const all = [...errors.console.map((e) => `console: ${e}`), ...errors.pageErrors.map((e) => `pageerror: ${e}`),
      ...errors.api.map((e) => `api: ${e}`)];
    assert(all.length === 0, `${all.length} error(s): ${all.slice(0, 3).join(" | ")}`);
    return "clean";
  });
} finally {
  await browser.close();
}

process.exit(summarize({ baseUrl: BASE_URL, artifacts: ARTIFACTS, errors }));
