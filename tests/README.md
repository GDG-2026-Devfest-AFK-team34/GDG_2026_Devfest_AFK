# tests/

`e2e-smoke.mjs` — headless Playwright smoke suite that clicks through the app like the hackathon AI judge.

```bash
npm run build && PORT=3098 npm run start &
NODE_PATH=/media/pj/ssd-linux/tools/teardown-deps/node_modules \
BASE_URL=http://127.0.0.1:3098 node tests/e2e-smoke.mjs   # exit 0 = all checks pass
```

Env: `BASE_URL` (default `http://127.0.0.1:3099`), `ARTIFACTS_DIR` (default
`/home/pj/dev/GDG_2026_Devfest_AFK/.workflow-runtime/artifacts`), `CHROME_PATH` (optional).

Locators try `data-testid` first, then Korean/English role/text (`tests/lib/harness.mjs`), so the suite
works before and after UI modularization. Supported test ids: `tab-{impact|inbox|dashboard|memory|contracts}`,
`preset-{id}`, `proposal-title-input`, `proposal-after-spec`, `run-analysis`, `impact-result`,
`inbox-complete`, `approve-proposal`, `reset-workspace`, `export-agents-md`.

Outputs: `desktop-impact.png`, `mobile-impact.png`, `e2e-smoke-result.json` in the artifacts dir.

Known `src/` bugs that QA cannot fix are listed in `KNOWN_BUGS` (`tests/lib/runner.mjs`): they print
`XFAIL` and do not fail the run. `STRICT=1` makes them fail; `XPASS` means fixed, so delete the entry.
