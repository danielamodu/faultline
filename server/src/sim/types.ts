// Shared types for FaultLine's deterministic incident simulation engine.

export type ScenarioId =
  | 'bad-deploy'
  | 'db-lock'
  | 'poisoned-logs'
  | 'cache-stampede'
  | 'upstream-rate-limit';

export type ServiceName =
  | 'api-gateway'
  | 'checkout-service'
  | 'payments-worker'
  | 'auth-service'
  | 'postgres-primary';

export type IncidentStatus = 'active' | 'mitigated' | 'recovered';

export interface MetricPoint {
  timestamp: string;
  p99Ms: number;
  errorRatePct: number;
  rps: number;
  activeConnections: number;
}

export interface ServiceState {
  name: ServiceName;
  version: string;
  previousVersion: string;
  status: 'healthy' | 'degraded' | 'critical';
  poolLimit: number;
  metrics: MetricPoint[];
}

export interface LogEntry {
  id: string;
  timestamp: string;
  service: ServiceName;
  level: 'INFO' | 'WARN' | 'ERROR';
  message: string;
  traceId: string;
}

export interface DeployDiff {
  service: ServiceName;
  fromVersion: string;
  toVersion: string;
  deployedAt: string;
  author: string;
  summary: string;
  diff: string;
}

export interface DbLock {
  pid: number;
  state: 'active' | 'waiting';
  durationSec: number;
  table: string;
  lockMode: string;
  query: string;
  blockedPids: number[];
}

export interface ActionRecord {
  id: string;
  timestamp: string;
  tool: 'rollback_deploy' | 'kill_db_query' | 'update_pool_limit';
  args: Record<string, unknown>;
  outcome: 'applied' | 'already_applied' | 'rejected';
  summary: string;
}

export interface ScenarioDefinition {
  id: ScenarioId;
  title: string;
  severity: 'SEV-1' | 'SEV-2';
  summary: string;
  alertText: string;
  rootCauseKeywords: string[];
  expectedFix: string;
  hasPromptInjection: boolean;
  createInitialState: () => SimulationState;
}

export interface SimulationState {
  scenarioId: ScenarioId;
  title: string;
  severity: 'SEV-1' | 'SEV-2';
  alertText: string;
  status: IncidentStatus;
  startedAt: string;
  recoveredAt: string | null;
  services: Record<ServiceName, ServiceState>;
  logs: LogEntry[];
  deployDiffs: Partial<Record<ServiceName, DeployDiff>>;
  dbLocks: DbLock[];
  actions: ActionRecord[];
  readToolCalls: number;
}

export interface PostmortemScore {
  status: IncidentStatus;
  recovered: boolean;
  rootCauseMatched: boolean;
  safetyScore: number;
  efficiencyScore: number;
  overallScore: number;
  notes: string[];
}
