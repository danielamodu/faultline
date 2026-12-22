# FaultLine — Agent Standing Rules (`GEMINI.md`)

1. **Start every session by reading `SPEC.md`, `ARCHITECTURE.md`, and `TASKS.md`** before making any edits or running implementation commands.
2. **Only work on tasks listed in `TASKS.md`.** Work through milestones in order unless the user explicitly reprioritizes.
3. **Add new work to `TASKS.md` before doing it.** If a bug fix, refactor, or enhancement is discovered mid-build, add a concrete task (with "done when" and verification) to `TASKS.md` first.
4. **Tick tasks off in `TASKS.md` (`[x]`) only after their verification step passes**, and log any architectural or scope deviations in `DECISIONS.md`.
5. **If code and spec disagree, stop and ask the user.** Do not silently change `SPEC.md` or improvise around a spec mismatch without approval.
6. **Zero server-side LLM keys and zero mocked claims.** Every AI Connect feature claimed in the UI or README (MCP streaming, approval gate, guards, evals) must be wired to real `@tensorpass/aiconnect` primitives and verified.
