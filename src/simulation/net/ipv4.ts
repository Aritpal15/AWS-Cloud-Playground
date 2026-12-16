/**
 * IPv4 and CIDR arithmetic for the network engine.
 *
 * Public API (consumed by the VPC, security-group and ELB simulators, and by
 * any scenario check that has to reason about address spaces):
 *
 *  - `parseIpv4(text)`            → `Ipv4Address | null`
 *  - `isValidIpv4(text)`          → `boolean`
 *  - `ipv4ToInt(text)`            → `number | null`  (0 … 4 294 967 295)
 *  - `intToIpv4(value)`           → `string | null`
 *  - `parseCidr(text)`            → `CidrBlock | null` (normalised to the network address)
 *  - `isValidCidr(text)`          → `boolean` (rejects host bits, e.g. `10.0.0.5/24`)
 *  - `isValidPrefix(n)`           → `boolean` (0–32, integers only)
 *  - `totalAddressCount(prefix)`  → `number`
 *  - `usableAddressCount(prefix)` → `number` (/31 → 2, /32 → 1, RFC 3021)
 *  - `awsUsableAddressCount(n)`   → `number` (AWS reserves 5 addresses per subnet)
 *  - `prefixSize(prefix)`         → `PrefixSize | null`
 *  - `cidrContains(cidr, ip)`     → `boolean`
 *  - `cidrOverlaps(a, b)`         → `boolean`
 *  - `cidrCoveredBy(inner, outer)`→ `boolean`
 *  - `nextAvailableSubnet(vpc, used, prefix)` → `CidrBlock | null`
 *
 * The module is pure: no clocks, no randomness, no I/O, no DOM. Every function
 * that can fail returns `null`/`false` rather than throwing, so a simulator can
 * validate user input without try/catch.
 */

/** An IPv4 address in the three shapes the engine needs. */
export interface Ipv4Address {
  readonly octets: readonly [number, number, number, number];
  /** 32-bit unsigned value, 0 = `0.0.0.0`, 4294967295 = `255.255.255.255`. */
  readonly value: number;
  /** Dotted-quad form, trimmed but otherwise as the user typed it. */
  readonly text: string;
}

/** A parsed CIDR block with the host range AWS would compute for it. */
export interface CidrBlock {
  /** Normalised `network/prefix`, e.g. `192.168.0.0/16` for `192.168.1.77/16`. */
  readonly text: string;
  /** The address exactly as supplied, before masking. */
  readonly address: Ipv4Address;
  readonly network: Ipv4Address;
  readonly broadcast: Ipv4Address;
  /** First address usable by a host: network+1, or the network itself for /31 and /32. */
  readonly firstHost: Ipv4Address;
  /** Last usable address: broadcast−1, or the broadcast itself for /31 and /32. */
  readonly lastHost: Ipv4Address;
  /** 0–32. */
  readonly prefix: number;
  /** Dotted-quad netmask for this prefix. */
  readonly mask: Ipv4Address;
  /** 2^(32 − prefix). */
  readonly totalAddresses: number;
  /** Addresses available to hosts: total − 2, with the /31 and /32 exceptions. */
  readonly usableAddresses: number;
  /** True when the supplied address was not the network address (`10.0.0.5/24`). */
  readonly hasHostBits: boolean;
  /** `/32` — a single address. */
  readonly isHostRoute: boolean;
  /** `/31` — an RFC 3021 point-to-point link where both addresses are usable. */
  readonly isPointToPoint: boolean;
}

/** Anything the CIDR helpers will accept: a parsed block or the raw string. */
export type CidrLike = CidrBlock | string;

/** An address or CIDR — the two shapes a rule peer can take. */
export type Ipv4Like = Ipv4Address | string;

const MAX_IPV4 = 4_294_967_295;
const OCTET_PATTERN = /^(0|[1-9]\d{0,2})$/;
const PREFIX_PATTERN = /^(0|[1-9]\d?)$/;

function makeAddress(value: number, text: string): Ipv4Address {
  const octets: [number, number, number, number] = [
    (value >>> 24) & 0xff,
    (value >>> 16) & 0xff,
    (value >>> 8) & 0xff,
    value & 0xff,
  ];
  const rendered = text.length > 0 ? text : octets.join('.');
  return { octets, value, text: rendered };
}

/** Dotted quad → `Ipv4Address`, or `null` when the text is not a valid address. */
export function parseIpv4(text: Ipv4Like): Ipv4Address | null {
  if (typeof text !== 'string') return null;
  const trimmed = text.trim();
  if (trimmed.length === 0) return null;
  const parts = trimmed.split('.');
  if (parts.length !== 4) return null;

  const octets: number[] = [];
  for (const part of parts) {
    // Leading zeros are rejected: `010.0.0.1` reads as octal in some resolvers.
    if (!OCTET_PATTERN.test(part)) return null;
    const value = Number(part);
    if (value > 255) return null;
    octets.push(value);
  }

  const [a, b, c, d] = octets as [number, number, number, number];
  const value = ((a << 24) | (b << 16) | (c << 8) | d) >>> 0;
  return makeAddress(value, trimmed);
}

export function isValidIpv4(text: Ipv4Like): boolean {
  return parseIpv4(text) !== null;
}

/** Dotted quad → unsigned 32-bit integer, or `null`. */
export function ipv4ToInt(text: Ipv4Like): number | null {
  const address = parseIpv4(text);
  return address ? address.value : null;
}

/** Unsigned 32-bit integer → dotted quad, or `null` when out of range. */
export function intToIpv4(value: number): string | null {
  if (!Number.isInteger(value) || value < 0 || value > MAX_IPV4) return null;
  const address = makeAddress(value, '');
  return address.octets.join('.');
}

export function isValidPrefix(prefix: number): boolean {
  return Number.isInteger(prefix) && prefix >= 0 && prefix <= 32;
}

/** 2^(32 − prefix); `0` for an invalid prefix. */
export function totalAddressCount(prefix: number): number {
  if (!isValidPrefix(prefix)) return 0;
  return 2 ** (32 - prefix);
}

/**
 * Addresses a host can take. A /31 is a point-to-point link (RFC 3021) where
 * both ends are usable and a /32 is a single host, so neither loses the network
 * and broadcast addresses.
 */
export function usableAddressCount(prefix: number): number {
  if (!isValidPrefix(prefix)) return 0;
  const total = totalAddressCount(prefix);
  if (prefix === 32) return 1;
  if (prefix === 31) return 2;
  return total - 2;
}

/**
 * Addresses AWS leaves for a subnet: the network address, the VPC router, the
 * DNS resolver, a future-use address and the broadcast address. AWS does not
 * allow /31 or /32 subnets, so those report 0.
 */
export function awsUsableAddressCount(prefix: number): number {
  if (!isValidPrefix(prefix) || prefix > 30) return 0;
  return Math.max(0, totalAddressCount(prefix) - 5);
}

export interface PrefixSize {
  readonly prefix: number;
  readonly totalAddresses: number;
  readonly usableAddresses: number;
  /** What AWS actually gives you inside a subnet. */
  readonly awsUsableAddresses: number;
}

/** Size summary for a prefix length — the VPC wizard's "size" column. */
export function prefixSize(prefix: number): PrefixSize | null {
  if (!isValidPrefix(prefix)) return null;
  return {
    prefix,
    totalAddresses: totalAddressCount(prefix),
    usableAddresses: usableAddressCount(prefix),
    awsUsableAddresses: awsUsableAddressCount(prefix),
  };
}

function maskValueFor(prefix: number): number {
  if (!isValidPrefix(prefix)) return 0;
  if (prefix === 0) return 0;
  // Shift by 32 is undefined in JS, so /0 is handled above.
  return (0xffff_ffff << (32 - prefix)) >>> 0;
}

/** Raw string → `CidrBlock`, normalised to the network address, or `null`. */
export function parseCidr(text: CidrLike): CidrBlock | null {
  if (typeof text !== 'string') return null;
  const trimmed = text.trim();
  if (trimmed.length === 0) return null;

  const parts = trimmed.split('/');
  if (parts.length !== 2) return null;

  const [addressText, prefixText] = parts as [string, string];
  if (!PREFIX_PATTERN.test(prefixText)) return null;
  const prefix = Number(prefixText);
  if (!isValidPrefix(prefix)) return null;

  const address = parseIpv4(addressText);
  if (!address) return null;

  const mask = maskValueFor(prefix);
  const networkValue = (address.value & mask) >>> 0;
  const total = totalAddressCount(prefix);
  const broadcastValue = networkValue + total - 1;
  const network = makeAddress(networkValue, '');
  const broadcast = makeAddress(broadcastValue, '');

  const isHostRoute = prefix === 32;
  const isPointToPoint = prefix === 31;
  const firstHost = isHostRoute || isPointToPoint ? network : makeAddress(networkValue + 1, '');
  const lastHost = isHostRoute || isPointToPoint ? broadcast : makeAddress(broadcastValue - 1, '');

  const text_ = `${network.octets.join('.')}/${prefix}`;

  return {
    text: text_,
    address,
    network,
    broadcast,
    firstHost,
    lastHost,
    prefix,
    mask: makeAddress(mask, ''),
    totalAddresses: total,
    usableAddresses: usableAddressCount(prefix),
    hasHostBits: address.value !== networkValue,
    isHostRoute,
    isPointToPoint,
  };
}

/** True only for a parseable block whose address is the network address. */
export function isValidCidr(text: CidrLike): boolean {
  const block = parseCidr(text);
  return block !== null && !block.hasHostBits;
}

function asBlock(value: CidrLike): CidrBlock | null {
  return typeof value === 'string' ? parseCidr(value) : value;
}

function asAddress(value: Ipv4Like): Ipv4Address | null {
  return typeof value === 'string' ? parseIpv4(value) : value;
}

/** True when the address falls inside the block (network and broadcast included). */
export function cidrContains(cidr: CidrLike, ip: Ipv4Like): boolean {
  const block = asBlock(cidr);
  const address = asAddress(ip);
  if (!block || !address) return false;
  return address.value >= block.network.value && address.value <= block.broadcast.value;
}

/** True when the two blocks share at least one address. */
export function cidrOverlaps(a: CidrLike, b: CidrLike): boolean {
  const first = asBlock(a);
  const second = asBlock(b);
  if (!first || !second) return false;
  return first.network.value <= second.broadcast.value && second.network.value <= first.broadcast.value;
}

/** True when every address in `inner` is also in `outer`. */
export function cidrCoveredBy(inner: CidrLike, outer: CidrLike): boolean {
  const innerBlock = asBlock(inner);
  const outerBlock = asBlock(outer);
  if (!innerBlock || !outerBlock) return false;
  return (
    innerBlock.network.value >= outerBlock.network.value &&
    innerBlock.broadcast.value <= outerBlock.broadcast.value
  );
}

/**
 * First block of `prefix` inside `vpc` that does not overlap anything in
 * `used`. Used blocks are honoured even when they were recorded with host bits
 * set (`10.0.0.77/24` still blocks `10.0.0.0/24`), because AWS rejects the
 * overlap the same way. Unparseable entries are ignored rather than throwing.
 *
 * Returns `null` when the request is impossible: a prefix shorter than the VPC
 * itself, an invalid prefix, or no free space left.
 */
export function nextAvailableSubnet(
  vpc: CidrLike,
  used: readonly CidrLike[],
  prefix: number,
): CidrBlock | null {
  const vpcBlock = asBlock(vpc);
  if (!vpcBlock) return null;
  if (!isValidPrefix(prefix) || prefix < vpcBlock.prefix) return null;

  const blockSize = totalAddressCount(prefix);
  if (blockSize > vpcBlock.totalAddresses) return null;

  const usedBlocks = used
    .map((entry) => asBlock(entry))
    .filter((entry): entry is CidrBlock => entry !== null)
    .sort((a, b) => a.network.value - b.network.value);

  let cursor = vpcBlock.network.value;
  const lastStart = vpcBlock.broadcast.value - blockSize + 1;

  while (cursor <= lastStart) {
    const end = cursor + blockSize - 1;
    const clash = usedBlocks.find(
      (entry) => entry.network.value <= end && entry.broadcast.value >= cursor,
    );
    if (!clash) {
      return parseCidr(`${intToIpv4(cursor) ?? '0.0.0.0'}/${prefix}`);
    }
    const nextStart = clash.broadcast.value + 1;
    // Stay aligned to the requested block size.
    cursor = Math.ceil(nextStart / blockSize) * blockSize;
  }

  return null;
}
