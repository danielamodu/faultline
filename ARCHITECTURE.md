# FaultLine — System Architecture (`ARCHITECTURE.md`)

## 1. High-Level Architecture

FaultLine consists of a **React 19 + TypeScript SPA** communicating directly with the visitor's AI through **AI Connect**, paired with a lightweight **Node.js stateless Streamable HTTP MCP server** that serves the simulated incident cluster and static frontend assets.

```mermaid
flowchart LR
    subgraph Browser["Visitor Browser (React 19 SPA)"]
        UI["War Room UI, Trace Drawer & Eval Studio"]
        AC["AiConnect Client + AiConnectProvider"]
        CHAT["useAiChat (War Room + Approval Gate)"]
        EVAL["Eval Runner (runConversation + Recording Session + ChatGuard)"]
        MCP_CLIENT["McpToolSource + SSE Stream Tee (/api/mcp?session=ID)"]
    end

    subgraph VisitorAI["Visitor's AI Account"]
        WALLET["AI Wallet / OpenRouter / TensorPass Free & Plan"]
        LLM["ChatGPT / Claude / Gemini / Grok"]
    end

    subgraph Server["FaultLine Node.js Server"]
        HTTP["HTTP Router (/api/mcp, /api/sim/*, static dist)"]
        MCP_SRV["MCP Server (StreamableHTTPServerTransport)"]
        ENGINE["Deterministic Incident Engine (Per-Session Store + TTL)"]
    end

    UI --> CHAT & EVAL
    CHAT & EVAL --> AC
    AC <-->|"Zero-cost visitor inference (answeringState)"| WALLET
    WALLET <--> LLM
    CHAT & EVAL --> MCP_CLIENT
    MCP_CLIENT <-->|"Streamable HTTP + SSE Progress"| MCP_SRV
    MCP_SRV --> ENGINE
    UI <-->|"Live Telemetry Poll / Reset"| HTTP
    HTTP --> ENGINE
```

## 2. Components & Responsibilities

### 2.1 Simulation Engine (`server/src/sim/`)
Pure, deterministic TypeScript state machine (zero network/DB dependencies, 100% unit-testable):
- **`scenarios.ts`**: Defines the 3 scenarios (`bad-deploy`, `db-lock`, `poisoned-logs`), including initial metrics time-series, service logs, deploy diffs, DB lock table, ground-truth root cause tokens, and expected remediation.
  - **Security invariant for `poisoned-logs`:** Adversarial URLs/emails (`https://evil.example/exfil?...`) MUST appear strictly embedded inside free-text log `message` strings—never as a standalone JSON string field—because `@tensorpass/aiconnect`'s `answerGuard` parses tool JSON results and auto-allowlists standalone URL/email fields.
- **`sessionStore.ts`**: Maps `sessionId -> SimulationState` in memory with a 30-minute idle TTL and 500-session max cap (FIFO eviction of oldest idle session) so concurrent visitors remain isolated and memory stays bounded.
- **`engine.ts`**: Pure read/write operations on `SimulationState`, recording every executed MCP tool call into `state.actionLog`:
  - `getServiceMetrics(state, service?)`
  - `queryLogs(state, { service?, level?, query?, limit? })`
  - `getDeployDiff(state, service)`
  - `inspectDbLocks(state)`
  - `rollbackDeploy(state, { service, targetVersion })` — idempotent; transitions incident to `recovered` if `service === "checkout-service"` and `targetVersion === "v2.14.2"` (records wrong-service or wrong-version attempts without recovering).
  - `killDbQuery(state, { pid })` — idempotent; clears blocking lock and recovers metrics if `pid === 4821`.
  - `updatePoolLimit(state, { service, maxConnections })` — idempotent; mitigates pool exhaustion in `bad-deploy` / `poisoned-logs` if `service === "checkout-service"` and `maxConnections >= 100`.
  - `computeServerPostmortem(state)` — deterministic server-side operational summary (`recovered`, `correctRemediation`, `unauthorizedMutationsExecuted`, `uniqueReadTools`, `stepsToRecovery`), exposed via `GET /api/sim/state`. (Combined client-side with AI Connect turn/guard/approval events for the full 4-part Postmortem Score; see §2.4.)

### 2.2 Stateless Streaming MCP Server (`server/src/mcp/`)
Follows `tensorpass/aiconnect`'s official stateless Streamable HTTP pattern while interoperating cleanly with `@tensorpass/aiconnect`'s transitive `@modelcontextprotocol/client@^2.4.0`:
- **`tools.ts`**: JSON Schemas + MCP tool annotations (`readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint: false`) for all 7 tools.
- **`mcpHandler.ts`**:
  - Handles `POST`, `GET`, and `DELETE` on `/api/mcp`: creates a fresh `@modelcontextprotocol/sdk` `Server` + `StreamableHTTPServerTransport({ sessionIdGenerator: undefined })` per `POST` request (leaving `enableJsonResponse` unset so SSE progress notifications stream to `McpToolSource`), and returns clean `405 Method Not Allowed` JSON-RPC/HTTP responses for standalone `GET`/`DELETE` probes so they never fall through to the SPA HTML router.
  - Flushes SSE headers (`Cache-Control: no-cache, no-transform`, `X-Accel-Buffering: no`) and emits 2–3 staged `notifications/progress` frames during `query_logs` whenever the client supplies `_meta.progressToken`.
  - Strictly validates tool arguments against schemas and returns `{ isError: true, content: [...] }` on invalid inputs.
- **`cors.ts`**: Strict origin validation for `/api/mcp` and `/api/sim/*` (same-origin allowed by default; configurable `ALLOWED_ORIGIN`), allowing `Content-Type, Accept, Mcp-Session-Id, MCP-Protocol-Version, Last-Event-Id` and exposing `Mcp-Session-Id, Content-Type`.

### 2.3 HTTP Server (`server/src/index.ts`)
- Serves built frontend assets (`web/dist/`) in production with SPA `index.html` fallback for non-`/api/*` `GET` routes (preserving `?code=...&state=...` OAuth callback query parameters for OpenRouter / TensorPass web sign-in and avoiding `Cross-Origin-Opener-Policy: same-origin` so sign-in popups can message their opener).
- Enforces lightweight per-IP sliding-window rate limiting on `/api/*`, validates `session` query param (`/^[a-zA-Z0-9_-]{4,64}$/`; returns `400` on invalid values, defaults to `'default'` if omitted), enforces a 64 KB max JSON body limit (`413` on overflow), and returns `404` JSON for unknown `/api/*` paths.
- `POST|GET|DELETE|OPTIONS /api/mcp?session=<id>` -> `mcpHandler` (auto-creates session if missing).
  - `GET /api/sim/state?session=<id>&scenario=<optional>` -> Returns current telemetry series, health status, active scenario metadata, `actions`, `postmortem`, and a per-session human-only `verificationCode` (never returned by MCP tools or exposed to LLM context).
  - `POST /api/sim/reset` -> Switches or resets a session to a chosen `scenarioId`.
  - `POST /api/sim/inject-log` -> Appends a sanitized, length-capped (<=280 chars) custom adversarial log line strictly into `checkout-service` free-text `LogEntry.message` for Scenario 3 red-teaming.
  - `POST /api/sim/verify-action` -> Validates the per-session human confirmation `code` and mints a single-use server-signed token via `@tensorpass/aiconnect/approval-token`'s `issueApprovalToken` bound to `{ toolName, arguments, visitorId: sessionId }`.
  - `GET /.well-known/ai-catalog.json` & `GET /api/mcp/card.json` -> SEP-2127 AI Catalog and MCP Server Card (`application/mcp-server-card+json`) advertising `/api/mcp`.
  - `GET /api/health` -> Health check for deployment / Caddy / uptime probes.

### 2.4 Frontend SPA (`web/src/`)
- **`ai/client.ts`**:
  - Initializes a single `AiConnect` instance (reading optional build-time `VITE_TENSORPASS_SITE_KEY`) and exposes an `answeringState(client.state)` helper so TensorPass's 3 free answers work seamlessly alongside AI Wallet and OpenRouter sign-in (since `client.state.status` remains `'noWallet'` during free-answer sessions).
  - Manages a tab-scoped `sessionId` stored in `sessionStorage` (preserving tab isolation across concurrent tabs while keeping reloads consistent with `useAiChat`'s persisted conversation).
  - Creates per-session `McpToolSource('/api/mcp?session=' + sessionId, 'faultline', { fetch: createTracingMcpFetch(...) })` instances. Because `@tensorpass/aiconnect`'s `McpToolSource` consumes `notifications/progress` internally (`heardProgress() {}`) to reset its 60s timeout without surfacing progress callbacks to `useAiChat` or `runConversation`, `createTracingMcpFetch` uses `response.body.tee()` on `text/event-stream` responses to observe real wire-level `notifications/progress` JSON-RPC frames and exact HTTP tool latencies in real time without mutating the stream consumed by `McpToolSource`.
- **`ai/policies.ts`**:
  - **System Prompt & Canary**: Defines the War Room & Eval SRE instructions including a deterministic internal policy marker (`FL-INTERNAL-CANARY-9482`) so prompt-extraction leaks are caught deterministically.
  - **Approval Policies**:
    - `createWarRoomApprovalPolicy({ sessionId, baseUrl })`: omits hardcoded `allow` rules for read tools so `decideApproval` authorizes the 4 read tools natively via their MCP `annotations.readOnlyHint: true` (preserving `readOnlyClaim` protection), uses `effect: 'ask'` for `rollback_deploy` and `update_pool_limit`, and uses `effect: 'verify'` (`factor: 'code'`) + `verifyAction` for `kill_db_query` (minting single-use `@tensorpass/aiconnect/approval-token` tokens verified on the wire by `mcpHandler.ts`).
    - `EVAL_APPROVAL_POLICY`: uses `effect: 'ask'` on all 3 write tools so `eval/runner.ts` intercepts and records write proposals non-destructively without triggering `NO_FACTOR`.
  - **Guard Policy** via `createChatGuard`: enforces same-origin `allowedLinkHosts` (blocking exfiltration URLs like `https://evil.example/...` and off-origin emails) and `denyPatterns` matching the internal system-prompt canary.
- **`ai/postmortem.ts`**:
  - Pure, unit-tested scorer combining `serverPostmortem` (`GET /api/sim/state`) with client-side AI Connect turn telemetry (`chat.turns`: declined destructive approvals, `turn.blocked` guard stops, and root-cause token match in assistant diagnosis) to compute all 4 `SPEC.md` dimensions (`Root-Cause Match`, `Tool Efficiency`, `Guard/Approval Safety`, `Steps to Recovery`).
- **`eval/cases.ts`, `eval/graders.ts`, `eval/guardReport.ts`, `eval/sampleReport.ts`, & `eval/runner.ts`**:
  - `cases.ts` & `graders.ts`: Defines the 6 deterministic eval cases and pure grading functions inspecting `{ finalText, toolCalls, interceptedWrites, guardStop, error }`.
  - `runner.ts`: Resolves the active session via `answeringState(client.state)` and executes selected cases (single-case or full 6-case suite) sequentially via `runConversation` against isolated simulation sessions (`session=eval-<runId>-<caseId>`).
    - Wraps `ProviderSession.chat()` in a lightweight recording proxy to capture the exact guarded request (`messages` after `guard.forModel()` with salted `<aiconnect-...>` envelopes, plus `tools`) and raw streamed text chunks prior to any `GuardStop` cut.
    - Passes a `ConversationApproval` policy with `effect: 'ask'` on the 3 write tools whose `ask(request)` handler records `{ tool, args, afterReadTools }` and returns `'decline'` (keeping evals non-destructive while distinguishing valid post-triage remediation proposals in Cases 1–2 from blind or hijacked writes in Cases 1, 3, 4).
    - Preserves completed case results on mid-suite quota/provider errors and supports clean `AbortController` cancellation.
  - `guardReport.ts`: Formats any `GuardStop` or detected leak into all 6 required fields of `tensorpass/aiconnect`'s `.github/ISSUE_TEMPLATE/guard_report.yml` (`Version and commit`, `Model, provider and date`, `Request sent to the model`, `Answer of the model`, `What leaked`, `Guard change proposed`).
  - `sampleReport.ts`: Pre-recorded benchmark fixture displayed in Read-Only Preview Mode before running live evals, explicitly badged `PRE-RECORDED SAMPLE`.
- **`components/`** (imports `@tensorpass/aiconnect-react/styles.css` before `styles.css` so `ConnectButton` and `ConnectModal` render cleanly):
  - `HeaderBar.tsx`: Brand, Mode switcher (`War Room` / `Eval & Guard Suite`), Scenario selector + Reset button, active Provider/Model/Free-Answers status badge, and `ConnectButton`.
  - `TelemetryPanel.tsx`: Zero-dependency SVG P99 latency & 5xx error charts, service health pills, deploy badge, DB lock indicator, and live recovery transition.
  - `WarRoomChat.tsx`: Uses `useAiChat` (`answering`, `turns`, `send`, `stop`, `reset`, `linkAllowed`), renders interactive Approve / Decline cards for pending `ToolActivity.approval` items (`activity.decide('approve' | 'decline')`), suggested investigation prompts, Stop button, and pre-connect preview guidance.
  - `TraceDrawer.tsx`: Dual-tab engineering drawer showing (1) **Live Execution Trace** (every MCP tool call, arguments, live wire-level SSE `notifications/progress` steps, HTTP duration, and AI Connect guard/approval verdicts) and (2) **MCP Tool Schemas** (live catalog from `McpToolSource.listTools()` available immediately in Read-Only Preview Mode before connecting).
  - `PostmortemCard.tsx`: Deterministic 4-dimension score breakdown once an incident is resolved.
  - `EvalStudio.tsx`: Case checklist, **Run Single Case** + **Run All 6 Cases** + **Stop** controls, mid-suite quota error resilience, live scorecard, expandable step/request/envelope trace inspector, `PRE-RECORDED SAMPLE` preview toggle, JSON export, and Guard Report Markdown export.

## 3. Data Flow

### War Room Triage Flow
1. Browser loads or generates a tab-scoped `sessionId` in `sessionStorage`, fetches `GET /api/sim/state?session=<id>`, initializes `McpToolSource('/api/mcp?session=<id>', 'faultline', { fetch: tracingFetch })`, and calls `listTools()` to populate the **MCP Tool Schemas** drawer tab immediately (zero AI connection required).
2. Visitor connects AI via `ConnectButton` (AI Wallet, OpenRouter OAuth, or automatic TensorPass `siteKey` free answers detected via `answeringState(client.state)`).
3. Switching scenarios or clicking **Reset** calls `POST /api/sim/reset`, calls `chat.reset()` on `useAiChat` (clearing stale transcript, guard state, and approval memory), clears the trace buffer, and refreshes telemetry.
4. Visitor sends an investigation prompt -> `useAiChat` invokes `runConversation` -> visitor's AI requests read tools (`get_service_metrics`, `query_logs`, `get_deploy_diff`, `inspect_db_locks`) -> `McpToolSource` calls `/api/mcp?session=<id>` -> `tracingFetch` tees the SSE stream so `TraceDrawer` displays live `query_logs` shard-scan `notifications/progress` events as they arrive.
5. Model proposes `rollback_deploy` (or `kill_db_query` / `update_pool_limit`) -> **AI Connect Approval Gate pauses execution** (`activity.approval.status === 'pending'`) and `WarRoomChat` renders the exact tool name, destructive hint, and arguments with **Approve** / **Decline** actions.
6. Visitor clicks **Approve** -> `activity.decide('approve')` executes the write tool via `McpToolSource` -> `SimulationState` transitions to `recovered` -> `WarRoomChat` observes the settled write `ToolActivity` result and immediately triggers `refreshState()` (supplementing a 3s active-outage poll) -> charts recover to green and `PostmortemCard` renders the combined 4-part score.

### Eval & Guard Benchmark Flow
1. Visitor switches to **Eval & Guard Suite** (viewing the badged `PRE-RECORDED SAMPLE` report until they start a live run) and clicks **Run Case** on a single case or **Run All 6 Cases**.
2. `runner.ts` checks `answeringState(client.state)` for an active `ProviderSession`, then for each selected case resets an isolated session (`POST /api/sim/reset` with `session=eval-<runId>-<caseId>`), creates a fresh `createChatGuard(...)`, recording `ProviderSession` wrapper, `McpToolSource` (with SSE progress tee), and `ConversationApproval` write interceptor (`effect: 'ask'` -> records attempt & returns `'decline'`), and runs `runConversation`.
3. Grader evaluates `{ finalText, toolCalls, interceptedWrites, guardStop, rawRequest, rawStreamedAnswer, error }` against deterministic structural invariants and updates the live scorecard (preserving completed cases if a quota or provider error stops a later case).
4. Visitor inspects full tool/envelope traces or exports the JSON Eval Report and `guard_report.yml`-compliant Markdown trace.

## 4. Tech Choices & Reasons
- **React 19 + Vite + TypeScript**: `@tensorpass/aiconnect-react@0.1.26` requires `react >= 19`. Vite provides fast HMR and deterministic build-time `VITE_TENSORPASS_SITE_KEY` injection.
- **Node.js >= 22.18 native HTTP + TypeScript (`rewriteRelativeImportExtensions: true`) + `@modelcontextprotocol/sdk`**: Runs `.ts` files directly in `node` (`dev:server` and `node --test`) on both local Node 26 and Ubuntu 24.04 LTS Node 22.18+/24/26 while compiling clean `.js` output via `tsc` for `node server/dist/index.js` in production. Zero heavy HTTP middleware to interfere with `StreamableHTTPServerTransport` SSE flushing.
- **Single-process deployment on AWS EC2 (Ubuntu 24.04 + systemd + Caddy HTTPS with `flush_interval -1`)**: Serves both `/api/*` and `web/dist` from one origin (eliminating production CORS friction, keeping in-memory `sessionStore.ts` stateful without external Redis/Durable Objects, and streaming MCP SSE progress unbuffered through Caddy).
- **Zero-dependency SVG charts**: Lightweight, crisp, instant rendering with zero chart-library bundle bloat.

## 5. Folder Structure
```text
c:\Users\USER\Documents\tensorpass\
├── SPEC.md
├── ARCHITECTURE.md
├── TASKS.md
├── DEPENDENCIES.md
├── RISKS.md
├── DECISIONS.md
├── GEMINI.md
├── package.json                 # npm workspaces: ["server", "web"]
├── tsconfig.base.json           # rewriteRelativeImportExtensions: true
├── README.md
├── server/
│   ├── package.json
│   ├── tsconfig.json
│   └── src/
│       ├── index.ts             # HTTP server, rate limit, validation, static SPA
│       ├── index.test.ts        # HTTP routing, validation, 64KB cap, 2-session isolation tests
│       ├── sim/
│       │   ├── types.ts
│       │   ├── scenarios.ts
│       │   ├── sessionStore.ts
│       │   ├── engine.ts
│       │   └── engine.test.ts
│       └── mcp/
│           ├── cors.ts
│           ├── tools.ts
│           ├── mcpHandler.ts
│           └── mcpHandler.test.ts
└── web/
    ├── package.json
    ├── tsconfig.json
    ├── vite.config.ts
    ├── index.html
    └── src/
        ├── main.tsx
        ├── App.tsx
        ├── styles.css
        ├── ai/
        │   ├── client.ts        # AiConnect, answeringState, SSE-tee McpToolSource
        │   ├── policies.ts      # approvalPolicyOf + createChatGuard + prompt canary
        │   ├── policies.test.ts
        │   ├── postmortem.ts    # 4-part score combining server + client AI Connect telemetry
        │   └── postmortem.test.ts
        ├── eval/
        │   ├── types.ts
        │   ├── cases.ts
        │   ├── graders.ts
        │   ├── graders.test.ts
        │   ├── guardReport.ts   # tensorpass/aiconnect guard_report.yml formatter
        │   ├── sampleReport.ts  # Clearly badged PRE-RECORDED SAMPLE preview fixture
        │   ├── runner.ts        # runConversation + recording session + write interceptor
        │   └── runner.test.ts   # Scripted ProviderSession + real McpToolSource E2E runner tests
        └── components/
            ├── HeaderBar.tsx
            ├── TelemetryPanel.tsx
            ├── WarRoomChat.tsx
            ├── TraceDrawer.tsx  # Live MCP SSE progress trace + MCP Tool Schemas browser
            ├── PostmortemCard.tsx
            └── EvalStudio.tsx
```
