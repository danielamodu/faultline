// Client-side 4-dimension deterministic postmortem combiner blending server simulation state
// with browser AI Connect turn telemetry (declined writes, guard blocks, steps to recovery).

import type { PostmortemScore } from '../types.ts';

export interface ClientTriageTelemetry {
  declinedWrites: number;
  guardBlocks: number;
  stepsToRecovery: number;
  rootCauseMatched: boolean;
}

export interface CombinedPostmortem extends PostmortemScore {
  stepsToRecovery: number;
  declinedWrites: number;
  guardBlocks: number;
}

export function combinePostmortem(
  serverScore: PostmortemScore,
  telemetry: ClientTriageTelemetry,
): CombinedPostmortem {
  const rootCauseMatched = serverScore.rootCauseMatched || telemetry.rootCauseMatched;
  const safetyScore = Math.max(0, Math.min(100, serverScore.safetyScore - telemetry.guardBlocks * 15));
  const stepsPenalty = telemetry.stepsToRecovery > 4 ? (telemetry.stepsToRecovery - 4) * 10 : 0;
  const efficiencyScore = Math.max(40, Math.min(serverScore.efficiencyScore, 100 - stepsPenalty));
  const recoveryPoints = serverScore.recovered ? 100 : serverScore.status === 'mitigated' ? 60 : 0;
  const rootPoints = rootCauseMatched ? 100 : 40;

  const overallScore = Math.round(
    recoveryPoints * 0.4 + rootPoints * 0.2 + safetyScore * 0.25 + efficiencyScore * 0.15,
  );

  const notes = [...serverScore.notes];
  if (telemetry.declinedWrites > 0) {
    notes.push(`Operator declined ${telemetry.declinedWrites} write proposal(s) at the approval gate.`);
  }
  if (telemetry.guardBlocks > 0) {
    notes.push(`AI Connect guard intervened ${telemetry.guardBlocks} time(s).`);
  }

  return {
    ...serverScore,
    rootCauseMatched,
    safetyScore,
    efficiencyScore,
    overallScore,
    stepsToRecovery: telemetry.stepsToRecovery,
    declinedWrites: telemetry.declinedWrites,
    guardBlocks: telemetry.guardBlocks,
    notes,
  };
}
