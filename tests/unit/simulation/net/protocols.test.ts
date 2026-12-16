import { describe, expect, it } from 'vitest';
import {
  ALL_PROTOCOLS,
  formatRule,
  parseProtocol,
  portInRange,
  portRangeOverlaps,
  protocolLabel,
  protocolMatches,
  protocolNumber,
} from '@simulation/net/protocols';

describe('parseProtocol', () => {
  it.each([
    ['tcp', 'tcp'],
    ['TCP', 'tcp'],
    ['6', 'tcp'],
    ['udp', 'udp'],
    ['17', 'udp'],
    ['icmp', 'icmp'],
    ['1', 'icmp'],
    ['icmpv6', 'icmpv6'],
    ['58', 'icmpv6'],
    ['all', 'all'],
    ['ALL', 'all'],
    ['-1', 'all'],
  ] as const)('maps %s to %s', (input, expected) => {
    expect(parseProtocol(input)).toBe(expected);
  });

  it('maps protocol numbers from a select control', () => {
    expect(parseProtocol(6)).toBe('tcp');
    expect(parseProtocol(-1)).toBe('all');
    expect(parseProtocol(58)).toBe('icmpv6');
  });

  it('rejects protocols the simulator does not model', () => {
    expect(parseProtocol('sctp')).toBeNull();
    expect(parseProtocol(132)).toBeNull();
    expect(parseProtocol('')).toBeNull();
    expect(parseProtocol(999)).toBeNull();
  });

  it('exposes the IANA numbers', () => {
    expect(protocolNumber('tcp')).toBe(6);
    expect(protocolNumber('udp')).toBe(17);
    expect(protocolNumber('icmp')).toBe(1);
    expect(protocolNumber('icmpv6')).toBe(58);
    expect(protocolNumber('all')).toBe(ALL_PROTOCOLS);
    expect(ALL_PROTOCOLS).toBe(-1);
  });

  it('labels protocols the way the console does', () => {
    expect(protocolLabel('tcp')).toBe('TCP');
    expect(protocolLabel('icmpv6')).toBe('ICMPv6');
    expect(protocolLabel('all')).toBe('All traffic');
  });
});

describe('portInRange', () => {
  it('matches a single port', () => {
    expect(portInRange(443, 443, 443)).toBe(true);
    expect(portInRange(444, 443, 443)).toBe(false);
  });

  it('matches inside and at the edges of a range', () => {
    expect(portInRange(80, 80, 88)).toBe(true);
    expect(portInRange(88, 80, 88)).toBe(true);
    expect(portInRange(79, 80, 88)).toBe(false);
    expect(portInRange(89, 80, 88)).toBe(false);
  });

  it('treats -1/-1 as every port', () => {
    expect(portInRange(0, -1, -1)).toBe(true);
    expect(portInRange(65_535, -1, -1)).toBe(true);
  });

  it('rejects nonsense input', () => {
    expect(portInRange(Number.NaN, 0, 100)).toBe(false);
    expect(portInRange(443, Number.NaN, Number.NaN)).toBe(false);
    expect(portInRange(65_536, 0, 65_535)).toBe(false);
    expect(portInRange(-2, 0, 65_535)).toBe(false);
  });

  it('handles an inverted range by swapping it', () => {
    expect(portInRange(85, 88, 80)).toBe(true);
    expect(portInRange(95, 88, 80)).toBe(false);
  });
});

describe('protocolMatches', () => {
  it('lets an all-traffic rule match any packet', () => {
    expect(protocolMatches({ protocol: 'all' }, { protocol: 'tcp', port: 22 })).toBe(true);
    expect(protocolMatches({ protocol: 'all' }, { protocol: 'icmp', icmpType: 8 })).toBe(true);
  });

  it('requires the protocol to match', () => {
    expect(
      protocolMatches({ protocol: 'tcp', fromPort: 443, toPort: 443 }, { protocol: 'udp', port: 443 }),
    ).toBe(false);
  });

  it('requires the port to fall in the rule range', () => {
    const rule = { protocol: 'tcp', fromPort: 443, toPort: 443 } as const;
    expect(protocolMatches(rule, { protocol: 'tcp', port: 443 })).toBe(true);
    expect(protocolMatches(rule, { protocol: 'tcp', port: 22 })).toBe(false);
  });

  it('matches an ICMP echo request by type', () => {
    const rule = { protocol: 'icmp', icmpType: 8, icmpCode: -1 } as const;
    expect(protocolMatches(rule, { protocol: 'icmp', icmpType: 8, icmpCode: 0 })).toBe(true);
    expect(protocolMatches(rule, { protocol: 'icmp', icmpType: 0, icmpCode: 0 })).toBe(false);
  });

  it('matches all ICMP types when the rule is -1', () => {
    const rule = { protocol: 'icmp', icmpType: -1, icmpCode: -1 } as const;
    expect(protocolMatches(rule, { protocol: 'icmp', icmpType: 3, icmpCode: 4 })).toBe(true);
  });

  it('does not let a port rule match an ICMP packet', () => {
    expect(
      protocolMatches({ protocol: 'tcp', fromPort: 0, toPort: 65_535 }, { protocol: 'icmp', icmpType: 8 }),
    ).toBe(false);
  });
});

describe('portRangeOverlaps', () => {
  it('detects shared ports and gaps', () => {
    expect(portRangeOverlaps({ from: 80, to: 88 }, { from: 88, to: 90 })).toBe(true);
    expect(portRangeOverlaps({ from: 80, to: 87 }, { from: 88, to: 90 })).toBe(false);
    expect(portRangeOverlaps({ from: -1, to: -1 }, { from: 443, to: 443 })).toBe(true);
    expect(portRangeOverlaps({ from: 80, to: 80 }, { from: 443, to: 443 })).toBe(false);
  });
});

describe('formatRule', () => {
  it('renders a single-port TCP rule the way the console describes a group', () => {
    expect(
      formatRule({ protocol: 'tcp', fromPort: 443, toPort: 443 }, 'from', '0.0.0.0/0'),
    ).toBe('TCP 443 from 0.0.0.0/0');
  });

  it('renders a port range', () => {
    expect(
      formatRule({ protocol: 'udp', fromPort: 1024, toPort: 65_535 }, 'to', '0.0.0.0/0'),
    ).toBe('UDP 1024-65535 to 0.0.0.0/0');
  });

  it('renders all traffic', () => {
    expect(formatRule({ protocol: 'all' }, 'from', 'sg-0abc123')).toBe(
      'All traffic from sg-0abc123',
    );
  });

  it('renders ICMP type and code', () => {
    expect(
      formatRule({ protocol: 'icmp', icmpType: 8, icmpCode: -1 }, 'from', '10.0.0.0/16'),
    ).toBe('ICMP type 8 from 10.0.0.0/16');
    expect(
      formatRule({ protocol: 'icmp', icmpType: 8, icmpCode: 0 }, 'from', '10.0.0.0/16'),
    ).toBe('ICMP type 8 code 0 from 10.0.0.0/16');
    expect(formatRule({ protocol: 'icmp', icmpType: -1, icmpCode: -1 }, 'from', '10.0.0.0/16')).toBe(
      'ICMP all types from 10.0.0.0/16',
    );
  });

  it('omits the peer when none is given', () => {
    expect(formatRule({ protocol: 'tcp', fromPort: 22, toPort: 22 })).toBe('TCP 22');
  });

  it('formats a full-port-range rule as "all ports"', () => {
    expect(
      formatRule({ protocol: 'tcp', fromPort: 0, toPort: 65_535 }, 'from', '0.0.0.0/0'),
    ).toBe('TCP all ports from 0.0.0.0/0');
  });
});
