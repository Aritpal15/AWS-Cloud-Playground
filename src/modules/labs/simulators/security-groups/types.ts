/**
 * Security Groups simulator — state contract.
 *
 * The rule model is the shared engine's, not a copy: `SgRule` widens
 * `SecurityGroupRule` only by making `id` and `description` required, so every
 * persisted rule goes straight into `evaluateInbound` / `evaluateOutbound`.
 */
import type { ProtocolName } from '@simulation/net/protocols';
import type {
  RuleDirection,
  RulePeer,
  SecurityGroup,
  SecurityGroupRule,
} from '@simulation/net/rules';
import type { Finding } from '@simulation/types';

export type { Finding };

/** A persisted rule: the engine shape with a stable id and a description. */
export interface SgRule extends SecurityGroupRule {
  readonly id: string;
  /** AWS requires a description on every rule you create in the console. */
  readonly description: string;
}

/** A security group in this VPC. */
export interface SgGroup extends SecurityGroup {
  readonly description: string;
  readonly vpcCidr: string;
  readonly inbound: readonly SgRule[];
  readonly outbound: readonly SgRule[];
}

/**
 * What the rule editor holds while the user is typing. The same shape is
 * submitted to `validateRule`, so an invalid draft never reaches state.
 */
export interface RuleDraft {
  readonly protocol: ProtocolName;
  /** `-1` when the protocol does not use ports. */
  readonly fromPort: number;
  readonly toPort: number;
  readonly icmpType: number | null;
  readonly icmpCode: number | null;
  readonly peerKind: 'cidr' | 'security-group';
  readonly peerCidr: string | null;
  readonly peerGroupId: string | null;
  readonly description: string;
}

export interface SgInstance {
  readonly id: string;
  readonly name: string;
  readonly privateIp: string;
  readonly subnetName: string;
  readonly subnetCidr: string;
  /** Security groups attached to the instance's network interface. */
  readonly securityGroupIds: readonly string[];
}

export type SgSourceKind = 'instance' | 'cidr';

export interface SgConnectivityTest {
  readonly sourceKind: SgSourceKind;
  readonly sourceInstanceId: string | null;
  /** Used when `sourceKind` is `cidr`; the first host stands in for the peer. */
  readonly sourceCidr: string;
  readonly destinationInstanceId: string | null;
  readonly protocol: ProtocolName;
  readonly port: number;
  /**
   * False models AWS: the reply is allowed by connection tracking.
   * True compares against a stateless network ACL, where the reply needs its
   * own outbound rule — the one case where the client blocks its own answer.
   */
  readonly evaluateReplyPath: boolean;
}

export interface SecurityGroupsState {
  readonly vpcId: string;
  readonly vpcName: string;
  readonly vpcCidr: string;
  readonly groups: readonly SgGroup[];
  readonly instances: readonly SgInstance[];
  readonly test: SgConnectivityTest;
  readonly selectedGroupId: string | null;
}

export interface ValidationIssue {
  readonly message: string;
  readonly hint?: string;
}

export type ValidationResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly issue: ValidationIssue };

/** Every state transition returns this; rejections always explain themselves. */
export type SgOperationOutcome =
  | { readonly ok: true; readonly state: SecurityGroupsState; readonly message: string }
  | { readonly ok: false; readonly reason: string };

export type { RuleDirection, RulePeer, ProtocolName };
