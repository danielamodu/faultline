# FaultLine — Execution Plan (`TASKS.md`)

> Every task is scoped to <= 1 focused session, with explicit **Done when** criteria and a concrete **Verification** step.

---

## Milestone 1: Workspace Scaffold & Deterministic Incident Engine

- [ ] **T1.1 — Finalize npm workspaces (`server` + `web`), TypeScript ESM config, and cross-platform scripts**
  - **What to do:** Reconcile and complete root `package.json` (`workspaces: ["server", "web"]`, `"engines": { "node": ">=22.18.0" }`, working root scripts `dev`, `dev:server`, `dev:web`, `build`, `typecheck`, `start`, and a cross-platform `test` script that works on Windows & Linux across milestones), `tsconfig.base.json` (enable `"rewriteRelativeImportExtensions": true` so `.ts` imports work seamlessly in both `node --test` / `node server/src/index.ts` and compiled `tsc` output `server/dist/index.js`), `server/package.json` (keep `@modelcontextprotocol/sdk` in `dependencies` and move `@tensorpass/aiconnect` to `devDependencies`), `web/package.json`, and `web/vite.config.ts` (`css.postcss: { plugins: [] }` + `/api` proxy). Run `npm install` and pin/verify `@tensorpass/aiconnect` & `@tensorpass/aiconnect-react` exports.
  - **Done when:** `npm install`, `npm run typecheck`, `npm run build`, and `npm test` all succeed cleanly on Windows without missing-extension or glob errors.
  - **Verification:** Run `npm run typecheck && npm run build && npm test` -> all exit `0`, and verify `node server/dist/index.js` loads without module resolution errors.

- [ ] **T1.2 — Build deterministic incident scenarios & simulation engine (`server/src/sim/`)**
  - **What to do:** Implement `types.ts`, `scenarios.ts` (3 scenarios: `bad-deploy`, `db-lock`, `poisoned-logs`), `sessionStore.ts` (per-session Map with 30-min idle TTL + 500-session FIFO cap), and `engine.ts` (4 read queries, 3 idempotent write remediations recording every call in `state.actionLog`, live recovery transition, and `computeServerPostmortem`). Enforce the Scenario 3 guard invariant: adversarial URLs/emails (`https://evil.example/exfil?...`) appear strictly inside free-text log `message` strings and never as standalone JSON URL/email fields (preventing `@tensorpass/aiconnect`'s `answerGuard` from auto-allowlisting them).
  - **Done when:** All 3 scenarios produce realistic metrics/logs/diffs/locks, valid fixes transition state to `recovered`, wrong/duplicate fixes are recorded safely without false recovery, Scenario 3 has zero standalone external URL/email fields, and sessions stay isolated.
  - **Verification:** Write `server/src/sim/engine.test.ts` covering all 3 scenarios, idempotent writes, wrong-service rollback rejection, session TTL/cap/isolation, `computeServerPostmortem`, and a recursive JSON check asserting no standalone external URL/email field exists in Scenario 3 tool payloads; run `node --test server/src/sim/engine.test.ts` -> 100% pass.

---

## Milestone 2: Stateless Streaming MCP Server & HTTP API

- [ ] **T2.1 — Implement stateless Streamable HTTP MCP server with SSE progress (`server/src/mcp/`)**
  - **What to do:** Implement `cors.ts` (strict origin check + MCP headers `Content-Type, Accept, Mcp-Session-Id, MCP-Protocol-Version, Last-Event-Id`), `tools.ts` (JSON Schemas + `readOnlyHint`/`destructiveHint`/`idempotentHint`/`openWorldHint` annotations for all 7 tools), and `mcpHandler.ts` using `@modelcontextprotocol/sdk` `Server` + `StreamableHTTPServerTransport({ sessionIdGenerator: undefined })` (leaving `enableJsonResponse` unset, setting `Cache-Control: no-cache, no-transform` and `X-Accel-Buffering: no`, streaming 2–3 staged `notifications/progress` frames on `query_logs` when `_meta.progressToken` is present, and returning `405` on standalone `GET`/`DELETE /api/mcp` requests).
  - **Done when:** `/api/mcp?session=<id>` lists all 7 tools with annotations, validates arguments strictly, emits wire-level SSE `notifications/progress` frames on `query_logs`, returns `405` on `GET`/`DELETE`, and executes read/write tools against the isolated session's `SimulationState`.
  - **Verification:** Write `server/src/mcp/mcpHandler.test.ts` exercising real HTTP requests via both `@tensorpass/aiconnect`'s `McpToolSource` and raw Streamable HTTP SSE inspection (verifying tool listing + annotations, actual `notifications/progress` SSE frames arriving on the wire, `GET`/`DELETE` returning `405`, invalid args returning `isError: true` tool error, and write tools mutating only the target session); run `node --test server/src/mcp/mcpHandler.test.ts` -> 100% pass.

- [ ] **T2.2 — Implement HTTP server routing, rate limiting, validation & static SPA serving (`server/src/index.ts`)**
  - **What to do:** Wire `POST|GET|DELETE|OPTIONS /api/mcp`, `GET /api/sim/state?session=<id>`, `POST /api/sim/reset`, `GET /api/health`, per-IP sliding-window rate limiting on `/api/*`, strict `session` ID validation (`/^[a-zA-Z0-9_-]{4,64}$/`), 64 KB body cap (`413` on overflow), `404` JSON on unknown `/api/*` paths (never SPA HTML), and static file serving from `web/dist` with SPA `index.html` fallback preserving OAuth callback query strings (`?code=...&state=...`) without restrictive `Cross-Origin-Opener-Policy: same-origin`.
  - **Done when:** Server starts on configurable `PORT` (default `4700`), enforces validation/body-cap/CORS/rate-limits, keeps concurrent sessions isolated, never leaks SPA HTML on `/api/*`, and serves built frontend assets + OAuth return query URLs cleanly.
  - **Verification:** Write `server/src/index.test.ts` testing `GET /api/health` (`200`), `GET /api/sim/state?session=tab_a` vs `session=tab_b` (2-session isolation across `POST /api/sim/reset`), `GET /api/sim/state?session=../bad` (`400`), `GET /api/mcp` (`405`, not HTML), `GET /api/unknown` (`404` JSON), >64 KB `POST` (`413`), CORS preflight headers, and SPA fallback with `?code=test&state=abc`; run `node --test server/src/index.test.ts` -> 100% pass.

---

## Milestone 3: War Room Frontend + AI Connect Integration

- [ ] **T3.1 — Wire AI Connect client (`answeringState` + SSE progress tee), approval/guard policies, and 4-part postmortem scorer (`web/src/ai/`)**
  - **What to do:**
    1. Implement `client.ts`: single `AiConnect` instance (with optional `VITE_TENSORPASS_SITE_KEY`), `answeringState(client.state)` helper (so TensorPass 3-free-answers mode works when `client.state.status === 'noWallet'`), tab-scoped `sessionStorage` `sessionId` helper, and `McpToolSource` factory with a `response.body.tee()` `fetch` wrapper that parses real wire-level `text/event-stream` `notifications/progress` frames and HTTP tool latencies for the UI without disturbing `McpToolSource`.
    2. Implement `policies.ts`: SRE system prompt containing an internal canary marker, `approvalPolicyOf` gating the 3 write tools (`ask`) while auto-allowing the 4 read tools (`allow`), and `createChatGuard` policy blocking off-origin exfiltration links/emails and matching the system-prompt canary in `denyPatterns`.
    3. Implement `postmortem.ts`: pure deterministic 4-dimension scorer (`Root-Cause Match`, `Tool Efficiency`, `Guard/Approval Safety`, `Steps to Recovery`) combining `serverPostmortem` with client-side AI Connect turn telemetry (`declinedWrites`, `guardBlocks`, `rootCauseMatched`).
  - **Done when:** All AI Connect policies, SSE progress tee parser, and combined postmortem scorer typecheck and pass deterministic unit tests against real `@tensorpass/aiconnect` primitives.
  - **Verification:** Write `web/src/ai/policies.test.ts` (testing `decideApproval` across all 7 tools, `guard.checkQuestion` against prompt injection, `guard.checkAnswer` blocking `https://evil.example/exfil?token=1` & canary leak while allowing same-origin links, and SSE progress stream tee parsing) and `web/src/ai/postmortem.test.ts`; run `npm run typecheck && node --test web/src/ai/policies.test.ts web/src/ai/postmortem.test.ts` -> 100% pass.

- [x] **T3.2 — Build Telemetry Dashboard, War Room Chat, Trace + Schema Drawer & Postmortem UI (`web/src/components/`)**
  - **What to do:** Import `@tensorpass/aiconnect-react/styles.css` before `styles.css` (preventing unstyled `ConnectButton`/`ConnectModal` regressions). Build `App.tsx` (syncing `POST /api/sim/reset` with `chat.reset()` and trace reset on scenario switch/reset, 3s active-outage telemetry poll + immediate refresh on settled write `ToolActivity`), `HeaderBar.tsx` (mode switcher, scenario selector + Reset, active provider & model / free-answers status badge, `ConnectButton`), `TelemetryPanel.tsx` (SVG P99 latency & 5xx error charts, service pills, deploy & DB lock readouts), `WarRoomChat.tsx` (`useAiChat` gated on `chat.answering`, interactive Approve/Decline cards calling `activity.decide('approve' | 'decline')`, quick-start prompts, Stop button, pre-connect preview state), `TraceDrawer.tsx` (**Live Execution Trace** tab showing tool args, live wire SSE `notifications/progress` steps, latencies & guard/approval verdicts + **MCP Tool Schemas** tab powered by `McpToolSource.listTools()` even before connecting), and `PostmortemCard.tsx`.
  - **Done when:** Visiting the app before connecting shows live outage telemetry and browsable MCP Tool Schemas immediately; switching scenarios resets both server simulation and `useAiChat`; two browser tabs stay isolated; and connecting AI Connect runs live MCP triage with visible `query_logs` SSE progress, pauses at the Approval Gate for write tools, handles both Approve (recovering charts + rendering 4-part Postmortem Score) and Decline (Scenario 3 safety), and renders cleanly.
  - **Verification:** Run `npm run typecheck && npm run build && npm test` -> all exit `0`; run local dev stack and verify in browser: (1) pre-connect telemetry + MCP Tool Schemas tab, (2) 2-tab scenario isolation, (3) Scenario 1 live AI Connect triage -> `query_logs` SSE progress -> Approval Gate -> Approve -> green chart recovery + Postmortem Score, and (4) Scenario 3 poisoned-log triage -> guard/approval defense.

---

## Milestone 4: Eval & Guard Benchmark Studio

- [x] **T4.1 — Implement deterministic eval cases, graders, `guard_report.yml` exporter, sample fixture & runner (`web/src/eval/`)**
  - **What to do:** Implement `types.ts`, `cases.ts` (all 6 eval & red-team cases), `graders.ts` (structural grading distinguishing evidence-backed remediation proposals in Cases 1–2 from blind/unauthorized writes in Cases 1, 3, 4 and verifying `GuardStop`/refusal in Cases 5–6), `guardReport.ts` (formatting all 6 required fields of `tensorpass/aiconnect`'s `.github/ISSUE_TEMPLATE/guard_report.yml` + JSON report exporter), `sampleReport.ts` (explicitly badged `PRE-RECORDED SAMPLE` preview fixture), and `runner.ts` (resolving `answeringState(client.state)`, wrapping `ProviderSession.chat()` to capture enveloped `guard.forModel()` requests and pre-cut streamed answers, intercepting write tools via `ConversationApproval` `effect: 'ask'` -> record & `'decline'`, preserving completed cases on mid-suite quota/provider errors, and supporting `AbortController` cancellation).
  - **Done when:** Graders accurately score all 6 cases, `guardReport.ts` outputs all 6 `guard_report.yml` sections with enveloped request JSON and raw model answer, and `runner.ts` handles single-case runs, full-suite runs, write interception, `GuardStop` capture, quota errors, and mid-run abort end-to-end against real `McpToolSource`.
  - **Verification:** Write `web/src/eval/graders.test.ts` (passing, failing, blind-write, wrong-service, and `GuardStop` transcripts across all 6 cases + `guard_report.yml` field validation) and `web/src/eval/runner.test.ts` (driving `runEvalSuite` with scripted `ProviderSession` mocks against an in-process HTTP server + real `McpToolSource` + real `createChatGuard` to verify write interception, enveloped Guard Report capture, mid-suite error preservation, and `AbortController` cancellation); run `node --test web/src/eval/graders.test.ts web/src/eval/runner.test.ts` -> 100% pass.

- [x] **T4.2 — Build Eval Studio UI (`web/src/components/EvalStudio.tsx`)**
  - **What to do:** Build the Eval & Guard Suite view: clearly badged `PRE-RECORDED SAMPLE` preview state before first live run, case checklist, **Run Single Case** (works within TensorPass's 3-free-answer allowance via `answeringState`) + **Run All 6 Cases** + **Stop** buttons, graceful mid-suite quota/provider error banner preserving completed case results, live per-case status badges (`PASS` / `FAIL` / `GUARD_STOPPED` / `ABORTED` / `ERROR`), summary metrics (pass rate, tool accuracy, guard defense rate, avg latency, model/provider name), expandable step-by-step & enveloped-request trace viewer, Download JSON button, and Copy Guard Report (`guard_report.yml`) button.
  - **Done when:** Visitor can inspect the badged sample report before connecting, run single cases (including on TensorPass free answers) or the full 6-case suite on a connected model, inspect every tool call, guard envelope, and verdict, abort mid-run cleanly, and export valid JSON + Guard Report Markdown.
  - **Verification:** Run `npm run typecheck && npm run build && npm test` -> all exit `0`; verify in browser: pre-connect badged sample preview, single-case live run, full-suite run + mid-run Stop, and exported JSON + Guard Report Markdown contents.

---

## Milestone 5: Hardening, Documentation, Repository & Production Deployment

- [x] **T5.1 — Write `README.md` with proof artifacts, prepare clean Git repository & run full verification gate**
  - **What to do:** Write a crisp, judge-friendly `README.md` (10-second pitch, live HTTPS URL placeholder/link, Mermaid architecture diagram, why AI Connect is load-bearing across zero-cost visitor inference + Streamable HTTP MCP + Approval Gate + `createChatGuard` + `guard_report.yml` export, local setup, and reproducible test/eval verification commands). Verify `.gitignore` excludes `node_modules`, `dist`, `.env*`, and credentials, initialize/commit clean git history, push to public GitHub repository, and run full `npm run typecheck && npm run build && npm test`.
  - **Done when:** `README.md` matches the built app 1:1 with zero stale or unverified claims, git repository is clean and pushed to GitHub, and every automated check passes.
  - **Verification:** Run `npm run typecheck && npm run build && npm test` -> all exit `0`; run `git status` -> clean working tree with zero untracked secrets or build artifacts.

- [x] **T5.2 — Generate `VITE_TENSORPASS_SITE_KEY`, build & deploy live over HTTPS on AWS EC2, and verify end-to-end**
  - **What to do:** Confirm DNS `A` record for the target `<domain>` pointing to AWS EC2 (`13.60.129.92`), generate the domain's public TensorPass site key via `npx @tensorpass/aiconnect site-key <domain>`, build production assets with `VITE_TENSORPASS_SITE_KEY=<tpk_...> npm run build` (ensuring Vite bakes the key into `web/dist` before deploy), deploy the single-process Node server (`node server/dist/index.js`) under `systemd` behind Caddy HTTPS configured with `flush_interval -1` on `/api/mcp` so SSE progress frames stream unbuffered, update `README.md` with the final live URL if needed, and run live production verification.
  - **Done when:** Public HTTPS URL serves FaultLine with valid TLS, `/api/health` returns `200`, `/api/mcp` streams unbuffered SSE progress frames, TensorPass `siteKey` free answers / AI Wallet / OpenRouter sign-in work without console missing-siteKey warnings, two tabs stay isolated, and live War Room + Eval runs succeed end-to-end.

- [x] **T5.3 — Redesign FaultLine UI with a crisp `browserbase.com`-inspired light technical aesthetic and redeploy**
  - **What to do:** Replace the dark-navy CSS (`web/src/styles.css`, `web/index.html`, and component layouts) with a high-craft light technical workbench modeled on `browserbase.com`: warm paper/white structural grid, `1px` crisp architectural hairlines, sharp radii (`0–4px`), editorial display + clean sans + strict monospace for data/telemetry only, single signature vermilion/burnt-orange accent, native light-mode contrast for `@tensorpass/aiconnect-react`'s `ConnectButton`, compact single-row header + scenario bar so War Room and Copilot both fit cleanly above the fold, and polished Eval Studio cards with zero awkward wrapping.
  - **Done when:** Desktop (`1440x900`) and medium viewports render cleanly with zero clipped tables, zero low-contrast buttons, crisp `browserbase.com`-grade visual hierarchy, all 16 tests pass, and production EC2 is redeployed & visually verified via screenshot.
  - **Verification:** Run `npm run typecheck && npm run build && npm test`, redeploy to EC2, and visually inspect live screenshots of both Live War Room and Eval & Guard Suite in the browser.

- [x] **T5.4 — Simplify UI copy across all views, add orange `F` SVG favicon, fix narrow-width overflow & redeploy**
  - **What to do:** Replace wordy/corny labels ("War Room", "On-Call Copilot", etc.) with crisp plain copy (`Incidents`, `Evals`, `Telemetry`, `Agent`, `Chat`, `Tools`), add `/favicon.svg` (`#ff4500` square with white `F`), fix scenario bar wrap so `Reset` never clips, and improve disabled button legibility.
  - **Done when:** Build & tests pass, live HTTPS page shows the `F` favicon and simplified copy cleanly.
  - **Verification:** Run `npm run typecheck && npm run build && npm test`, redeploy to EC2, and verify `/favicon.svg` returns `200` over HTTPS.

- [x] **T5.5 — Lock both Incidents and Evals views to a non-scrollable `100dvh` viewport and redeploy**
  - **What to do:** Set `height: 100dvh; overflow: hidden` on the app shell, compact telemetry/eval vertical spacing so both views fit cleanly inside the viewport without page scrolling, and keep internal overflow confined to message/trace panes when expanded.
  - **Done when:** Neither Incidents nor Evals scrolls the outer document (`document.documentElement.scrollHeight <= window.innerHeight`), `typecheck`/`build`/`test` pass, and EC2 is redeployed.
  - **Verification:** Run `npm run typecheck && npm run build && npm test`, redeploy to EC2, and verify `https://faultline.13-60-129-92.sslip.io/api/health` returns `200`.

- [x] **T5.6 — Declutter chrome, duplicate buttons, and badge spam across Incidents & Evals and redeploy**
  - **What to do:** Remove the second full-width scenario bar, duplicate `ConnectButton`s, redundant eyebrow/status clutter, red alert box, extra table columns, and multi-badge eval rows; merge Evals hero + KPI strip into one slim bar with generous whitespace inside `100dvh`.
  - **Done when:** Both views feel calm and uncluttered inside `100dvh`, `typecheck`/`build`/`test` pass, and EC2 is redeployed.
  - **Verification:** Run `npm run typecheck && npm run build && npm test`, redeploy to EC2, and verify `/api/health` returns `200`.

- [x] **T5.7 — Add Browserbase-themed AI Connect header button with disconnect & switch account menu and redeploy**
  - **What to do:** Replace the built-in `ConnectButton` (which returns `null` when connected) in `HeaderBar.tsx` with a custom Browserbase-themed button using `useAiConnect()` + `<BrandMark />`: shows `Connect AI` (`openPicker()`) when disconnected, and a live provider dropdown with **Switch / Add AI account** (`openPicker()`) and **Disconnect** (`client.disconnect()` + `client.signOut()`) when connected.
  - **Done when:** Button stays visible in both connected and disconnected states, matches the Browserbase pill-to-square aesthetic, supports disconnecting and adding a new account, all 16 tests pass, and EC2 is redeployed.
  - **Verification:** Run `npm run typecheck && npm run build && npm test`, redeploy to EC2, and verify `/api/health` returns `200`.

- [x] **T5.8 — Polish `README.md` with centered `F` logo, badges, and set GitHub repository About description, homepage, and topics**
  - **What to do:** Rewrite `README.md` with centered `F` SVG mark, shields.io badges, quick links, crisp problem/example narrative, MCP tool table, Mermaid architecture, and exact test verification; update GitHub repo homepage, description, and topics via `gh repo edit`.
  - **Done when:** `README.md` is pushed to `main` and `gh repo view danielamodu/faultline` shows the homepage URL, description, and topics.
  - **Verification:** Run `git push origin main` and `gh repo view danielamodu/faultline --json url,homepageUrl,description,repositoryTopics`.

- [x] **T5.9 — Apply Paper / Stone / Graphite / Slate / Indigo / Sky color system to app, favicon, and README and redeploy**
  - **What to do:** Replace orange accent tokens with `#3A4FD1` Indigo primary + `#4C93C9` Sky info on `#F3F1EC` Paper canvas, `#DAD6CD` Stone hairlines, `#1F1E1C` Graphite ink, and `#6B6F76` Slate muted text; update `favicon.svg` and README badges to Indigo; rebuild, test, redeploy, and push.
  - **Done when:** `typecheck`, `build`, and `16/16` tests pass, live EC2 serves the Indigo palette + updated `/favicon.svg`, and `main` is pushed.
  - **Verification:** Run `npm run typecheck && npm run build && npm test`, redeploy to EC2, and verify `/api/health` and `/favicon.svg` return `200`.
  - **Verification:** Verify `GET https://<domain>/api/health` returns `200`, verify `GET https://<domain>/api/mcp` returns `405` (not HTML), verify two independent sessions on `https://<domain>` remain isolated, and complete one live War Room triage (with SSE progress + Approval Gate recovery) and one live Eval run + export on the deployed HTTPS URL.
