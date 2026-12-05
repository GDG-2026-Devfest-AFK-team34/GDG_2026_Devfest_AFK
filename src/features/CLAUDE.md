# Folder Contract: `src/features/` (Owner: `ui`)
- Route-level feature views (`/demo` 3-step judging path, `/connect`, `/projects/[id]/*`).
- Keep every component `<= 240` lines. Never duplicate server state-transition logic in client code.
- Use exact Korean status/verdict labels from `DESIGN.md` §5; never show uncalibrated `%` accuracy or "all safe" claims (`INV-07`).
