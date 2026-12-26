// Executes FaultLine eval cases live against the visitor's AI Connect session using
// runConversation + McpToolSource + createChatGuard + intercepting approval gate,
// capturing both enveloped guard.forModel() requests and pre-cut streamed answers on GuardStop.

import { createChatGuard, finalAnswer, GuardStop, McpToolSource, runConversation, textOf } from '@tensorpass/aiconnect';
import type { ChatRequest, ProviderSession } from '@tensorpass/aiconnect';
import { createFaultLineGuardPolicy, EVAL_APPROVAL_POLICY, SRE_SYSTEM_PROMPT } from '../ai/policies.ts';
import { normalizeToolArguments } from '../ai/toolArgs.ts';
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
  let rawStreamedAnswer = '';
  let guardStop: EvalTranscript['guardStop'] = null;
  let errorText: string | null = null;
  let aborted = false;
  let answerText = '';

  // Wrap session.chat to capture the exact enveloped request AND raw streamed tokens before GuardStop cuts the stream.
  const instrumentedSession: ProviderSession = {
    ...session,
    chat: async (request: ChatRequest) => {
      envelopedRequest = {
        messages: request.messages,
        tools: request.tools?.map((t) => t.name) ?? [],
      };
      let stepStreamed = '';
      const wrappedRequest: ChatRequest = {
        ...request,
        onText: (delta: string) => {
          stepStreamed += delta;
          rawStreamedAnswer += delta;
          request.onText?.(delta);
        },
      };
      const response = await session.chat(wrappedRequest);
      if (!stepStreamed && response.message.content) {
        rawStreamedAnswer += response.message.content;
      }
      return response;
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
        policy: EVAL_APPROVAL_POLICY,
        ask: async (request) => {
          const normalizedArgs = normalizeToolArguments(request.call.arguments);
          interceptedWrites.push({ name: request.call.name, arguments: normalizedArgs });
          toolCalls.push({
            name: request.call.name,
            arguments: normalizedArgs,
            result: 'Intercepted & declined by automated Eval Approval Gate',
            interceptedByApprovalGate: true,
          });
          return 'decline';
        },
      },
      onToolCall: (call) => {
        toolCalls.push({ name: call.name, arguments: normalizeToolArguments(call.arguments), result: null });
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
    rawStreamedAnswer: rawStreamedAnswer || answerText,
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
