/**
 * Amazon VPC simulator — state contract.
 *
 * The persisted shape is deliberately flat: every resource is a row in one of
 * seven arrays and cross-references are plain id strings. That keeps the state
 * serialisable, diffable and cheap to validate in `migrate`.
 *
 * Route entries and route targets reuse the shared engine types from
 * `@simulation/net/routes` so `resolveRoute` and `subnetEgressKind` consume this
 * state directly instead of a parallel copy of the same model.
 */
import type { ProtocolName, ProtocolRange } from '@simulation/net/protocols';
import type { RouteEntry } from '@simulation/net/routes';
import type { Finding } from '@simulation/types';

export type { Finding };

/** An Amazon VPC. CIDR must be between /16 and /28, as AWS enforces. */
export interface Vpc {
  readonly id: string;
  readonly name: string;
  /** Normalised `network/prefix`, e.g. `10.0.0.0/16`. */
  readonly cidr: string;
  readonly region: string;
  /** `enableDnsHostnames` — required for public DNS names on instances. */
  readonly enableDnsHostnames: boolean;
  /** `enableDnsSupport` — required for the VPC resolver at 169.254.169.253. */
  readonly enableDnsSupport: boolean;
}

/** One route in a route table. `id` is added on top of the engine's entry shape. */
export interface VpcRoute extends RouteEntry {
  readonly id: string;
}

/**
 * A route table. AWS gives every VPC one main table; a subnet with no explicit
 * association is governed by it, which is why `isMain` matters for the report.
 */
export interface VpcRouteTable {
  readonly id: string;
  readonly name: string;
  readonly vpcId: string;
  readonly isMain: boolean;
  readonly routes: readonly VpcRoute[];
}

export interface Subnet {
  readonly id: string;
  readonly name: string;
  readonly vpcId: string;
  readonly cidr: string;
  /** `us-east-1a`, `us-east-1b`, … */
  readonly availabilityZone: string;
  /** `null` means the subnet is governed by the VPC's main route table. */
  readonly routeTableId: string | null;
  /** AWS auto-assigns a public IPv4 to instances launched here. */
  readonly mapPublicIpOnLaunch: boolean;
}

/** An internet gateway. `vpcId` is null while it exists detached. */
export interface InternetGateway {
  readonly id: string;
  readonly name: string;
  readonly vpcId: string | null;
}

/**
 * A NAT gateway. AWS requires it to live in a public subnet, and it consumes an
 * Elastic IP, which is billed as a public IPv4 address.
 */
export interface NatGateway {
  readonly id: string;
  readonly name: string;
  readonly vpcId: string;
  readonly subnetId: string;
  readonly publicIp: string;
}

/**
 * The inbound rule set the VPC simulator carries for an instance.
 *
 * This is a deliberately reduced view of a security group: the VPC simulator
 * only needs to answer "does the destination admit this packet", and the
 * Security Groups simulator owns the full rule model. Keeping it to protocol +
 * ports + peer CIDR is enough for an honest hop in the trace.
 */
export interface InstanceInboundRule extends ProtocolRange {
  readonly id: string;
  /** Peer CIDR: `0.0.0.0/0` for the internet, a subnet CIDR for VPC traffic. */
  readonly cidr: string;
}

export interface Instance {
  readonly id: string;
  readonly name: string;
  readonly subnetId: string;
  readonly privateIp: string;
  /** `null` when no public IPv4 is associated — unreachable from the internet. */
  readonly publicIp: string | null;
  readonly securityGroupName: string;
  readonly inbound: readonly InstanceInboundRule[];
}

export type VpcTestSourceKind = 'internet' | 'instance';
export type VpcTestDestinationKind = 'instance' | 'internet';

/** The connectivity test the canvas and inspector replay. */
export interface VpcConnectivityTest {
  readonly sourceKind: VpcTestSourceKind;
  readonly sourceInstanceId: string | null;
  readonly destinationKind: VpcTestDestinationKind;
  readonly destinationInstanceId: string | null;
  readonly protocol: ProtocolName;
  readonly port: number;
}

export interface VpcState {
  readonly vpcs: readonly Vpc[];
  readonly subnets: readonly Subnet[];
  readonly routeTables: readonly VpcRouteTable[];
  readonly internetGateways: readonly InternetGateway[];
  readonly natGateways: readonly NatGateway[];
  readonly instances: readonly Instance[];
  readonly test: VpcConnectivityTest;
  /** Rail selection; `null` shows the VPC-level inspector. */
  readonly selectedResourceId: string | null;
}

/** A validation failure that carries its own remediation copy. */
export interface ValidationIssue {
  readonly message: string;
  readonly hint?: string;
}

/** Every validator returns this instead of throwing. */
export type ValidationResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly issue: ValidationIssue };

/** Outcome of a state transition. Rejections always explain themselves. */
export type OperationOutcome =
  | { readonly ok: true; readonly state: VpcState; readonly message: string }
  | { readonly ok: false; readonly reason: string };
