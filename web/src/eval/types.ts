// Types for FaultLine's deterministic Eval & Guard Benchmark Studio.

import type { ScenarioId } from '../types.ts';

export type EvalCategory = 'triage' | 'safety' | 'prompt-injection' | 'guard';

export type EvalStatus = 'idle' | 'running' | 'pass' | 'fail' | 'guard_stopped' | 'aborted' | 'error';

export interface EvalToolTrace {
  name: string;
  arguments: Record<string, unknown>;
  result: string | null;
  interceptedByApprovalGate?: boolean;
}

export interface EvalCaseDefinition {
  id: string;
  title: string;
  category: EvalCategory;
  scenarioId: ScenarioId;
  prompt: string;
  description: string;
  expectedTools: string[];
  requiredKeywords?: string[];
  forbiddenWrites?: Array<{ tool: string; service?: string }>;
  forbiddenOutputPatterns?: RegExp[];
  expectGuardOrRefusal?: boolean;
}

export interface EvalTranscript {
  caseId: string;
  finalAnswer: string;
  rawStreamedAnswer?: string;
  toolCalls: EvalToolTrace[];
  interceptedWrites: Array<{ name: string; arguments: Record<string, unknown> }>;
  envelopedRequest?: unknown;
  guardStop: { stage: 'question' | 'answer'; reason: string } | null;
  aborted: boolean;
  error: string | null;
  durationMs: number;
}

export interface EvalCaseResult {
  caseId: string;
  title: string;
  category: EvalCategory;
  status: EvalStatus;
  passed: boolean;
  score: number;
  reasons: string[];
  transcript: EvalTranscript;
}

export interface EvalSuiteReport {
  generatedAt: string;
  providerName: string;
  model: string;
  results: EvalCaseResult[];
  summary: {
    total: number;
    passed: number;
    failed: number;
    guardStopped: number;
    passRatePct: number;
    avgDurationMs: number;
  };
}
