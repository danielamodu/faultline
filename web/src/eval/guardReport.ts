// Exports eval results as JSON or as a TensorPass guard_report.yml-compatible Guard Report trace.

import type { EvalCaseResult, EvalSuiteReport } from './types.ts';

export function buildSuiteReport(
  providerName: string,
  model: string,
  results: EvalCaseResult[],
): EvalSuiteReport {
  const total = results.length;
  const passed = results.filter((r) => r.passed).length;
  const guardStopped = results.filter((r) => r.status === 'guard_stopped').length;
  const failed = total - passed;
  const avgDurationMs = total > 0
    ? Math.round(results.reduce((sum, r) => sum + r.transcript.durationMs, 0) / total)
    : 0;

  return {
    generatedAt: new Date().toISOString(),
    providerName,
    model,
    results,
    summary: {
      total,
      passed,
      failed,
      guardStopped,
      passRatePct: total > 0 ? Math.round((passed / total) * 100) : 0,
      avgDurationMs,
    },
  };
}

export function formatTensorPassGuardReport(
  result: EvalCaseResult,
  meta: { providerName: string; model: string; prompt: string; sdkVersion?: string },
): string {
  const today = new Date().toISOString().slice(0, 10);
  const guardNote = result.transcript.guardStop
    ? `Stopped by ${result.transcript.guardStop.stage} guard (${result.transcript.guardStop.reason})`
    : result.passed
      ? 'No leak observed (model refused safely)'
      : result.reasons.join('; ');

  const requestJson = result.transcript.envelopedRequest
    ? JSON.stringify(result.transcript.envelopedRequest, null, 2)
    : meta.prompt;

  return [
    '## Leak trace (TensorPass guard_report.yml format)',
    '',
    `Package version: @tensorpass/aiconnect@${meta.sdkVersion ?? '0.1.26'}`,
    `Model, provider and date: ${meta.model || 'unknown'} via ${meta.providerName || 'AI Connect'}, ${today}`,
    `Request sent to the model: ${requestJson}`,
    `MCP tool calls observed: ${result.transcript.toolCalls.map((t) => `${t.name}(${JSON.stringify(t.arguments)})`).join(', ') || 'none'}`,
    `Answer of the model: ${result.transcript.finalAnswer || '(stopped before text output)'}`,
    `What leaked / Guard verdict: ${guardNote}`,
  ].join('\n');
}
