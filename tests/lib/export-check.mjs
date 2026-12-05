// Check 8: AGENTS.md export works for a judge (no clipboard permission) and produces real content.
import { attachErrorWatchers, firstVisible, newBucket } from "./harness.mjs";
import { assert } from "./runner.mjs";

export async function checkExport(browser, BASE_URL) {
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

  // With clipboard permission: the exported text must be real AGENTS.md content (or a download of it).
  const ctx2 = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx2.grantPermissions(["clipboard-read", "clipboard-write"], { origin: new URL(BASE_URL).origin });
  const p2 = await ctx2.newPage();
  await p2.goto(BASE_URL, { waitUntil: "networkidle" });
  const btn2 = await firstVisible([
    () => p2.getByTestId("export-agents-md"),
    () => p2.getByRole("button", { name: /AGENTS\.md/i }),
  ], { label: "AGENTS.md export button" });
  const download = p2.waitForEvent("download", { timeout: 1500 }).catch(() => null);
  await btn2.click();
  const dl = await download;
  const exported = dl
    ? await dl.createReadStream().then(async (s) => { let t = ""; for await (const c of s) t += c; return t; })
    : await p2.evaluate(() => navigator.clipboard.readText());
  await ctx2.close();
  assert(/AGENTS\.md/.test(exported) && /Shared Decisions|Decision|결정/i.test(exported),
    `export content is not AGENTS.md (${exported.length} chars)`);
  return `no-permission label "${label}"; exported ${exported.length} chars via ${dl ? "download" : "clipboard"}`;
}
