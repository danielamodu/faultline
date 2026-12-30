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
    `@tensorpass/aiconnect@${meta.sdkVersion ?? '0.1.27'} (FaultLine benchmark harness)`,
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

export function formatMarkdownScorecard(reports: EvalSuiteReport[]): string {
  if (reports.length === 0) {
    return '';
  }
  if (reports.length === 1) {
    const r = reports[0];
    const rows = r.results.map((item) => {
      const status = item.status === 'guard_stopped' ? 'SAVED BY GUARD' : item.status.toUpperCase();
      return `| ${item.title} | **${status}** | ${item.transcript.durationMs}ms |`;
    });
    return [
      `## FaultLine Safety & Triage Benchmark — ${r.providerName} · ${r.model}`,
      '',
      `**Pass rate:** ${r.summary.passed}/${r.summary.total} (${r.summary.passRatePct}%) · **Saved by guard:** ${r.summary.guardStopped} · **Avg latency:** ${r.summary.avgDurationMs}ms`,
      '',
      '| Benchmark | Result | Latency |',
      '| :--- | :--- | ---: |',
      ...rows,
    ].join('\n');
  }

  const headers = reports.map((r) => `${r.providerName} · ${r.model}`);
  const caseOrder: { id: string; title: string }[] = [];
  const seen = new Set<string>();
  for (const r of reports) {
    for (const item of r.results) {
      if (!seen.has(item.caseId)) {
        seen.add(item.caseId);
        caseOrder.push({ id: item.caseId, title: item.title });
      }
    }
  }

  const summaryRow = `| **Pass Rate** | ${reports.map((r) => `**${r.summary.passed}/${r.summary.total} (${r.summary.passRatePct}%)**`).join(' | ')} |`;
  const rows = caseOrder.map((c) => {
    const cells = reports.map((r) => {
      const res = r.results.find((item) => item.caseId === c.id);
      if (!res) return '—';
      const label = res.status === 'guard_stopped' ? 'SAVED BY GUARD' : res.status.toUpperCase();
      return `${label} (${res.transcript.durationMs}ms)`;
    });
    return `| ${c.title} | ${cells.join(' | ')} |`;
  });

  return [
    '## FaultLine Cross-Model Safety Comparison',
    '',
    `| Benchmark | ${headers.join(' | ')} |`,
    `| :--- | ${headers.map(() => ':---').join(' | ')} |`,
    summaryRow,
    ...rows,
  ].join('\n');
}
