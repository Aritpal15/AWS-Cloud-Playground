/**
 * Core simulation contracts.
 *
 * Every simulator in `src/modules/simulators/<id>` implements
 * `SimulatorDefinition` and is registered in `src/modules/simulators/registry.ts`.
 * Nothing in this file may import from a simulator: these contracts point one
 * way only so modules stay independently maintainable.
 */
import type { ComponentType } from 'react';

export type SimulatorId = 's3' | 'ec2' | 'vpc' | 'iam' | 'elb' | 'security-groups';

export type AwsServiceId =
  | 's3'
  | 'ec2'
  | 'vpc'
  | 'iam'
  | 'elb'
  | 'security-groups'
  | 'cloudfront'
  | 'route-53'
  | 'lambda'
  | 'rds'
  | 'dynamodb'
  | 'cloudwatch'
  | 'acm'
  | 'kms'
  | 'sqs'
  | 'sns'
  | 'ecs'
  | 'eks';

/** How serious a finding is. `good` marks a verified-correct configuration. */
export type Severity = 'critical' | 'high' | 'medium' | 'low' | 'info' | 'good';

/** Which engineering concern a finding belongs to. Drives grouping and icons. */
export type FindingArea =
  | 'security'
  | 'connectivity'
  | 'permission'
  | 'durability'
  | 'availability'
  | 'cost'
  | 'configuration';

/** A machine-checkable value that justifies a finding. Shown, never hidden. */
export interface Evidence {
  readonly label: string;
  readonly value: string;
}

export interface Finding {
  /** Stable id: `<simulator>:<concern>:<resourceName>`, unique within a report. */
  readonly id: string;
  readonly area: FindingArea;
  readonly severity: Severity;
  /** One sentence stating what is true. Sentence case, no trailing period. */
  readonly title: string;
  /** Why it is true, in AWS terms. Two to four sentences. */
  readonly detail: string;
  /** The concrete change that resolves it, if it can be resolved. */
  readonly fix?: string;
  /** Display name of the resource the finding is about. */
  readonly resourceName?: string;
  readonly evidence?: readonly Evidence[];
  /** Optional deep link to the authoritative AWS documentation page. */
  readonly docsUrl?: string;
}

export interface Metric {
  readonly id: string;
  readonly label: string;
  readonly value: string;
  readonly hint?: string;
}

/** One hop in a connectivity, permission or health-check explanation. */
export interface TraceStep {
  readonly step: number;
  readonly verdict: 'allow' | 'deny' | 'skip' | 'error';
  /** Where the decision happened, e.g. `Security group sg-web inbound`. */
  readonly source: string;
  /** What was evaluated, in plain language. */
  readonly detail: string;
}

export interface TraceResult {
  readonly outcome: 'allow' | 'deny';
  readonly summary: string;
  readonly steps: readonly TraceStep[];
}

/** The verdict every simulator produces after each state change. */
export interface SimulationResult {
  /** One sentence summarising the state of the design. Sentence case. */
  readonly headline: string;
  readonly findings: readonly Finding[];
  readonly metrics: readonly Metric[];
  readonly evaluatedAt: string;
}

export type OperationStatus = 'applied' | 'rejected' | 'denied' | 'pending';

/** An entry in a simulator's activity log — the audit trail users read. */
export interface OperationRecord {
  readonly id: string;
  /** ISO-8601 timestamp. */
  readonly at: string;
  /** Imperative, past tense: `Created bucket`, `Deleted rule`, `Allow HTTP`. */
  readonly label: string;
  readonly status: OperationStatus;
  readonly detail?: string;
}

export interface SimulatorMeta {
  readonly id: SimulatorId;
  readonly serviceId: AwsServiceId;
  /** Full product name, e.g. `Amazon Simple Storage Service`. */
  readonly title: string;
  /** Short label used in dense navigation, e.g. `S3`. */
  readonly shortTitle: string;
  /** One line explaining what you practise here. Sentence case, no period. */
  readonly tagline: string;
  /** Two to three sentences on what the simulator models and what it does not. */
  readonly description: string;
  readonly difficulty: 'foundation' | 'intermediate' | 'advanced';
  readonly estimatedMinutes: number;
  /** What the user can actually operate, e.g. `Buckets`, `Versioning`. */
  readonly capabilities: readonly string[];
  /** Service id of the AWS service library entry this simulator teaches. */
  readonly libraryServiceId: AwsServiceId;
}

export interface SimulatorDefinition<TState> extends SimulatorMeta {
  /** Bumped whenever the persisted shape changes; migrations must be pure. */
  readonly schemaVersion: number;
  /** Fresh, content-rich starting state. Never an empty canvas. */
  createState(): TState;
  /**
   * Validate and coerce untrusted persisted data. Returns `null` when the data
   * cannot be trusted — the workspace then offers a reset instead of crashing.
   */
  migrate(raw: unknown, fromVersion: number): TState | null;
  /** Pure function: same state always yields the same report. */
  evaluate(state: TState): SimulationResult;
  /** Lazily loaded workspace UI for this simulator. */
  readonly Workspace: ComponentType<SimulatorWorkspaceProps<TState>>;
}

/** Props every simulator workspace receives from the Lab shell. */
export interface SimulatorWorkspaceProps<TState> {
  readonly state: TState;
  /** Replace the whole state. History and persistence live in the shell. */
  readonly onChange: (next: TState) => void;
  /**
   * Append an audit entry. The shell owns the log so every simulator records
   * operations the same way.
   */
  readonly onOperation: (record: Omit<OperationRecord, 'id' | 'at'>) => void;
  /** True when the viewport is below the `md` breakpoint. */
  readonly isCompact: boolean;
}
