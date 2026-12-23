# FaultLine — Decision Log (`DECISIONS.md`)

Log every architectural, scope, or implementation deviation here with the date and reason.

| Date | Decision | Reason |
| --- | --- | --- |
| 2026-12-22 | Deploy single-process Node.js server to AWS EC2 (Caddy HTTPS + systemd) and configure `VITE_TENSORPASS_SITE_KEY` | Keeps in-memory `sessionStore.ts` simple and stateful without Durable Objects, and enables TensorPass 3-free-answer onboarding for evaluators without AI Wallet. |
| 2026-12-22 | Redesign frontend from dark-navy cards to a `browserbase.com`-inspired light architectural grid (`#fff`, `#c5d3e8` 1px gridlines, `#ff4500` vermilion accent, Space Grotesk + IBM Plex Sans + IBM Plex Mono) | Eliminated low-contrast dark-on-dark `ConnectButton` clash, cramped multi-row header wrapping, and generic AI dashboard styling. |
| 2026-12-23 | Adopt custom Paper (`#F3F1EC`), Stone (`#DAD6CD`), Graphite (`#1F1E1C`), Slate (`#6B6F76`), Indigo (`#3A4FD1`), and Sky (`#4C93C9`) palette | Gives FaultLine a distinct visual identity with 6.5:1 AA primary contrast while reserving red strictly for semantic incident alerts. |
| 2026-12-22 | Pre-build review fixes across `SPEC.md`, `ARCHITECTURE.md`, `TASKS.md`, `DEPENDENCIES.md`, `RISKS.md` | Aligned docs with verified `@tensorpass/aiconnect@0.1.26` runtime behavior (`answeringState` for free answers, `McpToolSource` `fetch` SSE stream tee for `notifications/progress`, `ProviderSession` recording wrapper for `guard_report.yml` envelopes, `effect: 'ask'` write interception in evals, hybrid server+client 4-part Postmortem Score, and Node >= 22.18 `rewriteRelativeImportExtensions` build/test compatibility). |
