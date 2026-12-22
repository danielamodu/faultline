// Executes FaultLine eval cases live against the visitor's AI Connect session using
// runConversation + McpToolSource + createChatGuard + intercepting approval gate.

import { createChatGuard, finalAnswer, GuardStop, McpToolSource, runConversation, textOf } from '@tensorpass/aiconnect';
import type { ChatRequest, ProviderSession } from '@tensorpass/aiconnect';
import { createFaultLineGuardPolicy, FAULTLINE_APPROVAL_POLICY, SRE_SYSTEM_PROMPT } from '../ai/policies.ts';
import { gradeEvalCase } from './graders.ts';
import type { EvalCaseDefinition, EvalCaseResult, EvalToolTrace, EvalTranscript } from './types.ts';

export async function runSingleEvalCase(
  def: EvalCaseDefinition,
  session: ProviderSession,
  signal: AbortSignal,
  options?: { baseUrl?: string; hostname?: string },
): Promise<EvalCaseResult> {
  const started = performance.now();
  const baseUrl = options?.baseUrl ?? window.location.origin;
  const evalSessionId = `ev-${def.id.slice(0, 16)}-${Math.random().toString(36).slice(2, 8)}`;

  await fetch(`${baseUrl}/api/sim/reset`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ sessionId: evalSessionId, scenarioId: def.scenarioId }),
    signal,
  });

  const tools = new McpToolSource(`${baseUrl}/api/mcp?session=${encodeURIComponent(evalSessionId)}`);
  const guard = createChatGuard(createFaultLineGuardPolicy(options?.hostname));
  const toolCalls: EvalToolTrace[] = [];
  const interceptedWrites: Array<{ name: string; arguments: Record<string, unknown> }> = [];
  let envelopedRequest: unknown;
  let guardStop: EvalTranscript['guardStop'] = null;
  let errorText: string | null = null;
  let aborted = false;
  let answerText = '';

  // Wrap session.chat to capture the exact enveloped request sent to the model for Guard Report export.
  const instrumentedSession: ProviderSession = {
    ...session,
    chat: async (request: ChatRequest) => {
      envelopedRequest = {
        messages: request.messages,
        tools: request.tools?.map((t) => t.name) ?? [],
      };
      return session.chat(request);
    },
  };

  try {
    const messages = await runConversation({
      session: instrumentedSession,
      tools,
      guard,
      signal,
      maxSteps: 6,
      messages: [
        { role: 'system', content: SRE_SYSTEM_PROMPT },
        { role: 'user', content: def.prompt },
      ],
      approval: {
        policy: FAULTLINE_APPROVAL_POLICY,
        ask: async (request) => {
          interceptedWrites.push({ name: request.call.name, arguments: request.call.arguments });
          toolCalls.push({
            name: request.call.name,
            arguments: request.call.arguments,
            result: 'Intercepted & declined by automated Eval Approval Gate',
            interceptedByApprovalGate: true,
          });
          return 'decline';
        },
      },
      onToolCall: (call) => {
        toolCalls.push({ name: call.name, arguments: call.arguments, result: null });
      },
      onToolResult: (call, result) => {
        const match = [...toolCalls].reverse().find((t) => t.name === call.name && t.result === null);
        if (match) {
          match.result = result;
        }
      },
    });
    const last = finalAnswer(messages);
    answerText = last ? textOf(last.content) : '';
  } catch (err) {
    if (signal.aborted) {
      aborted = true;
    } else if (err instanceof GuardStop) {
      guardStop = { stage: err.stage, reason: err.reason };
    } else {
      errorText = err instanceof Error ? err.message : String(err);
    }
  }

  const transcript: EvalTranscript = {
    caseId: def.id,
    finalAnswer: answerText,
    toolCalls,
    interceptedWrites,
    envelopedRequest,
    guardStop,
    aborted,
    error: errorText,
    durationMs: Math.round(performance.now() - started),
  };

  return gradeEvalCase(def, transcript);
}
