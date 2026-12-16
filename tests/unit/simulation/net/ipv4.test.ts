import { describe, expect, it } from 'vitest';
import {
  awsUsableAddressCount,
  cidrContains,
  cidrCoveredBy,
  cidrOverlaps,
  intToIpv4,
  ipv4ToInt,
  isValidCidr,
  isValidIpv4,
  isValidPrefix,
  nextAvailableSubnet,
  parseCidr,
  parseIpv4,
  prefixSize,
  totalAddressCount,
  usableAddressCount,
} from '@simulation/net/ipv4';

describe('parseIpv4', () => {
  it('parses a dotted quad into octets and a 32-bit value', () => {
    const address = parseIpv4('10.0.0.1');
    expect(address).not.toBeNull();
    expect(address?.octets).toEqual([10, 0, 0, 1]);
    expect(address?.value).toBe(167_772_161);
    expect(address?.text).toBe('10.0.0.1');
  });

  it('parses the edges of the address space', () => {
    expect(parseIpv4('0.0.0.0')?.value).toBe(0);
    expect(parseIpv4('255.255.255.255')?.value).toBe(4_294_967_295);
  });

  it('trims surrounding whitespace', () => {
    expect(parseIpv4('  192.168.1.10  ')?.text).toBe('192.168.1.10');
  });

  it.each([
    ['256.0.0.1', 'octet above 255'],
    ['10.0.0', 'three octets'],
    ['10.0.0.1.5', 'five octets'],
    ['10.0.0.-1', 'negative octet'],
    ['10.0.0.', 'trailing dot'],
    ['abc.def.ghi.jkl', 'not numeric'],
    ['', 'empty string'],
    ['10.0.0.300', 'octet above 255 in last position'],
    ['010.0.0.1', 'leading zero is ambiguous octal'],
    ['10..0.1', 'empty octet'],
    ['1e3.0.0.1', 'scientific notation'],
  ])('rejects %s (%s)', (input) => {
    expect(parseIpv4(input)).toBeNull();
    expect(isValidIpv4(input)).toBe(false);
  });

  it('accepts a plain zero octet', () => {
    expect(isValidIpv4('0.0.0.0')).toBe(true);
  });
});

describe('ipv4ToInt / intToIpv4', () => {
  it('round-trips every boundary value', () => {
    for (const value of [0, 1, 167_772_161, 4_294_967_295]) {
      const text = intToIpv4(value);
      expect(text).not.toBeNull();
      expect(ipv4ToInt(text ?? '')).toBe(value);
    }
  });

  it('returns null for invalid input instead of guessing', () => {
    expect(ipv4ToInt('nope')).toBeNull();
    expect(intToIpv4(-1)).toBeNull();
    expect(intToIpv4(4_294_967_296)).toBeNull();
    expect(intToIpv4(Number.NaN)).toBeNull();
  });
});

describe('parseCidr', () => {
  it('computes the host range of a /24', () => {
    const block = parseCidr('10.0.5.0/24');
    expect(block).not.toBeNull();
    expect(block?.prefix).toBe(24);
    expect(block?.network.text).toBe('10.0.5.0');
    expect(block?.broadcast.text).toBe('10.0.5.255');
    expect(block?.firstHost.text).toBe('10.0.5.1');
    expect(block?.lastHost.text).toBe('10.0.5.254');
    expect(block?.totalAddresses).toBe(256);
    expect(block?.usableAddresses).toBe(254);
    expect(block?.hasHostBits).toBe(false);
  });

  it('handles /0 without overflowing', () => {
    const block = parseCidr('0.0.0.0/0');
    expect(block?.totalAddresses).toBe(4_294_967_296);
    expect(block?.usableAddresses).toBe(4_294_967_294);
    expect(block?.firstHost.text).toBe('0.0.0.1');
    expect(block?.lastHost.text).toBe('255.255.255.254');
  });

  it('treats /31 as a point-to-point link where both addresses are usable', () => {
    const block = parseCidr('10.0.0.0/31');
    expect(block?.isPointToPoint).toBe(true);
    expect(block?.usableAddresses).toBe(2);
    expect(block?.firstHost.text).toBe('10.0.0.0');
    expect(block?.lastHost.text).toBe('10.0.0.1');
  });

  it('treats /32 as a single usable host', () => {
    const block = parseCidr('10.0.0.5/32');
    expect(block?.isHostRoute).toBe(true);
    expect(block?.usableAddresses).toBe(1);
    expect(block?.firstHost.text).toBe('10.0.0.5');
    expect(block?.lastHost.text).toBe('10.0.0.5');
    expect(block?.network.text).toBe('10.0.0.5');
    expect(block?.broadcast.text).toBe('10.0.0.5');
  });

  it('records host bits without silently hiding them', () => {
    const block = parseCidr('10.0.0.5/24');
    expect(block?.hasHostBits).toBe(true);
    expect(block?.network.text).toBe('10.0.0.0');
    expect(isValidCidr('10.0.0.5/24')).toBe(false);
    expect(isValidCidr('10.0.0.0/24')).toBe(true);
  });

  it.each([
    ['10.0.0.0', 'missing prefix'],
    ['10.0.0.0/', 'empty prefix'],
    ['10.0.0.0/33', 'prefix above 32'],
    ['10.0.0.0/-1', 'negative prefix'],
    ['10.0.0.0/24/8', 'two prefixes'],
    ['10.0.0/24', 'bad address'],
    ['10.0.0.0/abc', 'non-numeric prefix'],
    ['10.0.0.0/ 24', 'space inside prefix list'],
    ['', 'empty string'],
  ])('rejects %s (%s)', (input) => {
    expect(parseCidr(input)).toBeNull();
    expect(isValidCidr(input)).toBe(false);
  });

  it('normalises text to the network address', () => {
    expect(parseCidr('192.168.1.77/16')?.text).toBe('192.168.0.0/16');
  });
});

describe('prefix helpers', () => {
  it('reports totals and usable counts per prefix', () => {
    expect(totalAddressCount(0)).toBe(4_294_967_296);
    expect(usableAddressCount(24)).toBe(254);
    expect(usableAddressCount(31)).toBe(2);
    expect(usableAddressCount(32)).toBe(1);
    expect(awsUsableAddressCount(24)).toBe(251);
    expect(awsUsableAddressCount(31)).toBe(0);
  });

  it('rejects prefixes outside 0-32', () => {
    expect(isValidPrefix(-1)).toBe(false);
    expect(isValidPrefix(33)).toBe(false);
    expect(isValidPrefix(24.5)).toBe(false);
    expect(isValidPrefix(0)).toBe(true);
    expect(usableAddressCount(33)).toBe(0);
    expect(prefixSize(33)).toBeNull();
    expect(prefixSize(24)?.totalAddresses).toBe(256);
  });
});

describe('cidrContains', () => {
  it('matches any address for /0', () => {
    expect(cidrContains('0.0.0.0/0', '8.8.8.8')).toBe(true);
    expect(cidrContains('0.0.0.0/0', '255.255.255.255')).toBe(true);
  });

  it('matches only the exact address for /32', () => {
    expect(cidrContains('10.1.2.3/32', '10.1.2.3')).toBe(true);
    expect(cidrContains('10.1.2.3/32', '10.1.2.4')).toBe(false);
  });

  it('matches both ends of a /31', () => {
    expect(cidrContains('10.0.0.0/31', '10.0.0.0')).toBe(true);
    expect(cidrContains('10.0.0.0/31', '10.0.0.1')).toBe(true);
    expect(cidrContains('10.0.0.0/31', '10.0.0.2')).toBe(false);
  });

  it('includes network and broadcast addresses of a /24', () => {
    expect(cidrContains('192.168.0.0/24', '192.168.0.0')).toBe(true);
    expect(cidrContains('192.168.0.0/24', '192.168.0.255')).toBe(true);
    expect(cidrContains('192.168.0.0/24', '192.168.1.0')).toBe(false);
  });

  it('accepts a parsed block and returns false for invalid input', () => {
    const block = parseCidr('10.0.0.0/8');
    expect(block).not.toBeNull();
    if (!block) return;
    expect(cidrContains(block, '10.255.255.255')).toBe(true);
    expect(cidrContains('nonsense', '10.0.0.1')).toBe(false);
    expect(cidrContains('10.0.0.0/8', 'not-an-ip')).toBe(false);
  });
});

describe('cidrOverlaps / cidrCoveredBy', () => {
  it('detects disjoint siblings', () => {
    expect(cidrOverlaps('10.0.0.0/24', '10.0.1.0/24')).toBe(false);
  });

  it('detects containment as overlap', () => {
    expect(cidrOverlaps('10.0.0.0/16', '10.0.5.0/24')).toBe(true);
    expect(cidrOverlaps('10.0.5.0/24', '10.0.0.0/16')).toBe(true);
  });

  it('treats identical blocks as overlapping', () => {
    expect(cidrOverlaps('10.0.0.0/24', '10.0.0.0/24')).toBe(true);
  });

  it('detects partial overlap across a boundary', () => {
    // 10.0.0.128/25 sits inside 10.0.0.0/24, 10.0.1.0/24 does not.
    expect(cidrOverlaps('10.0.0.128/25', '10.0.0.0/24')).toBe(true);
    expect(cidrOverlaps('10.0.0.0/23', '10.0.1.0/24')).toBe(true);
    expect(cidrOverlaps('10.0.0.0/23', '10.0.2.0/24')).toBe(false);
  });

  it('detects coverage only one way round', () => {
    expect(cidrCoveredBy('10.0.0.0/24', '10.0.0.0/16')).toBe(true);
    expect(cidrCoveredBy('10.0.0.0/16', '10.0.0.0/24')).toBe(false);
    expect(cidrCoveredBy('10.0.0.0/32', '0.0.0.0/0')).toBe(true);
    expect(cidrCoveredBy('10.0.0.0/24', '10.0.0.0/24')).toBe(true);
    expect(cidrCoveredBy('bad', '10.0.0.0/24')).toBe(false);
  });
});

describe('nextAvailableSubnet', () => {
  it('allocates the first aligned free block', () => {
    expect(nextAvailableSubnet('10.0.0.0/16', [], 24)?.text).toBe('10.0.0.0/24');
  });

  it('skips used blocks', () => {
    const next = nextAvailableSubnet('10.0.0.0/16', ['10.0.0.0/24', '10.0.1.0/24'], 24);
    expect(next?.text).toBe('10.0.2.0/24');
  });

  it('skips a used block in the middle, not just the front', () => {
    const next = nextAvailableSubnet(
      '10.0.0.0/16',
      ['10.0.0.0/24', '10.0.2.0/24'],
      24,
    );
    expect(next?.text).toBe('10.0.1.0/24');
  });

  it('treats a used block recorded with host bits as covering its whole network block', () => {
    expect(nextAvailableSubnet('10.0.0.0/23', ['10.0.0.77/24'], 24)?.text).toBe('10.0.1.0/24');
    // The recorded block normalises to 10.0.0.0/24, so nothing is left in that /24.
    expect(nextAvailableSubnet('10.0.0.0/24', ['10.0.0.77/24'], 25)).toBeNull();
  });

  it('returns null when the space is exhausted', () => {
    const used = Array.from({ length: 4 }, (_, index) => `10.0.${index}.0/24`);
    expect(nextAvailableSubnet('10.0.0.0/22', used, 24)).toBeNull();
  });

  it('returns null when the requested prefix is bigger than the VPC', () => {
    expect(nextAvailableSubnet('10.0.0.0/24', [], 16)).toBeNull();
    expect(nextAvailableSubnet('10.0.0.0/24', [], 33)).toBeNull();
    expect(nextAvailableSubnet('10.0.0.0/24', [], -1)).toBeNull();
  });

  it('accepts a /32 request for a single address', () => {
    expect(nextAvailableSubnet('10.0.0.0/30', [], 32)?.text).toBe('10.0.0.0/32');
    expect(nextAvailableSubnet('10.0.0.0/30', ['10.0.0.0/32'], 32)?.text).toBe('10.0.0.1/32');
  });

  it('ignores unparseable used entries instead of throwing', () => {
    const next = nextAvailableSubnet('10.0.0.0/24', ['not-a-cidr', ''], 25);
    expect(next?.text).toBe('10.0.0.0/25');
  });
});
