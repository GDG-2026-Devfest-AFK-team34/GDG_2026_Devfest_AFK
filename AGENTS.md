# AGENTS.md — CommonGround (Team 34 / 2026 DevFest AFK)

## Project Identity
- **Name**: CommonGround — *"Git synchronizes code. CommonGround synchronizes intent."*
- **Event**: 2026 DevFest: AFK - Away From Keyboard (Team 34)
- **Deadline**: 17:30 KST submission (external deployed URL required — NO `localhost`!)

## Hackathon Judging & UX Rules (CRITICAL)
1. **Playwright Automated Evaluation**: AI judges (Entrepreneur, Engineer, Investor personas) visit the deployed Vercel URL directly and click through the UI.
   - **No login walls** or mandatory API key input prompts.
   - Every core flow must work **out-of-the-box** with 1-click sample presets AND custom user input.
2. **Scoring Formula**: `(A + B + C) × D`
   - `A`: Works as intended (zero runtime/console errors, real interactive state transitions)
   - `B`: User scalability (works for multi-person dev teams AND 1–2 person solo builders / PMs)
   - `C`: Productivity impact (visible metrics: caught breaking changes, reduced coordination messages, time saved)
   - `D`: Topic fit (1–10 multiplier for productivity improvement)
3. **Graceful AI Fallback**:
   - If `GEMINI_API_KEY` is configured on the server, use Gemini Structured Output for semantic impact reasoning.
   - If `GEMINI_API_KEY` is NOT set, **never error out** — fall back seamlessly to the deterministic TypeScript AST/JSON/keyword hybrid Impact Engine.

## Engineering Guardrails
- Stack: Next.js (App Router), TypeScript, Tailwind CSS, `lucide-react`.
- Persistence: Client state + `localStorage` + clean in-memory/API simulation so zero external DB setup is required for deployment.
- Always run before finishing any task:
  - `npm run typecheck`
  - `npm run build`
