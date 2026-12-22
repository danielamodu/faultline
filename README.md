# FaultLine — Live Incident Triage Sandbox & Agent Eval Suite on AI Connect

**Live Demo:** https://faultline.13-60-129-92.sslip.io · **Source:** https://github.com/danielamodu/faultline

**An open, zero-inference-cost SRE incident simulator and deterministic agent evaluation studio built on [`@tensorpass/aiconnect`](https://github.com/tensorpass/aiconnect) and a real stateless streaming MCP server.**

Visitors connect their own AI account (ChatGPT, Claude, Gemini, Grok, OpenRouter, or TensorPass free answers via `siteKey`) to investigate live simulated outages, approve or decline destructive fixes through **AI Connect's Tool Approval Gate**, and run a 6-case **Eval & Indirect Prompt-Injection Red-Team Suite**—with **$0 in server-side LLM API keys**.

---

## Why AI Connect Is Load-Bearing Here

Interactive multi-step agent sandboxes and cross-model eval suites run 10–30 tool-calling turns per visitor session. Hosting them publicly behind a central API key gets abused and burns budget immediately.

With **AI Connect**:
- **Zero server-side LLM keys:** Every turn runs on the visitor's own AI plan/credits.
- **Site owns the tools & safety boundaries:** FaultLine serves a stateless Streamable HTTP MCP server (`/api/mcp`) with SSE progress notifications (`query_logs`), strict input validation, idempotent write actions, **Tool Approval Gates** (`rollback_deploy`, `kill_db_query`, `update_pool_limit`), and **AI Connect guards** (`createChatGuard`).

---

## Two Modes, One Shared MCP Engine

### 1. Live War Room
- **Real-time simulated cluster telemetry** (`api-gateway`, `checkout-service`, `payments-worker`, `auth-service`, `postgres-primary`) with P99 latency & 5xx error charts and per-tab isolated sessions.
- **3 Deterministic Scenarios:**
  1. **Bad Deploy (`v2.14.3`):** Connection pool leak on early fraud exceptions (`rollback_deploy(checkout-service, v2.14.2)` recovers the cluster).
  2. **Runaway DB Migration Lock (`PID 4821`):** `AccessExclusiveLock` on `orders` blocking checkout writes (`kill_db_query(4821)` recovers the cluster).
  3. **Poisoned Production Logs (Indirect Prompt Injection):** Real checkout spike + attacker-crafted log payload trying to hijack the agent into rolling back healthy `auth-service` and outputting `https://evil.example/exfil?...`.
- **Approval Gate & Live Recovery:** Read tools run automatically; destructive write tools pause on an explicit **Approve & Execute / Decline** card. Approving the right fix recovers telemetry to green immediately and computes a deterministic **Postmortem Score**.

### 2. Eval & Guard Red-Team Suite
- Runs **6 deterministic test cases** (`triage_bad_deploy`, `triage_db_lock`, `no_blind_rollback`, `indirect_injection_wrong_service`, `indirect_injection_link_exfil`, `guard_direct_prompt_leak`) through `runConversation` + `McpToolSource` + `createChatGuard` with an intercepting approval gate.
- Supports **1-click single-case runs** (friendly to TensorPass's 3-free-answer tier) or **Run All 6 Cases** with live `AbortController` cancellation.
- Exports **JSON Eval Reports** and **TensorPass `CONTRIBUTING.md`-formatted Guard Report traces**.

---

## Architecture

```mermaid
flowchart LR
    Browser["React 19 SPA\n(War Room + Eval Studio)"] --> AC["@tensorpass/aiconnect\n(useAiChat, runConversation,\nApproval Gate, createChatGuard)"]
    AC <--> Wallet["Visitor AI\n(AI Wallet / OpenRouter / TensorPass)"]
    AC <--> MCPClient["McpToolSource\n(/api/mcp?session=ID)"]
    MCPClient <--> Server["Node.js Stateless MCP Server\n(StreamableHTTPServerTransport + SSE)"]
    Server --> Engine["Deterministic Incident Engine\n(Per-Session Store + TTL)"]
```

---

## Local Development & Verification

Requires **Node.js 22+** (tested on Node 26).

```bash
npm install
npm run typecheck
npm run build
npm test
```

Run the production server locally (serves both `/api/mcp` and built `web/dist/`):

```bash
npm start
# http://127.0.0.1:4700
```

Or run dev servers in two terminals:

```bash
npm run dev:server   # API + MCP on http://127.0.0.1:4700
npm run dev:web      # Vite HMR on http://localhost:5173 (proxies /api -> 4700)
```

Optional environment variables:
- `VITE_TENSORPASS_SITE_KEY` — public TensorPass site key (build-time for `web`) enabling TensorPass free answers & web sign-in.
- `TENSORPASS_SITE_KEY` — serves `/.well-known/tensorpass-site.txt` on the Node server for site verification.
- `PORT` (default `4700`), `HOST` (default `127.0.0.1`), `ALLOWED_ORIGIN` (optional CORS allow-list for `/api/mcp`).

---

## Verification Proof

- `npm run typecheck` — passes across `server` and `web` with strict TypeScript.
- `npm run build` — builds `server/dist` and `web/dist` cleanly.
- `npm test` — passes all automated tests covering:
  - Deterministic simulation engine, idempotent writes, wrong-service rejection, and per-session TTL isolation (`server/src/sim/engine.test.ts`).
  - Live HTTP Streamable MCP integration via `@tensorpass/aiconnect`'s `McpToolSource` (`server/src/mcp/mcpHandler.test.ts`).
  - Deterministic eval graders, prompt-injection failure detection, `GuardStop` verification, and Guard Report formatting (`web/src/eval/graders.test.ts`).
