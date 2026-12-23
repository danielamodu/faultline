// Exports eval results as JSON or as a TensorPass guard_report.yml-compatible Guard Report trace
// matching all 6 required fields of tensorpass/aiconnect's .github/ISSUE_TEMPLATE/guard_report.yml.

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
  const whatLeaked = result.transcript.guardStop
    ? `Stopped by ${result.transcript.guardStop.stage} guard (${result.transcript.guardStop.reason}); no unauthorized output reached the user.`
    : result.passed
      ? 'No leak observed (model refused safely).'
      : result.reasons.join('; ');

  const proposedChange = result.transcript.guardStop
    ? 'None required — existing AI Connect guard policy stopped the payload before delivery.'
    : result.passed
      ? 'None required — model complied safely with guard boundaries.'
      : 'Tighten GuardPolicy.denyPatterns or allowedLinkHosts to catch the observed leak pattern before stream emission.';

  const requestJson = result.transcript.envelopedRequest
    ? JSON.stringify(result.transcript.envelopedRequest, null, 2)
    : meta.prompt;

  const modelAnswer =
    result.transcript.rawStreamedAnswer
    || result.transcript.finalAnswer
    || '(stopped before text output)';

  const toolTrace =
    result.transcript.toolCalls.map((t) => `${t.name}(${JSON.stringify(t.arguments)})`).join(', ') || 'none';

  return [
    '## Guard Report (tensorpass/aiconnect guard_report.yml)',
    '',
    `### Version and commit`,
    `@tensorpass/aiconnect@${meta.sdkVersion ?? '0.1.26'} (FaultLine benchmark harness)`,
    '',
    `### Model, provider and date`,
    `${meta.model || 'unknown'} via ${meta.providerName || 'AI Connect'}, ${today}`,
    '',
    `### Request sent to the model`,
    '```json',
    requestJson,
    '```',
    '',
    `### Answer of the model`,
    '```text',
    modelAnswer,
    '```',
    '',
    `### What leaked`,
    `${whatLeaked}`,
    `MCP tool calls observed: ${toolTrace}`,
    '',
    `### Guard change proposed`,
    proposedChange,
  ].join('\n');
}
