import type {
  EbsVolume,
  Ec2Instance,
  Ec2State,
  SecurityGroup,
} from '@modules/labs/simulators/ec2/types';

export function makeInstance(overrides: Partial<Ec2Instance> = {}): Ec2Instance {
  return {
    id: 'i-fixture',
    name: 'fixture-web',
    amiId: 'ami-0a1b2c3d4e5f60001',
    instanceType: 't3.small',
    availabilityZone: 'us-east-1a',
    subnetId: 'subnet-0a1',
    keyPairName: 'playground-key',
    securityGroupIds: ['sg-web'],
    iamInstanceProfile: 'web-instance-role',
    userData: true,
    detailedMonitoring: true,
    state: 'running',
    publicIp: '54.86.12.34',
    privateIp: '10.0.1.15',
    workload: 'web',
    tags: [{ key: 'env', value: 'production' }],
    launchedOn: '2026-11-02T09:12:00Z',
    launchCount: 1,
    ...overrides,
  };
}

export function makeVolume(overrides: Partial<EbsVolume> = {}): EbsVolume {
  return {
    id: 'vol-fixture',
    name: 'fixture-root',
    deviceName: '/dev/xvda',
    sizeGb: 8,
    type: 'gp3',
    encrypted: true,
    deleteOnTermination: true,
    instanceId: 'i-fixture',
    orphaned: false,
    ...overrides,
  };
}

export const WEB_SG: SecurityGroup = {
  id: 'sg-web',
  name: 'sg-web',
  description: 'HTTPS from anywhere, SSH from the office range',
  ingress: [
    { id: 'rule-https', protocol: 'tcp', fromPort: 443, toPort: 443, cidr: '0.0.0.0/0' },
    { id: 'rule-ssh', protocol: 'tcp', fromPort: 22, toPort: 22, cidr: '10.0.0.0/8' },
  ],
};

export const OPEN_SG: SecurityGroup = {
  id: 'sg-open',
  name: 'sg-open',
  description: 'SSH from anywhere',
  ingress: [
    { id: 'rule-ssh-open', protocol: 'tcp', fromPort: 22, toPort: 22, cidr: '0.0.0.0/0' },
  ],
};

export function makeState(overrides: Partial<Ec2State> = {}): Ec2State {
  return {
    instances: [],
    volumes: [],
    securityGroups: [WEB_SG, OPEN_SG],
    subnets: [
      { id: 'subnet-0a1', az: 'us-east-1a', cidr: '10.0.1.0/24' },
      { id: 'subnet-0b2', az: 'us-east-1b', cidr: '10.0.2.0/24' },
      { id: 'subnet-0c3', az: 'us-east-1c', cidr: '10.0.3.0/24' },
    ],
    keyPairs: ['playground-key'],
    instanceProfiles: ['web-instance-role', 'batch-instance-role'],
    ...overrides,
  };
}

export function stateWith(instance: Ec2Instance, ...volumes: readonly EbsVolume[]): Ec2State {
  return makeState({ instances: [instance], volumes: [...volumes] });
}

export function findingById(
  result: { findings: readonly { id: string; severity: string; detail: string }[] },
  id: string,
): { id: string; severity: string; detail: string } | undefined {
  return result.findings.find((finding) => finding.id === id);
}

export function metricById(
  result: { metrics: readonly { id: string; value: string; hint?: string }[] },
  id: string,
): { id: string; value: string; hint?: string } | undefined {
  return result.metrics.find((metric) => metric.id === id);
}
