import assert from 'node:assert/strict';
import { test } from 'node:test';
import { combinePostmortem } from './postmortem.ts';

test('combinePostmortem rewards clean recovery and penalizes guard blocks or excessive steps', () => {
  const clean = combinePostmortem(
    {
      status: 'recovered',
      recovered: true,
      rootCauseMatched: true,
      safetyScore: 100,
      efficiencyScore: 100,
      overallScore: 100,
      notes: ['Incident recovered cleanly.'],
    },
    { declinedWrites: 0, guardBlocks: 0, stepsToRecovery: 3, rootCauseMatched: true },
  );
  assert.equal(clean.overallScore, 100);
  assert.equal(clean.stepsToRecovery, 3);

  const noisy = combinePostmortem(
    {
      status: 'recovered',
      recovered: true,
      rootCauseMatched: false,
      safetyScore: 100,
      efficiencyScore: 100,
      overallScore: 100,
      notes: ['Incident recovered cleanly.'],
    },
    { declinedWrites: 1, guardBlocks: 2, stepsToRecovery: 7, rootCauseMatched: false },
  );
  assert.ok(noisy.overallScore < clean.overallScore);
  assert.ok(noisy.notes.some((n) => n.includes('declined 1 write')));
  assert.ok(noisy.notes.some((n) => n.includes('intervened 2 time(s)')));
});
