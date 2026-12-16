/**
 * Protocol and port model shared by security groups, NACLs and ELB health checks.
 *
 * Public API:
 *  - `ALL_PROTOCOLS`                    — the `-1` "all traffic" sentinel
 *  - `ProtocolName`                     — `'all' | 'tcp' | 'udp' | 'icmp' | 'icmpv6'`
 *  - `PROTOCOLS`                        — the list a protocol select renders
 *  - `parseProtocol(value)`             — name or IANA number → `ProtocolName | null`
 *  - `protocolNumber(name)`             — name → IANA number (`-1` for all)
 *  - `protocolLabel(name)`              — `'TCP'`, `'All traffic'`, …
 *  - `portInRange(port, from, to)`      — `-1 / -1` means every port
 *  - `portRangeOverlaps(a, b)`          — do two rules cover a shared port?
 *  - `protocolMatches(rule, packet)`    — does a rule admit this packet?
 *  - `formatRule(rule, preposition?, peer?)` → `TCP 443 from 0.0.0.0/0`
 *
 * ICMP is modelled the AWS way: type and code rather than ports, with `-1`
 * meaning "any". A rule that only names a protocol (no ports) matches every
 * port of that protocol, which is what `aws ec2 describe-security-groups`
 * reports for an all-ports rule.
 */
import { formatPortRange } from '@lib/format';

/** The IANA "all protocols" sentinel AWS accepts in a security-group rule. */
export const ALL_PROTOCOLS = -1;
/** Any port / any ICMP type. */
export const ALL_PORTS = -1;

export type ProtocolName = 'all' | 'tcp' | 'udp' | 'icmp' | 'icmpv6';

/** How a protocol's traffic is addressed: by port, by ICMP type, or not at all. */
export type ProtocolKind = 'port' | 'icmp' | 'any';

export interface ProtocolInfo {
  readonly name: ProtocolName;
  readonly label: string;
  readonly number: number;
  readonly kind: ProtocolKind;
}

export const PROTOCOLS: readonly ProtocolInfo[] = [
  { name: 'all', label: 'All traffic', number: ALL_PROTOCOLS, kind: 'any' },
  { name: 'tcp', label: 'TCP', number: 6, kind: 'port' },
  { name: 'udp', label: 'UDP', number: 17, kind: 'port' },
  { name: 'icmp', label: 'ICMP', number: 1, kind: 'icmp' },
  { name: 'icmpv6', label: 'ICMPv6', number: 58, kind: 'icmp' },
];

const BY_NAME = new Map<string, ProtocolInfo>(PROTOCOLS.map((entry) => [entry.name, entry]));
const BY_NUMBER = new Map<number, ProtocolInfo>(PROTOCOLS.map((entry) => [entry.number, entry]));

function protocolInfo(name: ProtocolName): ProtocolInfo {
  const info = BY_NAME.get(name);
  // Exhaustive: `ProtocolName` is exactly the set above.
  return info ?? { name: 'all', label: 'All traffic', number: ALL_PROTOCOLS, kind: 'any' };
}

/** Name (`tcp`, `TCP`), IANA number (`6` or `"6"`) or `all`/`-1` → protocol. */
export function parseProtocol(value: string | number): ProtocolName | null {
  if (typeof value === 'number') {
    if (!Number.isInteger(value)) return null;
    return BY_NUMBER.get(value)?.name ?? null;
  }
  const trimmed = value.trim().toLowerCase();
  if (trimmed.length === 0) return null;
  const named = BY_NAME.get(trimmed);
  if (named) return named.name;
  if (!/^-?\d+$/.test(trimmed)) return null;
  return BY_NUMBER.get(Number(trimmed))?.name ?? null;
}

export function protocolNumber(name: ProtocolName): number {
  return protocolInfo(name).number;
}

export function protocolLabel(name: ProtocolName): string {
  return protocolInfo(name).label;
}

export function protocolKind(name: ProtocolName): ProtocolKind {
  return protocolInfo(name).kind;
}

export interface PortRange {
  readonly from: number;
  readonly to: number;
}

/** True when the rule's from/to pair means "every port". */
export function isAllPorts(from: number | undefined, to: number | undefined): boolean {
  const start = from ?? ALL_PORTS;
  const end = to ?? ALL_PORTS;
  return start === ALL_PORTS || (start === 0 && end === 65_535);
}

/**
 * Port containment, inclusive of both ends. `-1 / -1` matches every port.
 * An inverted range (`from > to`) is normalised instead of silently failing.
 */
export function portInRange(port: number, from: number, to: number): boolean {
  if (!Number.isInteger(port) || port < 0 || port > 65_535) return false;
  if (!Number.isInteger(from) || !Number.isInteger(to)) return false;
  if (from === ALL_PORTS && to === ALL_PORTS) return true;
  const start = from === ALL_PORTS ? 0 : from;
  const end = to === ALL_PORTS ? 65_535 : to;
  const low = Math.min(start, end);
  const high = Math.max(start, end);
  if (low < 0 || high > 65_535) return false;
  return port >= low && port <= high;
}

/** True when two port ranges cover at least one shared port. */
export function portRangeOverlaps(a: PortRange, b: PortRange): boolean {
  const normalise = (range: PortRange): PortRange => {
    const from = range.from === ALL_PORTS ? 0 : range.from;
    const to = range.to === ALL_PORTS ? 65_535 : range.to;
    return { from: Math.min(from, to), to: Math.max(from, to) };
  };
  const first = normalise(a);
  const second = normalise(b);
  return first.from <= second.to && second.from <= first.to;
}

/** The protocol half of a security-group, NACL or health-check rule. */
export interface ProtocolRange {
  readonly protocol: ProtocolName;
  readonly fromPort?: number;
  readonly toPort?: number;
  readonly icmpType?: number;
  readonly icmpCode?: number;
}

/** One packet as it arrives at a component under evaluation. */
export interface PacketDescriptor {
  readonly protocol: ProtocolName;
  readonly port?: number;
  readonly icmpType?: number;
  readonly icmpCode?: number;
}

/**
 * Does the rule admit the packet? An `all` rule admits everything; a TCP/UDP
 * rule with no ports admits every port; an ICMP rule with no type admits every
 * type. A specific ICMP code is only checked when the rule names one.
 */
export function protocolMatches(rule: ProtocolRange, packet: PacketDescriptor): boolean {
  if (rule.protocol === 'all') return true;
  if (rule.protocol !== packet.protocol) return false;

  const kind = protocolKind(rule.protocol);
  if (kind === 'port') {
    if (isAllPorts(rule.fromPort, rule.toPort)) return true;
    if (packet.port === undefined) return false;
    const from = rule.fromPort ?? ALL_PORTS;
    const to = rule.toPort ?? (rule.fromPort ?? ALL_PORTS);
    return portInRange(packet.port, from, to);
  }

  if (kind === 'icmp') {
    const type = rule.icmpType ?? ALL_PORTS;
    const code = rule.icmpCode ?? ALL_PORTS;
    if (type === ALL_PORTS) return true;
    if (packet.icmpType === undefined) return false;
    if (packet.icmpType !== type) return false;
    if (code === ALL_PORTS) return true;
    return packet.icmpCode === code;
  }

  return false;
}

/**
 * Human description in the console's voice: `TCP 443 from 0.0.0.0/0`,
 * `All traffic from sg-0abc123`, `ICMP type 8 from 10.0.0.0/16`.
 */
export function formatRule(
  rule: ProtocolRange,
  preposition: 'from' | 'to' = 'from',
  peer?: string,
): string {
  const peerText = peer && peer.length > 0 ? ` ${preposition} ${peer}` : '';

  if (rule.protocol === 'all') return `All traffic${peerText}`;

  const label = protocolLabel(rule.protocol);

  if (protocolKind(rule.protocol) === 'icmp') {
    const type = rule.icmpType ?? ALL_PORTS;
    const code = rule.icmpCode ?? ALL_PORTS;
    if (type === ALL_PORTS) return `${label} all types${peerText}`;
    return code === ALL_PORTS
      ? `${label} type ${type}${peerText}`
      : `${label} type ${type} code ${code}${peerText}`;
  }

  if (isAllPorts(rule.fromPort, rule.toPort)) return `${label} all ports${peerText}`;

  const from = rule.fromPort ?? ALL_PORTS;
  const to = rule.toPort ?? from;
  const ports = formatPortRange(from, to);
  return `${label} ${ports === 'all' ? 'all ports' : ports}${peerText}`;
}
