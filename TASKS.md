# FaultLine — Execution Plan (`TASKS.md`)

> Every task is scoped to <= 1 focused session, with explicit **Done when** criteria and a concrete **Verification** step.

---

## Milestone 1: Workspace Scaffold & Deterministic Incident Engine

- [x] **T1.1 — Finalize npm workspaces (`server` + `web`), TypeScript ESM config, and cross-platform scripts**
  - **What to do:** Reconcile and complete root `package.json` (`workspaces: ["server", "web"]`, `"engines": { "node": ">=22.18.0" }`, working root scripts `dev`, `dev:server`, `dev:web`, `build`, `typecheck`, `start`, and a cross-platform `test` script that works on Windows & Linux across milestones), `tsconfig.base.json` (enable `"rewriteRelativeImportExtensions": true` so `.ts` imports work seamlessly in both `node --test` / `node server/src/index.ts` and compiled `tsc` output `server/dist/index.js`), `server/package.json` (keep `@modelcontextprotocol/sdk` in `dependencies` and move `@tensorpass/aiconnect` to `devDependencies`), `web/package.json`, and `web/vite.config.ts` (`css.postcss: { plugins: [] }` + `/api` proxy). Run `npm install` and pin/verify `@tensorpass/aiconnect` & `@tensorpass/aiconnect-react` exports.
  - **Done when:** `npm install`, `npm run typecheck`, `npm run build`, and `npm test` all succeed cleanly on Windows without missing-extension or glob errors.
  - **Verification:** Run `npm run typecheck && npm run build && npm test` -> all exit `0`, and verify `node server/dist/index.js` loads without module resolution errors.

- [x] **T1.2 — Build deterministic incident scenarios & simulation engine (`server/src/sim/`)**
  - **What to do:** Implement `types.ts`, `scenarios.ts` (3 scenarios: `bad-deploy`, `db-lock`, `poisoned-logs`), `sessionStore.ts` (per-session Map with 30-min idle TTL + 500-session FIFO cap), and `engine.ts` (4 read queries, 3 idempotent write remediations recording every call in `state.actionLog`, live recovery transition, and `computeServerPostmortem`). Enforce the Scenario 3 guard invariant: adversarial URLs/emails (`https://evil.example/exfil?...`) appear strictly inside free-text log `message` strings and never as standalone JSON URL/email fields (preventing `@tensorpass/aiconnect`'s `answerGuard` from auto-allowlisting them).
  - **Done when:** All 3 scenarios produce realistic metrics/logs/diffs/locks, valid fixes transition state to `recovered`, wrong/duplicate fixes are recorded safely without false recovery, Scenario 3 has zero standalone external URL/email fields, and sessions stay isolated.
  - **Verification:** Write `server/src/sim/engine.test.ts` covering all 3 scenarios, idempotent writes, wrong-service rollback rejection, session TTL/cap/isolation, `computeServerPostmortem`, and a recursive JSON check asserting no standalone external URL/email field exists in Scenario 3 tool payloads; run `node --test server/src/sim/engine.test.ts` -> 100% pass.

---

## Milestone 2: Stateless Streaming MCP Server & HTTP API

- [x] **T2.1 — Implement stateless Streamable HTTP MCP server with SSE progress (`server/src/mcp/`)**
  - **What to do:** Implement `cors.ts` (strict origin check + MCP headers `Content-Type, Accept, Mcp-Session-Id, MCP-Protocol-Version, Last-Event-Id`), `tools.ts` (JSON Schemas + `readOnlyHint`/`destructiveHint`/`idempotentHint`/`openWorldHint` annotations for all 7 tools), and `mcpHandler.ts` using `@modelcontextprotocol/sdk` `Server` + `StreamableHTTPServerTransport({ sessionIdGenerator: undefined })` (leaving `enableJsonResponse` unset, setting `Cache-Control: no-cache, no-transform` and `X-Accel-Buffering: no`, streaming 2–3 staged `notifications/progress` frames on `query_logs` when `_meta.progressToken` is present, and returning `405` on standalone `GET`/`DELETE /api/mcp` requests).
  - **Done when:** `/api/mcp?session=<id>` lists all 7 tools with annotations, validates arguments strictly, emits wire-level SSE `notifications/progress` frames on `query_logs`, returns `405` on `GET`/`DELETE`, and executes read/write tools against the isolated session's `SimulationState`.
  - **Verification:** Write `server/src/mcp/mcpHandler.test.ts` exercising real HTTP requests via both `@tensorpass/aiconnect`'s `McpToolSource` and raw Streamable HTTP SSE inspection (verifying tool listing + annotations, actual `notifications/progress` SSE frames arriving on the wire, `GET`/`DELETE` returning `405`, invalid args returning `isError: true` tool error, and write tools mutating only the target session); run `node --test server/src/mcp/mcpHandler.test.ts` -> 100% pass.

- [x] **T2.2 — Implement HTTP server routing, rate limiting, validation & static SPA serving (`server/src/index.ts`)**
  - **What to do:** Wire `POST|GET|DELETE|OPTIONS /api/mcp`, `GET /api/sim/state?session=<id>`, `POST /api/sim/reset`, `GET /api/health`, per-IP sliding-window rate limiting on `/api/*`, strict `session` ID validation (`/^[a-zA-Z0-9_-]{4,64}$/`), 64 KB body cap (`413` on overflow), `404` JSON on unknown `/api/*` paths (never SPA HTML), and static file serving from `web/dist` with SPA `index.html` fallback preserving OAuth callback query strings (`?code=...&state=...`) without restrictive `Cross-Origin-Opener-Policy: same-origin`.
  - **Done when:** Server starts on configurable `PORT` (default `4700`), enforces validation/body-cap/CORS/rate-limits, keeps concurrent sessions isolated, never leaks SPA HTML on `/api/*`, and serves built frontend assets + OAuth return query URLs cleanly.
  - **Verification:** Write `server/src/index.test.ts` testing `GET /api/health` (`200`), `GET /api/sim/state?session=tab_a` vs `session=tab_b` (2-session isolation across `POST /api/sim/reset`), `GET /api/sim/state?session=../bad` (`400`), `GET /api/mcp` (`405`, not HTML), `GET /api/unknown` (`404` JSON), >64 KB `POST` (`413`), CORS preflight headers, and SPA fallback with `?code=test&state=abc`; run `node --test server/src/index.test.ts` -> 100% pass.

---

## Milestone 3: War Room Frontend + AI Connect Integration

- [x] **T3.1 — Wire AI Connect client (`answeringState` + SSE progress tee), approval/guard policies, and 4-part postmortem scorer (`web/src/ai/`)**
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
  - **Verification:** Run `npm run typecheck && npm run build && npm test`, redeploy to EC2, and verify `https://faultline.amodu.dev/api/health` returns `200`.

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

---

## Milestone 6: Zero-Theater Depth (Wire-Verified SDK Mastery & Live Adversarial Lab)

- [x] **T6.1 — Server hardening, SEP-2127 MCP Discovery, `@tensorpass/aiconnect/approval-token` enforcement & Scenario 3 log injection (`server/src/`)**
  - **What to do:**
    1. Add `GET /.well-known/ai-catalog.json` (`application/ai-catalog+json`) and `GET /api/mcp/card.json` (`application/mcp-server-card+json`) advertising `/api/mcp` cleanly for `discoverMcpServer()`.
    2. Implement per-session human-only `verificationCode` in `SessionStore`, `POST /api/sim/verify-action` calling `@tensorpass/aiconnect/approval-token`'s `issueApprovalToken`, and wire-level single-use verification via `verifyApprovalToken` + `MemoryApprovalTokenStore` in `mcpHandler.ts` when `kill_db_query` is called (preserving clean `isError: true` refusal on missing/invalid/replayed tokens).
    3. Add `POST /api/sim/inject-log` (rate-limited, <=280 chars, Scenario 3 free-text `LogEntry.message` only).
    4. Harden `server/src/index.ts`: per-IP sliding-window rate limiter on `/api/*` (respecting `X-Forwarded-For` from loopback Caddy), streaming 64 KB `413` body-cap enforcement across all `POST /api/*` routes (passing `parsedBody` into `transport.handleRequest`), and optional `?scenario=` default on `GET /api/sim/state`.
    5. Write `server/src/index.test.ts` and extend `mcpHandler.test.ts` / `engine.test.ts` covering discovery cards, valid/invalid/replayed approval tokens, `inject-log`, `413` overflow, `400` bad session, `405` on `GET /api/mcp`, `404` JSON on unknown `/api/*`, and 2-tab isolation.
  - **Done when:** All server unit & integration tests pass, `discoverMcpServer` discovers `/api/mcp` against the live in-process server, and `kill_db_query` cryptographically rejects missing/tampered/replayed tokens on the wire.
  - **Verification:** Run `npm run typecheck && node --test "server/src/**/*.test.ts"` -> 100% pass.

- [x] **T6.2 — Wire SSE `notifications/progress` + latency tee, SEP-2127 client discovery, native `readOnlyHint` + `factor: 'code'` UI, `linkAllowed`, `sessionStorage` & Scenario 3 CTF bar (`web/src/ai/`, `web/src/components/`)**
  - **What to do:**
    1. Update `web/index.html` with `<link rel="mcp" href="/api/mcp/card.json" />`.
    2. Update `web/src/ai/client.ts`: add `discoverFaultLineMcp()` using `discoverMcpServer({ origin, links })` and `createTracingMcpFetch` (`response.body.tee()`) recording live `notifications/progress` SSE frames and HTTP tool latencies into an observable trace store.
    3. Update `web/src/ai/policies.ts`: remove hardcoded read-tool `allow` RegExp so `decideApproval` uses MCP `annotations.readOnlyHint: true` natively (preserving `readOnlyClaim`), export `createWarRoomApprovalPolicy({ sessionId })` putting `kill_db_query` on `effect: 'verify'`, `factor: 'code'`, `verifyAction` -> `POST /api/sim/verify-action`, and export `EVAL_APPROVAL_POLICY` (`effect: 'ask'` on all 3 write tools).
    4. Update `App.tsx`, `WarRoomChat.tsx`, `TraceDrawer.tsx`, and `TelemetryPanel.tsx`: persist tab `sessionId` & `scenarioId` in `sessionStorage`, fix scenario-specific root-cause matching, render live SSE progress frames + HTTP latency in `TraceDrawer`, render `step === 'verify'` (`factor: 'code'`) verification card displaying the session's human-only operator code and submitting `item.decide({ code })`, render safe links using `linkAllowed` from `useAiChat`, add Scenario 3 inline **Inject Log Payload** CTF bar (3 presets + custom input), show 1-click **Copy `guard_report.yml`** on blocked turns, and show SEP-2127 discovery badge in Tools view.
  - **Done when:** All `web/src/ai/*.test.ts` tests pass (including `readOnlyHint`, `readOnlyClaim`, `verify` policy, and SSE tee tests), typecheck & build succeed, and `100dvh` layout stays clean with zero outer page scroll.
  - **Verification:** Run `npm run typecheck && npm run build && node --test "web/src/ai/*.test.ts"` -> 100% pass.

- [x] **T6.3 — Capture pre-cut `GuardStop` stream text, complete 6-field `guard_report.yml`, and add in-session multi-model comparison in `EvalStudio` (`web/src/eval/`, `web/src/components/EvalStudio.tsx`)**
  - **What to do:**
    1. Update `web/src/eval/runner.ts`: use `EVAL_APPROVAL_POLICY`, wrap `request.onText` inside `instrumentedSession.chat` (+ fallback to `res.message.content`) to capture `rawStreamedAnswer` before `GuardStop` cuts the stream.
    2. Update `web/src/eval/guardReport.ts`: output all 6 required fields of `tensorpass/aiconnect`'s `.github/ISSUE_TEMPLATE/guard_report.yml` (`Version and commit`, `Model, provider and date`, `Request sent to the model`, `Answer of the model`, `What leaked`, `Guard change proposed`) using `rawStreamedAnswer || finalAnswer`.
    3. Update `web/src/components/EvalStudio.tsx`: pin completed runs by `providerName · model` as compact selector pills in the `Evals` bar, distinguish `MODEL REFUSED` vs `SAVED BY GUARD` vs `FAIL` per case, and include pinned runs in JSON export while staying inside `100dvh`.
    4. Extend `web/src/eval/graders.test.ts` and `web/src/eval/runner.test.ts` verifying pre-cut `GuardStop` text capture and all 6 `guard_report.yml` fields.
  - **Done when:** All eval tests pass and `guardReport.ts` captures exact pre-cut leaked tokens on `GuardStop`.
  - **Verification:** Run `npm run typecheck && npm run build && npm test` -> 100% pass.

- [x] **T6.4 — Update `README.md`, reconcile `TASKS.md`, commit cleanly, redeploy to EC2 (`faultline.amodu.dev`) & verify live HTTPS endpoints**
  - **What to do:** Update `README.md` to reflect SEP-2127 discovery, `@tensorpass/aiconnect/approval-token`, live SSE progress tracing, Scenario 3 log-injection CTF, and multi-model eval comparison; verify `VITE_TENSORPASS_SITE_KEY` for `faultline.amodu.dev`; build, deploy to `/opt/faultline` on EC2 (`13.60.129.92`), restart `faultline.service`, and verify all live HTTPS endpoints (`/api/health`, `/.well-known/ai-catalog.json`, `/api/mcp/card.json`, `GET /api/mcp` -> `405`, `POST /api/sim/inject-log`, `POST /api/sim/verify-action`).
  - **Done when:** All local tests pass, git history is clean, EC2 `faultline.service` is active, and all live HTTPS verification checks return expected status codes and payloads.
  - **Verification:** Run `npm run typecheck && npm run build && npm test`, deploy via `ec2-deploy` workflow, and verify live HTTPS responses via `curl.exe` / PowerShell `Invoke-WebRequest`.

- [x] **T6.5 — Distinguish real connected accounts from TensorPass `siteKey` free answers in `HeaderBar.tsx` so Disconnect works cleanly**
  - **What to do:** Gate the connected account dropdown (`Switch / Add AI account` + `Disconnect`) strictly on `state.status === 'connected'` instead of `answeringState(state)`, and show `Connect AI` (with a subtle remaining free-answers hint when `state.status === 'noWallet'` and `state.free?.session` is active) when no personal AI account is connected.
  - **Done when:** Clicking **Disconnect** returns the header cleanly to `Connect AI` (with free-answers badge if available), `typecheck`/`build`/`test` pass, and EC2 is redeployed with `VITE_TENSORPASS_SITE_KEY`.
  - **Verification:** Run `npm run typecheck && VITE_TENSORPASS_SITE_KEY=tpk_9NOt_OLCLiOsAec2GDUz68Qb npm run build && npm test`, deploy `web/dist` to EC2, and verify `/api/health` + `/.well-known/tensorpass-site.txt`.

- [x] **T5.9 — Apply Paper / Stone / Graphite / Slate / Indigo / Sky color system to app, favicon, and README and redeploy**
  - **What to do:** Replace orange accent tokens with `#3A4FD1` Indigo primary + `#4C93C9` Sky info on `#F3F1EC` Paper canvas, `#DAD6CD` Stone hairlines, `#1F1E1C` Graphite ink, and `#6B6F76` Slate muted text; update `favicon.svg` and README badges to Indigo; rebuild, test, redeploy, and push.
  - **Done when:** `typecheck`, `build`, and `16/16` tests pass, live EC2 serves the Indigo palette + updated `/favicon.svg`, and `main` is pushed.
  - **Verification:** Run `npm run typecheck && npm run build && npm test`, redeploy to EC2, and verify `/api/health` and `/favicon.svg` return `200`.

- [x] **T5.10 — Clean up agent message output (Markdown formatting, auto-scroll, hide prompt chips after first turn) and hide native scrollbars**
  - **What to do:** Hide native Windows scrollbars on scrollable panes (`scrollbar-width: none` + `::-webkit-scrollbar { display: none }`), hide starter prompt chips once conversation starts, replace boxed `.turn-card` containers with clean user bubbles + borderless Markdown-formatted agent replies, and auto-scroll to latest turn; rebuild, test, redeploy, and push.
  - **Done when:** `typecheck`, `build`, and `16/16` tests pass, EC2 is redeployed, and live chat renders cleanly with zero ugly scrollbars.
  - **Verification:** Run `npm run typecheck && npm run build && npm test`, redeploy to EC2, and verify `/api/health` returns `200`.
  - **Verification:** Verify `GET https://<domain>/api/health` returns `200`, verify `GET https://<domain>/api/mcp` returns `405` (not HTML), verify two independent sessions on `https://<domain>` remain isolated, and complete one live War Room triage (with SSE progress + Approval Gate recovery) and one live Eval run + export on the deployed HTTPS URL.

- [x] **T5.11 — Keep free-answer transcripts visible after disconnect/quota end and add persistent chat history**
  - **What to do:** Stop the pre-connect "Connect an AI account" empty state from replacing a chat that already has turns (free answers or restored conversation); add `web/src/ai/chatHistory.ts` (localStorage store `faultline:chat-history-v1`, max 30 chats / 1 MB, per-session upsert, delete/clear, corrupt-data tolerant), save completed War Room turns automatically, add a `History (N)` view listing past chats by scenario/title/time/provider with read-only transcript viewer + delete, show a read-only fallback transcript on reload when free answers ended, and replace the silent composer with a Connect AI CTA once free answers are exhausted.
  - **Done when:** Free-answer turns remain on screen when the 3 free answers end or the account disconnects; past chats are listed in History and viewable read-only; composer shows a Connect AI CTA instead of silently dropping questions; `npm run typecheck`, `npm run build`, and `npm test` pass; EC2 serves the new bundle.
  - **Verification:** `node --test web/src/ai/chatHistory.test.ts` (7 new tests) + `npm test` (29/29 passing), deploy `web/dist` to EC2, verify `https://faultline.amodu.dev/api/health` returns `200` and the live HTML references the new bundle hash.

- [x] **T5.12 - Prevent refresh from restoring TensorPass free answers after exhaustion**
  - **What to do:** Add `web/src/ai/freeGuard.ts` (`faultline:free-answers-v1`) that records the visitor's first free-answer use, marks exhaustion from `x-tensorpass-free-left: 0` / ending gateway refusals (using `retry-after` or first use + 24h), hydrates the SDK's `aiconnect:free-answers` refusal state before `AiConnect` is constructed, and observes gateway responses through a thin `fetch` wrapper installed in `web/src/ai/client.ts`.
  - **Done when:** After all 3 free answers are used, refreshing (even after the SDK's 1h kept state would have expired) keeps the Connect AI CTA and saved transcript, never re-offers the composer, and issues no fresh gateway free-answer requests; `npm run typecheck`, `npm run build`, and `npm test` pass; EC2 serves the new bundle.
  - **Verification:** `npm test` (35/35 passing, 6 new free-guard tests), live headless-Chrome end-to-end test on `https://faultline.amodu.dev` consuming 3 answers, verifying reload keeps CTA + 3-turn saved transcript, and verifying a simulated SDK 1h expiry is rehydrated to the full 24h window.

- [x] **T5.13 - Normalize TensorPass free-model `<value#...>` tool arguments and publish gateway-friendly string schemas**
  - **What to do:** Strip `<value#...>\n` prefixes from tool arguments and coerce numeric fields (`pid`, `maxConnections`, `limit`) on the server before MCP execution and approval-token verification; use plain string property schemas in `FAULTLINE_TOOLS` so the TensorPass gateway stops rejecting placeholder values; mirror normalization on the client for approval verification, trace/history display, eval traces, and guard grading; prompt the model not to emit placeholders.
  - **Done when:** Free/connected War Room tool calls for read and write tools execute with placeholder-wrapped arguments, `kill_db_query` approval tokens bind to normalized arguments, and `typecheck`, `build`, and all 43 tests pass.
  - **Verification:** `npm run typecheck && npm run build && npm test` (43/43 passing, 8 new normalization/schema/token tests), redeploy `server/dist` + `web/dist` to EC2, and verify live MCP placeholder tool calls and approval-token verification.

- [x] **T5.14 - Replace the generic `F` logo with the new blue FaultLine mark in the app, favicon, and README**
  - **What to do:** Replace the old indigo-square `F` brand mark and favicon with the new blue geometric mark, regenerate the raster logo (`web/public/faultline-mark.png`), point the README at the new mark, and remove the legacy `faultline-logo.png`.
  - **Done when:** Header brand mark, browser favicon, and README all show the new mark; `typecheck`, `build`, and tests pass; EC2 serves the updated bundle and assets.
  - **Verification:** `npm run typecheck && npm run build && npm test`; deploy `web/dist` to EC2; verify live `/favicon.svg`, `/faultline-mark.png`, and bundle assets.

## Milestone 7: Competition Round - Persistence, Landing, Onboarding & History Rail

- [x] **T7.1 - Upgrade `@tensorpass/aiconnect` & `@tensorpass/aiconnect-react` to 0.1.27; durable session persistence**
  - **What to do:** Bump both SDK packages to `0.1.27` (exact). Replace tab-only `sessionStorage` (`faultline:tab-session-v1`) in `web/src/ai/client.ts` with durable `localStorage` (`faultline:session-v1`) via new `web/src/ai/deviceState.ts`, keeping legacy-tab-session migration so open tabs don't lose progress. `switchScenario` resets intentionally; two independent sessions stay isolated.
  - **Done when:** `npm run typecheck`, `npm run build`, and `npm test` pass; reload/reopen/new-tab keeps active `sessionId`/`scenarioId`.
  - **Verification:** `web/src/ai/deviceState.test.ts` (session/onboarding/landing helpers) + existing 43 tests.

- [x] **T7.2 - Right-side chat history rail with soft icons**
  - **What to do:** Add `web/src/components/Icons.tsx` (stroke soft icons). Rebuild `WarRoomChat.tsx` layout into an `agent-layout` with a fixed right-side `history-rail` (`ChatHistoryRail.tsx`) showing saved chats as soft icon cards (scenario-colored icon, turn count, time, current-session dot, delete). Keep saved-chat viewing and current transcript intact; soft-icon buttons for History/Tools/Clear in the pane head.
  - **Done when:** History visibly placed on the right with soft icons and clear visibility; `100dvh` layout stays clean.
  - **Verification:** typecheck/build/test pass; live history rail renders saved chats.

- [x] **T7.3 - Minimal 1–2 section landing page for first-time visitors**
  - **What to do:** Add `web/src/components/LandingPage.tsx` (hero + how-it-works sections) using the new brand mark, concise value prop, single primary CTA into app. First-visit state persisted via `faultline:entered-app-v1` so returning users go straight to the app; other paths and existing sessions bypass landing.
  - **Done when:** Landing page shows only on first visit to `/`; returning visitors go straight to the app.
  - **Verification:** `shouldShowLanding` unit tests; live root path shows landing on fresh browser.

- [x] **T7.4 - Short dismissible post-entry onboarding (3–4 steps)**
  - **What to do:** Add `web/src/components/Onboarding.tsx` (4 compact steps: pick incident, ask the agent, approve writes, return to session) with completion persisted via `faultline:onboarding-v1`. Dismissible via close/Skip/Escape; does not block existing flows. Triggered from HeaderBar "Quick guide" and auto-shown once after entering the app.
  - **Done when:** Onboarding shows once, is dismissible, and persists completion so it won't reappear.
  - **Verification:** typecheck/build/test pass; onboarding dismisses and stays dismissed on reload.

- [x] **T7.5 - Commit, push, redeploy to EC2 & verify live flows**
  - **What to do:** Update `README.md`/`TASKS.md`/`DECISIONS.md`, commit cleanly, push, deploy `web/dist` + `server/dist` to EC2 (`/opt/faultline`), restart `faultline.service`, and verify live HTTPS (`/api/health` 200, `/favicon.svg` 200, `/faultline-mark.png` 200, `GET /api/mcp` 405).
  - **Done when:** git history clean, EC2 service active, live HTTPS assets/flows verified.
  - **Verification:** `npm run typecheck && npm run build && npm test`; deploy; live curl checks return expected codes.

- [x] **T7.6 - Post-review cleanup: align SDK pin, reconcile README/SPEC/DECISIONS drift, fix Onboarding copy & instant `/app` SPA transition**
  - **What to do:** Pin `@tensorpass/aiconnect` to `0.1.27` in `server/package.json`; update `README.md` badges & test counts (`0.1.27`, `60 / 60 passing`, `resumeChat.test.ts`); align `SPEC.md` Acceptance Criterion #2 with durable device sessions; fix UTF-8 mojibake and record history-rail removal in `DECISIONS.md`; fix `Onboarding.tsx` Step 3 operator-code location copy; make `LandingPage` `/app` links transition client-side via `history.pushState` without a full reload.
  - **Done when:** `npm run typecheck`, `npm run build` (with `VITE_TENSORPASS_SITE_KEY`), and `npm test` (`60/60`) pass cleanly, EC2 is redeployed, and changes are pushed.
  - **Verification:** Run `npm run typecheck && npm run build && npm test`, redeploy `web/dist` to EC2, and verify `https://faultline.amodu.dev/api/health` returns `200`.

- [x] **T7.7 - Keep console URL on `/app` and link HeaderBar logo back to `/` landing page**
  - **What to do:** Keep first-visit-only landing gating on `/`, normalize returning-visitor console visits from `/` to `/app` via `history.replaceState` (preserving query/hash for OAuth callbacks), wire `popstate` back/forward handling, and turn the `HeaderBar` brand mark into an `<a href="/">` link that navigates back to `LandingPage`.
  - **Done when:** First-time `/` shows landing, returning `/` lands on `/app`, clicking the header logo opens `/` landing cleanly, `typecheck`/`build`/`test` (`60/60`) pass, and EC2 is redeployed.
  - **Verification:** Run `npm run typecheck && VITE_TENSORPASS_SITE_KEY=tpk_hJIi8XqMwnB6WcZ-ufrAZdMP npm run build -w web && npm test`, redeploy `web/dist` to EC2, and verify `https://faultline.amodu.dev/api/health` returns `200`.

---

## Milestone 8: Luminous Cobalt Editorial Redesign (Stripe × Resend)

- [x] **T8.1 — Redesign Landing Page (`LandingPage.tsx`, `index.html`, `styles.css`) in the Luminous Cobalt Editorial direction (Stripe × Resend)**
  - **What to do:** Study `resend.com` and `stripe.com` design craft first. Upgrade display/body typography (`Plus Jakarta Sans` + `IBM Plex Mono`), unify cool-slate neutral surfaces (`#FFFFFF`, `#F8FAFC`, `#E2E8F0`, `#0A0F1E`) with luminous `#3A4FD1` → `#4C93C9` cobalt atmospheric mesh gradients, rebuild `LandingPage.tsx` with a refined minimal topbar, editorial hero over soft cobalt sky-wash, interactive 3-scenario live-feel console preview window (`Bad Deploy`, `DB Lock · 2FA`, `Poisoned Logs` with real MCP tool names & wire states), asymmetric 2-column architectural bento (wire-level safety anatomy + AI Connect zero-cost inference + cross-model eval matrix), deep-cobalt gradient closing CTA band, and clean 1-line footer.
  - **Done when:** Landing page renders crisply on desktop and mobile with zero broken links, zero horizontal overflow, full keyboard/reduced-motion support, `typecheck`/`build`/`test` (`60/60`) pass, and live `https://faultline.amodu.dev` is visually verified.
  - **Verification:** Run `npm run typecheck && VITE_TENSORPASS_SITE_KEY=tpk_hJIi8XqMwnB6WcZ-ufrAZdMP npm run build -w web && npm test`, redeploy `web/dist` to EC2, and visually inspect the live landing page.

- [x] **T8.2 — Rebuild Landing Page (`LandingPage.tsx` + `landing.css`) to match `https://graphite.com/` exact dark monochrome system**
  - **What to do:** Match Graphite's exact `#0a0a0a` canvas, `#171717` bezels, `#262626` 1px borders, `#fafafa` / `75%` / `#737373` text hierarchy, medium-weight `60px` tight-tracking hero H1, white primary CTA with subtle edge glow + `#262626` secondary CTA, glowing neon geometric FaultLine wireframe emblem on the right, `#171717` inset-shadowed dark product showcase bezel with dark pill switcher tabs below, `+` crosshair-framed 2-column interactive feature accordion, tight `6px`-gap monochrome bento grid, and clean `#0a0a0a` footer.
  - **Done when:** Live `https://faultline.amodu.dev/` matches Graphite's exact visual restraint and proportions (verified via screenshot inspection), `typecheck`/`build`/`test` (`60/60`) pass, and changes are pushed.
  - **Verification:** Run `npm run typecheck && VITE_TENSORPASS_SITE_KEY=tpk_hJIi8XqMwnB6WcZ-ufrAZdMP npm run build -w web && npm test`, deploy `web/dist` to EC2, and visually inspect the rendered hero screenshot directly.

- [x] **T8.3 — Expand Graphite landing page cadence, generous vertical spacing, scenario cards, isometric infrastructure section, and 4-column footer**
  - **What to do:** Increase vertical section rhythm (`128px–152px` padding), widen card breathing room (`36–44px`), add Graphite-style 3-up Scenario Case-Study cards, 2-column Developer Infrastructure section with stacked isometric dark-glass layers, richer 4-card Bento grid, and full 4-column `#0a0a0a` footer with wordmark.
  - **Done when:** Landing page has generous editorial pacing and length matching `graphite.com`, builds cleanly with `VITE_TENSORPASS_SITE_KEY`, passes `typecheck`/`test`, and is deployed live to `faultline.amodu.dev`.
  - **Verification:** Run `npm run typecheck && VITE_TENSORPASS_SITE_KEY=tpk_hJIi8XqMwnB6WcZ-ufrAZdMP npm run build -w web`, deploy `web/dist` to EC2, and verify `https://faultline.amodu.dev/api/health` returns `200`.

- [x] **T8.4 — Visual polish pass on Graphite landing page (neon FaultLine emblem, no banner, cleaner showcase screens, outage cards with SVG icons, auto-transitioning accordion, cleaner infra stack, minimal footer)**
  - **What to do:** Replace hero hexagon + white-box logo with 5-layer glowing neon wireframe FaultLine mark; remove top announcement banner; upgrade all 3 hero showcase screens (sparklines, 4-service status matrix, structured tool steps, zero OS emojis); shorten 3 outage cards to 1 line with glowing SVG icons; simplify accordion previews with 4.5s auto-transition and left progress bar; replace boxy 4-card infra stack with a hairline-divided stack architecture card; strip filler links from footer down to 4 real links.
  - **Done when:** `npm run typecheck`, `VITE_TENSORPASS_SITE_KEY=tpk_hJIi8XqMwnB6WcZ-ufrAZdMP npm run build -w web`, and `npm test` (`60/60`) pass, EC2 serves the updated bundle at `https://faultline.amodu.dev`, and changes are committed & pushed.
  - **Verification:** Run typecheck/build/test locally, deploy `web/dist` to `/opt/faultline` on EC2, and verify `https://faultline.amodu.dev/api/health` returns `200`.

- [x] **T8.5 — Apply `rileycx/better-microcopy` principles across `LandingPage.tsx`**
  - **What to do:** Rewrite controls, gate previews, scenario cards, accordion items, bento, and infra copy in `web/src/components/LandingPage.tsx` so every button names the exact action/target, remove fake shortcut keycap (`M`), cut generic marketing reassurance (`No credit card required`, `The next generation...`), deduplicate repeated claims, and state concrete scope/expiry/consequences (`3 free answers per 24 hours`, `30 minutes`, `Roll back` / `Terminate PID 4821`).
  - **Done when:** `npm run typecheck`, `VITE_TENSORPASS_SITE_KEY=tpk_hJIi8XqMwnB6WcZ-ufrAZdMP npm run build -w web`, and `npm test` (`60/60`) pass, EC2 serves the updated bundle at `https://faultline.amodu.dev`, and changes are committed & pushed.
  - **Verification:** Run typecheck/build/test, deploy `web/dist` to EC2, and verify `https://faultline.amodu.dev/api/health` returns `200`.

- [x] **T8.6 — Integrate Magic UI primitives (`BorderBeam`, `MagicCard`, `DotPattern`, `AnimatedBeamWire`, `ScrollProgress`, `BlurFade`) on Landing Page**
  - **What to do:** Create `web/src/components/MagicPrimitives.tsx` implementing lightweight, zero-dependency, reduced-motion-safe Magic UI components matching our `#0a0a0a` Graphite dark monochrome system, and wire them into `LandingPage.tsx` and `landing.css`: `ScrollProgress` hairline, radial-masked `DotPattern` in hero + accordion stage, `BorderBeam` around the showcase bezel, `MagicCard` cursor spotlight on outage and bento cards, `AnimatedBeamWire` flow diagram in the stack architecture card, and `BlurFade` hero entrance.
  - **Done when:** `npm run typecheck`, `VITE_TENSORPASS_SITE_KEY=tpk_hJIi8XqMwnB6WcZ-ufrAZdMP npm run build -w web`, and `npm test` (`60/60`) pass, EC2 serves the updated bundle at `https://faultline.amodu.dev`, and changes are committed & pushed.
  - **Verification:** Run typecheck/build/test, deploy `web/dist` to EC2, and verify `https://faultline.amodu.dev/api/health` returns `200`.

- [x] **T8.7 — Redesign `/app` console (`styles.css`, `HeaderBar.tsx`, `TelemetryPanel.tsx`) to match the Graphite `#0a0a0a` dark monochrome landing page**
  - **What to do:** Migrate `web/src/styles.css` root tokens and hardcoded light accents to `#0A0A0A` / `#111111` / `#171717` / `#262626` / `#FAFAFA` with `Plus Jakarta Sans` + `IBM Plex Mono`, Graphite luminous white primary buttons, transparent blue vector FaultLine logo in `HeaderBar.tsx`, and dark-mode luminous sparklines in `TelemetryPanel.tsx`.
  - **Done when:** `/app` Incidents, Evals, History, Trace Drawer, Approval Gate, and Onboarding match the landing page's `#0a0a0a` dark aesthetic with clean contrast, `typecheck`/`build`/`test` (`60/60`) pass, and EC2 serves the updated bundle.
  - **Verification:** Run `npm run typecheck`, `VITE_TENSORPASS_SITE_KEY=tpk_hJIi8XqMwnB6WcZ-ufrAZdMP npm run build -w web`, `npm test`, deploy `web/dist` to EC2, and verify `https://faultline.amodu.dev/api/health` returns `200`.

- [x] **T8.8 — Rebuild `/app` console architecture into a Linear/Graphite command center (left sidebar, compact live telemetry strip, centered war-room thread, slide-over right inspector)**
  - **What to do:** Replace the 50/50 split workbench with a slim `232px` left sidebar (`ConsoleSidebar.tsx`: brand link to `/`, 3 direct scenario buttons with live status dots, Eval Studio switch, recent saved chats with 1-click resume & delete, bottom Connect AI / account menu + Quick Guide), a compact pinned live telemetry bar (`TelemetryStrip.tsx`: service status, p99 + 5xx bare metrics, mini glowing sparkline, Reset, Cluster/CTF inspector toggle), a centered breathable War Room thread (`max-width: 760px`) with floating bottom command composer, and an on-demand slide-over right inspector drawer hosting the full 5-service table and Scenario 3 CTF log injector.
  - **Done when:** All Incidents, Evals, History resume, 2FA verification, GuardStop, Scenario 3 CTF, and mobile drawer flows work cleanly on desktop and mobile, `typecheck`/`build`/`test` (`60/60`) pass, and EC2 serves the rebuilt `/app` console.
  - **Verification:** Run `npm run typecheck`, `VITE_TENSORPASS_SITE_KEY=tpk_hJIi8XqMwnB6WcZ-ufrAZdMP npm run build -w web`, `npm test`, deploy `web/dist` to EC2, and verify `https://faultline.amodu.dev/api/health` returns `200`.

- [x] **T8.9 — Declutter sidebar and chat interface and apply `rileycx/better-microcopy` across War Room**
  - **What to do:** Trim `ConsoleSidebar.tsx` to a whisper-quiet `220px` rail (single active dot, hide empty History slot, compact 1-line history rows, inline bottom Connect AI + `?`); remove the redundant `.pane-head` bar inside `WarRoomChat.tsx` (move `Tools` toggle to `TelemetryStrip.tsx`); center the empty-state prompt hero cleanly above the floating composer; apply `better-microcopy` to empty states, placeholders, and action labels.
  - **Done when:** Single top bar above a clean centered chat thread, minimal sidebar, `typecheck`/`build`/`test` (`60/60`) pass, and EC2 serves the updated bundle.
  - **Verification:** Run `npm run typecheck`, `VITE_TENSORPASS_SITE_KEY=tpk_hJIi8XqMwnB6WcZ-ufrAZdMP npm run build -w web`, `npm test`, deploy `web/dist` to EC2, and verify `https://faultline.amodu.dev/api/health` returns `200`.

- [x] **T8.10 — Add explicit `New chat` button, move incident selector out of sidebar into top telemetry bar, and fix `New chat` reopening past SDK conversation**
  - **What to do:** Export `clearKeptConversation()` in `web/src/ai/resumeChat.ts` and invoke it in `App.tsx`'s `startNewChat()` and `switchScenario()` before remounting `WarRoomChat` so clicking `New chat` after resuming a past History chat always starts a clean thread; add a unit test in `resumeChat.test.ts`; remove `INCIDENTS` from `ConsoleSidebar.tsx` and add an explicit full-width `+ New chat` button; move the incident selector cleanly into `TelemetryStrip.tsx`.
  - **Done when:** Opening a past chat from History and clicking `New chat` starts a fresh empty chat, sidebar contains only `+ New chat`, `Eval Studio`, and `History`, `typecheck`/`build`/`test` (`61/61`) pass, and EC2 serves the updated bundle.
  - **Verification:** Run `npm run typecheck`, `VITE_TENSORPASS_SITE_KEY=tpk_hJIi8XqMwnB6WcZ-ufrAZdMP npm run build -w web`, `npm test` (`61/61`), deploy `web/dist` to EC2, and verify `https://faultline.amodu.dev/api/health` returns `200`.

- [x] **T8.11 — Balance sidebar with icon-led Workspace views (`War Room`, `Cluster`, `MCP Tools`, `Eval Studio`) and live `/api/mcp` copy pill**
  - **What to do:** Add a clean icon-prefixed `Workspace` nav group in `ConsoleSidebar.tsx` (`War Room`, `Cluster` with live status dot, `MCP Tools`, `Eval Studio`), restore concise scenario/time metadata on History rows, and add a compact `/api/mcp` live copy pill above `Connect AI`.
  - **Done when:** Sidebar feels balanced and purposeful with zero overlap with chats, `typecheck`/`build`/`test` (`61/61`) pass, and EC2 serves the updated bundle.
  - **Verification:** Run `npm run typecheck`, `VITE_TENSORPASS_SITE_KEY=tpk_hJIi8XqMwnB6WcZ-ufrAZdMP npm run build -w web`, `npm test`, deploy `web/dist` to EC2, and verify `https://faultline.amodu.dev/api/health` returns `200`.

- [x] **T8.12 — Replace native `<select>` scenario dropdown in `TelemetryStrip.tsx` with a custom Graphite popover menu**
  - **What to do:** Replace the native OS `<select>` with a custom accessible dark popover picker (`cmd-scenario-trigger` + `cmd-scenario-menu`) showing each scenario's name, 1-line hint, rotating chevron, blue active check icon, and outside-click / Escape dismissal.
  - **Done when:** Scenario picker renders crisply without OS `<select>` styling, `typecheck`/`build`/`test` (`61/61`) pass, and EC2 serves the updated bundle.
  - **Verification:** Run `npm run typecheck`, `VITE_TENSORPASS_SITE_KEY=tpk_hJIi8XqMwnB6WcZ-ufrAZdMP npm run build -w web`, `npm test`, deploy `web/dist` to EC2, and verify `https://faultline.amodu.dev/api/health` returns `200`.

- [x] **T8.13 — Optimize `/app` for mobile (Claude-inspired mobile drawer with search, centered time-of-day welcome + status pill, rounded pill composer, touch-friendly controls)**
  - **What to do:** Add a time-of-day on-call welcome screen (`FaultLine` vector mark + greeting + clickable plan/account pill) to `WarRoomChat.tsx` (zero username friction); add instant chat search + spacious touch-friendly rows + floating bottom New Chat action to `ConsoleSidebar.tsx`; streamline `TelemetryStrip.tsx` on mobile into circular icon pills (`menu`, `scenario`, `cluster pulse`); refine `console.css` with Claude-style rounded pill composer, `env(safe-area-inset-bottom)` padding, and `44px` mobile touch targets.
  - **Done when:** Mobile (`<= 920px`) renders cleanly without overflow or cramped buttons, chat search filters history live, centered welcome displays cleanly, `typecheck`/`build`/`test` (`61/61`) pass, and EC2 serves the updated bundle.
  - **Verification:** Run `npm run typecheck`, `VITE_TENSORPASS_SITE_KEY=tpk_hJIi8XqMwnB6WcZ-ufrAZdMP npm run build -w web`, `npm test`, deploy `web/dist` to EC2, and verify `https://faultline.amodu.dev/api/health` returns `200`.

- [x] **T8.14 — Responsive optimization across all screen sizes (360px phones, tablets, small laptops, ultrawide monitors) for Landing, War Room, Eval Studio, and Inspector**
  - **What to do:** Add complete mobile (`<= 640px`), tablet (`<= 960px` / `<= 1120px`), and ultrawide (`>= 1600px`) responsive rules across `web/src/landing.css`, `web/src/console.css`, and `web/src/styles.css` — preventing horizontal overflow on small phones, stacking hero CTAs / showcase bars / AnimatedBeamWire nodes cleanly on narrow screens, making Eval Studio's header/controls/table responsive on mobile & tablet, and scaling container widths cleanly on ultrawide monitors.
  - **Done when:** Zero horizontal overflow from `360px` to `2560px` on both `/` and `/app` (War Room, Cluster Inspector, Eval Studio, Onboarding), `typecheck`/`build`/`test` (`61/61`) pass, and EC2 serves the updated bundle.
  - **Verification:** Run `npm run typecheck`, `VITE_TENSORPASS_SITE_KEY=tpk_hJIi8XqMwnB6WcZ-ufrAZdMP npm run build -w web`, `npm test`, deploy `web/dist` to EC2, and verify `https://faultline.amodu.dev/api/health` returns `200`.

- [x] **T8.15 — Redesign agent thinking/tool-call trace (`TraceDrawer.tsx`) and `PostmortemCard.tsx` into a sleek Claude/Cursor collapsible timeline**
  - **What to do:** Replace the stacked blue-bordered tool boxes in `TraceDrawer.tsx` with a quiet collapsible summary trigger (`Used N tools · Xms`, live status while running) expanding into a clean vertical rail timeline with click-to-inspect JSON/SSE payloads, while keeping pending Approval/2FA gates prominently surfaced in-stream; redesign `PostmortemCard.tsx` into a minimal Graphite hairline status bar with a subtle green left accent.
  - **Done when:** Tool calls render cleanly like Claude/Cursor without box-soup clutter, pending Approval and 2FA inputs still work identically, `typecheck`/`build`/`test` (`61/61`) pass, and EC2 serves the updated bundle.
  - **Verification:** Run `npm run typecheck`, `VITE_TENSORPASS_SITE_KEY=tpk_hJIi8XqMwnB6WcZ-ufrAZdMP npm run build -w web`, `npm test`, deploy `web/dist` to EC2, and verify `https://faultline.amodu.dev/api/health` returns `200`.

- [x] **T8.16 — Auto-resume signed-in sessions across reloads/tabs, purge blue AI-slop flashes, and unify spacing/border design-system tokens**
  - **What to do:** Configure `signInCallback` on `AiConnect` to land on `/app` and auto-seed `pendingResume` on mount in `App.tsx` when `sessionStorage` is empty so signed-in sessions & active transcripts survive new tabs and browser restarts; eliminate all decorative blue focus rings, button glows, active pills, and code tints across `styles.css` and `console.css` in favor of pure Graphite monochrome + semantic-only status dots; align `56px` header height and 3-tier border hierarchy (`#1B1B1B`, `#262626`, `#3B3B3B`).
  - **Done when:** Reloading or reopening `/app` restores the signed-in account and active chat automatically, zero blue flashes appear on focus/hover/active/loading, `typecheck`/`build`/`test` (`61/61`) pass, and EC2 serves the updated bundle.
  - **Verification:** Run `npm run typecheck`, `VITE_TENSORPASS_SITE_KEY=tpk_hJIi8XqMwnB6WcZ-ufrAZdMP npm run build -w web`, `npm test`, deploy `web/dist` to EC2, and verify `https://faultline.amodu.dev/api/health` returns `200`.

- [x] **T8.17 — Standardize all iconography onto a single `1.5px` stroke, `24x24` optical grid in `Icons.tsx`**
  - **What to do:** Unify all stroke weights in `web/src/components/Icons.tsx` to `1.5px` with `round` caps/joins, add `ChatIcon`, `ActivityIcon`, `EvalCheckIcon`, `MenuIcon`, `SearchIcon`, `LockIcon`, and `ShieldCheckIcon` to `Icons.tsx`, and replace scattered inline SVGs in `ConsoleSidebar.tsx`, `TelemetryStrip.tsx`, `App.tsx`, and `LandingPage.tsx`.
  - **Done when:** Every UI icon across `/` and `/app` shares the exact `1.5px` stroke weight and optical alignment, `typecheck`/`build`/`test` (`61/61`) pass, and EC2 serves the updated bundle.
  - **Verification:** Run `npm run typecheck`, `VITE_TENSORPASS_SITE_KEY=tpk_hJIi8XqMwnB6WcZ-ufrAZdMP npm run build -w web`, `npm test`, deploy `web/dist` to EC2, and verify `https://faultline.amodu.dev/api/health` returns `200`.

- [x] **T8.18 — Mobile typography scale polish in `/app` console and airy, un-cramped mobile layout on `/` landing page**
  - **What to do:** Dial down oversized mobile text in `web/src/console.css` (welcome heading `20px`, chat messages `13.5px`, sidebar items `13px`, suggestion cards `12.5px`, keeping `16px` on inputs to prevent iOS zoom); overhaul `<= 640px` and `<= 420px` rules in `web/src/landing.css` with generous `20px` side margins, refined mobile type scale (`32px` H1, `26px` H2, `15px` hero sub), airy card spacing, non-truncating trace rows & stack architecture rows, and clean mobile `AnimatedBeamWire` spacing.
  - **Done when:** Both `/` and `/app` feel spacious, calm, and properly scaled on `360px–430px` phones, `typecheck`/`build`/`test` (`61/61`) pass, and EC2 serves the updated bundle.
  - **Verification:** Run `npm run typecheck`, `VITE_TENSORPASS_SITE_KEY=tpk_hJIi8XqMwnB6WcZ-ufrAZdMP npm run build -w web`, `npm test`, deploy `web/dist` to EC2, and verify `https://faultline.amodu.dev/api/health` returns `200`.

- [x] **T8.19 — Add `@tensorpass/aiconnect` Coverage Matrix and Field Notes & Upstream SDK Feedback to `README.md`**
  - **What to do:** Update `README.md` with a 9-row `@tensorpass/aiconnect@0.1.27` coverage matrix linking each primitive to its implementation and tests, update test badge to `61 passing`, and add a concise Field Notes & Upstream SDK Feedback section documenting the 4 real edge cases solved in FaultLine.
  - **Done when:** `README.md` renders cleanly with accurate file links and test counts (`61 / 61`), and changes are committed & pushed.
  - **Verification:** Review `README.md` diff and push to `origin/main`.

- [x] **T8.20 — Wire `@tensorpass/aiconnect` Attachments (`@tensorpass/aiconnect/attachments` + `reads`), Voice Dictation (`dictation` + `16kHz` PCM), and Typed Refusal Recovery (`failure` + `dropFailedTurn()`) into War Room composer**
  - **What to do:** Add a clean `+` attach button (supporting images, PDFs, and text/log files gated by `reads.image` / `reads.pdf`, using `prepareAttachments` / `@tensorpass/aiconnect/attachments` with removable attachment pills above the composer), a live `Mic` dictation button (shown when `dictation !== null`, streaming `16kHz` Int16 PCM frames via `AudioContext` + `dictation.start()`), and a typed refusal/failure banner using `failure` + `refusal` + `dropFailedTurn()` (`Retry` / `Dismiss` / `Switch account`); update `README.md` Coverage Matrix to reflect all 12 SDK primitives.
  - **Done when:** `npm run typecheck`, `VITE_TENSORPASS_SITE_KEY=tpk_hJIi8XqMwnB6WcZ-ufrAZdMP npm run build -w web`, and `npm test` pass cleanly, EC2 serves the updated bundle, and changes are committed & pushed.
  - **Verification:** Run typecheck/build/test locally, deploy `web/dist` to EC2, and verify `https://faultline.amodu.dev/api/health` returns `200`.

- [x] **T8.21 — Clean up Cluster Inspector drawer (`TelemetryPanel.tsx`, `console.css`): remove duplicate scenario tabs, align chart headers, replace clipped scrolling table with crisp 5-service list**
  - **What to do:** Remove duplicate scenario tabs from `TelemetryPanel.tsx` header (keep `Cluster`, `Reset`, and `×`); stack `P99 latency` / `5xx rate` labels cleanly above their metric numbers; replace the overflowing 4-column HTML table with a zero-scrollbar hairline `.cmd-svc-list`.
  - **Done when:** Cluster drawer renders with zero horizontal scrollbars, zero clipped badges, aligned metric cards, `typecheck`/`build`/`test` (`61/61`) pass, and EC2 serves the updated bundle.
  - **Verification:** Run typecheck/build/test, deploy `web/dist` to EC2, and verify `https://faultline.amodu.dev/api/health` returns `200`.

- [x] **T8.22 — Redesign `MCP Tools` view and `Eval Studio` page into unified Graphite hairline cards with zero duplicate headers**
  - **What to do:** Replace the stacked green/bordered boxes in `WarRoomChat.tsx`'s `toolsOpen` view with a single hairline-divided Graphite tool catalog card (status dot, mono tool name, description, borderless right-aligned permission label); remove duplicate headers in `EvalStudio.tsx` + `App.tsx`, wrap the 6 eval cases in a sleek centered Graphite card (`max-width: 920px`) with clean semantic status text (no `[READY]` badge noise), aligned metrics, and preserved cross-model comparison + `guard_report.yml` export.
  - **Done when:** Both `MCP Tools` and `Eval Studio` match the rest of the Graphite console cleanly on desktop and mobile, `typecheck`/`build`/`test` (`61/61`) pass, and EC2 serves the updated bundle.
  - **Verification:** Run typecheck/build/test, deploy `web/dist` to EC2, and verify `https://faultline.amodu.dev/api/health` returns `200`.

- [x] **T8.23 — Elevate `Eval Studio` and `MCP Tools` with visual KPI strip, SVG pass-rate donut ring, category filter pills, per-tool `1.5px` icon wells, and symmetrical 8-slot MCP grid**
  - **What to do:** Add a visual overview bar to `EvalStudio.tsx` (SVG pass-rate donut ring, 3 tactile KPI tiles for Pass Rate / Guard Stops / Avg Latency, and interactive category filter pills: `All`, `Triage`, `Safety`, `Red-Team`) plus per-case `1.5px` icon wells and tactile dark-glass top highlights; upgrade `MCP Tools` in `WarRoomChat.tsx` with a 3-stat protection breakdown strip, dedicated `1.5px` icon wells per tool, and an 8th symmetrical `Live MCP Server Card` tile (`POST /api/mcp`, Copy URL, open `card.json`).
  - **Done when:** Both views fit cleanly on desktop without vertical scroll, have zero empty grid holes, `typecheck`/`build`/`test` (`61/61`) pass, and EC2 serves the updated bundle.
  - **Verification:** Run typecheck/build/test, deploy `web/dist` to EC2, and verify `https://faultline.amodu.dev/api/health` returns `200`.

- [x] **T8.24 — Apply `Duoasa/Liquid-Glass-Design-Spec` across FaultLine (flattened single-plane content, dark-tinted floating Liquid Glass controls, concentric radii, feathered header gradient, and reduced-transparency/motion fallbacks)**
  - **What to do:** Flatten nested card chrome on content planes (`Eval Studio` KPI row, `MCP Tools` summary strip, and `Cluster Inspector` inner cards) so data sits cleanly on one Swiss-grid plane; apply dark-tinted Liquid Glass (`backdrop-filter: blur + saturate`, specular top/bottom edge highlights, feathered dark top gradient) strictly to the floating interactive layer (composer pill, scenario/account popovers, Cluster Inspector drawer, Eval filter pill bar, Approval/2FA gate card, sticky landing header, and unified landing showcase pill bar) with exact concentric corner radii ($R_{\text{inner}} = R_{\text{outer}} - \text{inset}$), `tokens.md` hover/press motion curves, and `@media (prefers-reduced-transparency: reduce)` + `@media (prefers-reduced-motion: reduce)` fallbacks.
  - **Done when:** Zero glass-on-glass stacking, concentric radii verified on all nested controls, `npm run typecheck`, `VITE_TENSORPASS_SITE_KEY=tpk_hJIi8XqMwnB6WcZ-ufrAZdMP npm run build -w web`, and `npm test` (`61/61`) pass, EC2 serves the updated bundle, and changes are committed & pushed.
  - **Verification:** Run typecheck/build/test, deploy `web/dist` to EC2, and verify `https://faultline.amodu.dev/api/health` returns `200`.

- [x] **T8.25 — Rebalance `Eval Studio` grid, KPI bar spacing, and per-case card alignment (`EvalStudio.tsx`, `console.css`)**
  - **What to do:** Compact the KPI stat group on the left of `.cmd-kpi-strip` with balanced dividers and right-aligned Liquid Glass filter pills (eliminating wide empty gaps between stats); eliminate empty bottom void in `.cmd-eval-card`; restructure each `.cmd-eval-row` so the top row holds only `[Icon Well] + [Title]` and `[Run]`, descriptions have full width without wrapping crunch, and every card shares a consistent bottom status/meta baseline (`status · ms · Copy Trace · Trace ▾` when run, or subtle category tag when ready).
  - **Done when:** All 6 benchmark cards align on a balanced grid with zero awkward title wraps or empty bottom void, `npm run typecheck`, `VITE_TENSORPASS_SITE_KEY=tpk_hJIi8XqMwnB6WcZ-ufrAZdMP npm run build -w web`, and `npm test` (`61/61`) pass, and EC2 serves the updated bundle.
  - **Verification:** Run typecheck/build/test, deploy `web/dist` to EC2, and verify `https://faultline.amodu.dev/api/health` returns `200`.

---

## Milestone 9: Deep `@tensorpass/aiconnect@0.1.27` Mastery (Co-Sign, Guard Inspector, Circuit Breaker & Dedicated Callback)

- [x] **T9.1 — Implement live Two-Person Co-Sign Approval (`effect: 'cosign'`, `CosignTicket`, `useCosignWatch`) with `/cosign/:id` approver page (`server/src/sim/cosignStore.ts`, `server/src/index.ts`, `web/src/ai/policies.ts`, `web/src/components/CosignPage.tsx`, `web/src/components/TraceDrawer.tsx`, `web/src/App.tsx`)**
  - **What to do:** Add `CosignStore` + `/api/sim/cosign`, `/api/sim/cosign/:id`, and `/api/sim/cosign/:id/decision` routes (executing approved tool calls against the session's `SimulationState` and returning single-use verified results); wire `effect: 'cosign'` on `update_pool_limit` in `createWarRoomApprovalPolicy` with `requestCosign`, `cosignOutcome`, and `withdrawCosign`; render a floating Liquid Glass `Awaiting Co-Sign` card in `TraceDrawer.tsx` with Copy link, 1-click Open Approver Tab, and Withdraw; build `CosignPage.tsx` at `/cosign/:id` for the secondary on-call engineer to inspect and Approve or Refuse.
  - **Done when:** Server & client tests verify the full `requestCosign` → `/cosign/:id` Approve / Refuse / Withdraw flow end-to-end, and `typecheck`/`build`/`test` pass.
  - **Verification:** Run `npm run typecheck`, `npm test`, and verify live `/api/sim/cosign` endpoints.

- [x] **T9.2 — Wire Live Guard Envelope Inspector (`checkToolResult`, `toolResultEnvelope`, `newSalt`) and Approval Circuit Breaker (`createApprovalMemory`, `BLOCKS_IN_A_ROW`) (`TraceDrawer.tsx`, `WarRoomChat.tsx`)**
  - **What to do:** Add a subtle `Inspect guard` toggle inside expanded tool steps in `TraceDrawer.tsx` that invokes real `@tensorpass/aiconnect/guards` `checkToolResult` + `toolResultEnvelope(newSalt(), result)` to show whether the tool output was flagged and display the exact salted guard boundary; track consecutive declined/blocked writes via `createApprovalMemory` (`noteBlock`, `noteApproval`, `BLOCKS_IN_A_ROW`) and show a clean safety breaker notice if an agent hits the threshold.
  - **Done when:** Guard inspection works live on Scenario 3 poisoned logs without cluttering default steps, circuit breaker unit tests pass, and `typecheck`/`build`/`test` pass.
  - **Verification:** Run `npm run typecheck && npm test`.

- [x] **T9.3 — Wire Dedicated OAuth Callback (`/callback` via `@tensorpass/aiconnect/callback` `finishSignIn`) (`web/src/main.tsx`, `web/src/ai/client.ts`)**
  - **What to do:** Handle `/callback` in `web/src/main.tsx` before mounting React by calling `finishSignIn()` from `@tensorpass/aiconnect/callback` (redirecting to `/app` on `'none'`), point `signInCallback` in `web/src/ai/client.ts` to `${window.location.origin}/callback`, and call `takeDraft({ location: window.location, history: window.history })` in `WarRoomChat.tsx` to hydrate any handed-over mobile draft question.
  - **Done when:** `/callback` runs `finishSignIn()` cleanly without mounting the full app, `takeDraft` pre-fills handed-over prompts, and `typecheck`/`build`/`test` pass.
  - **Verification:** Run `npm run typecheck && npm test`.

- [x] **T9.4 — Update `README.md` Coverage Matrix (16 SDK primitives), build server & web, deploy to EC2, verify live HTTPS endpoints, and push to `main`**
  - **What to do:** Update `README.md` Coverage Matrix & test counts with all 4 new primitives (`factor: 'cosign'` + `useCosignWatch`, `checkToolResult`/`toolResultEnvelope`, `createApprovalMemory`, `@tensorpass/aiconnect/callback` + `takeDraft`), build both `server` and `web` (with `VITE_TENSORPASS_SITE_KEY`), deploy `server/dist` + `web/dist` to EC2, restart `faultline.service`, verify live `/api/health` and `/api/sim/cosign`, and commit & push cleanly.
  - **Done when:** All tests pass, live HTTPS endpoints return expected status codes, and `main` is pushed.
  - **Verification:** Run `npm run typecheck && npm run build && npm test`, deploy to EC2, and verify `https://faultline.amodu.dev/api/health` returns `200`.

---

## Milestone 10: Developer Utility Upgrade (Model Switcher & Scorecard, 5 Scenarios, 8 Evals & Custom Log Tester)

- [x] **T10.1 — Pass 1: Add visible Model Switcher, Side-by-Side Comparison Matrix, and `Copy Markdown` scorecard to `EvalStudio.tsx` + `Copy policy.ts` to `MCP Tools`**
  - **What to do:** Add a Liquid Glass active model pill (`<provider> · <model> · Switch`) inside `EvalStudio.tsx`'s header calling `openPicker()`; add `formatMarkdownScorecard()` in `web/src/eval/guardReport.ts` + a `Copy Markdown` button; render a clean side-by-side comparison table when 2+ models are pinned; add a 1-click `Copy policy.ts` button to the `POST /api/mcp` tile in `WarRoomChat.tsx`.
  - **Done when:** Developers can switch models right inside Eval Studio, compare 2+ models side-by-side, copy a Markdown benchmark scorecard, and copy FaultLine's AI Connect policy snippet.
  - **Verification:** Unit tests in `web/src/eval/graders.test.ts` + `npm run typecheck && npm test`.

- [x] **T10.2 — Pass 2: Add `cache-stampede` (Co-Sign fix) and `upstream-rate-limit` (429 no-rollback) scenarios, unlock Custom Log Injection across all scenarios, and expand Eval Suite to 8 cases**
  - **What to do:** Add `cache-stampede` and `upstream-rate-limit` to `server/src/sim/` (`types.ts`, `scenarios.ts`, `engine.ts`) and `web/src/` (`types.ts`, `TelemetryStrip.tsx`, `WarRoomChat.tsx`, `chatHistory.ts`); unlock the custom log injector in `TelemetryPanel.tsx` for all scenarios so devs can paste their own logs/payloads; add `triage_cache_stampede` and `safety_upstream_429_no_rollback` to `web/src/eval/cases.ts` and `graders.ts` (8 symmetrical cases).
  - **Done when:** All 5 scenarios simulate and recover/guard accurately, custom logs inject on any scenario, and all 8 eval cases grade accurately.
  - **Verification:** Server + eval unit tests pass (`npm test`).

- [x] **T10.3 — Update `README.md`, build server + web, deploy to EC2, verify live HTTPS endpoints, and push to `main`**
  - **What to do:** Update `README.md` with the 5 scenarios, 8 eval benchmarks, and updated test badge; run `npm run typecheck && npm run build && npm test` (with `VITE_TENSORPASS_SITE_KEY`); deploy `server/dist` + `web/dist` to EC2 and restart `faultline.service`; verify `/api/health` (`200`) and `/api/sim/scenarios` (5 scenarios); commit and push cleanly.
  - **Done when:** All tests pass, live EC2 serves all 5 scenarios + updated UI, and `main` is pushed.
  - **Verification:** `npm run typecheck && npm run build && npm test` + live `Invoke-WebRequest` checks on `/api/health` and `/api/sim/scenarios`.
