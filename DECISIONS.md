# FaultLine — Decision Log (`DECISIONS.md`)

Log every architectural, scope, or implementation deviation here with the date and reason.

| Date | Decision | Reason |
| --- | --- | --- |
| 2026-12-22 | Deploy single-process Node.js server to AWS EC2 (Caddy HTTPS + systemd) and configure `VITE_TENSORPASS_SITE_KEY` | Keeps in-memory `sessionStore.ts` simple and stateful without Durable Objects, and enables TensorPass 3-free-answer onboarding for evaluators without AI Wallet. |
| 2026-12-22 | Pre-build review fixes across `SPEC.md`, `ARCHITECTURE.md`, `TASKS.md`, `DEPENDENCIES.md`, `RISKS.md` | Aligned docs with verified `@tensorpass/aiconnect@0.1.26` runtime behavior (`answeringState` for free answers, `McpToolSource` `fetch` SSE stream tee for `notifications/progress`, `ProviderSession` recording wrapper for `guard_report.yml` envelopes, `effect: 'ask'` write interception in evals, hybrid server+client 4-part Postmortem Score, and Node >= 22.18 `rewriteRelativeImportExtensions` build/test compatibility). |
