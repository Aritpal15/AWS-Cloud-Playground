/**
 * Seeded state and the untrusted-data boundary for Amazon EC2.
 *
 * The starting account is deliberately imperfect: two live web servers, one of
 * them running an unencrypted root volume with SSH open to the world and no
 * instance profile, a stopped batch worker whose HDD outlives it, and a
 * terminated database host that left a 100 GB io2 volume behind — still billed.
 */
import { z } from 'zod';
import type { Ec2State } from './types';

export const EC2_SCHEMA_VERSION = 1;

/**
 * The simulator clock. Instances launched during a session are stamped with
 * this fixed instant so state stays deterministic and screenshots stay stable;
 * the shell's audit log carries the real wall-clock time of each operation.
 */
export const SIMULATION_EPOCH = '2026-12-07T00:00:00Z';

const stateSchema = z.enum(['pending', 'running', 'stopping', 'stopped', 'terminated']);
const workloadSchema = z.enum(['web', 'batch', 'database', 'temporary']);
const volumeTypeSchema = z.enum(['gp2', 'gp3', 'io2', 'st1']);

const tagSchema = z.object({
  key: z.string().min(1).max(128),
  value: z.string().max(256),
});

const volumeSchema = z.object({
  id: z.string().min(1).max(128),
  name: z.string().min(1).max(128),
  deviceName: z.string().min(1).max(64),
  sizeGb: z.number().int().min(1).max(65_536),
  type: volumeTypeSchema,
  encrypted: z.boolean(),
  deleteOnTermination: z.boolean(),
  instanceId: z.string().min(1).max(128).nullable(),
  orphaned: z.boolean(),
});

const instanceSchema = z.object({
  id: z.string().min(1).max(128),
  name: z.string().min(1).max(64),
  amiId: z.string().min(1).max(64),
  instanceType: z.string().min(1).max(64),
  availabilityZone: z.string().min(1).max(64),
  subnetId: z.string().min(1).max(64),
  keyPairName: z.string().max(255).nullable(),
  securityGroupIds: z.array(z.string().min(1).max(64)),
  iamInstanceProfile: z.string().max(255).nullable(),
  userData: z.boolean(),
  detailedMonitoring: z.boolean(),
  state: stateSchema,
  publicIp: z.string().max(64).nullable(),
  privateIp: z.string().min(1).max(64),
  workload: workloadSchema,
  tags: z.array(tagSchema),
  launchedOn: z.string().min(1).max(64),
  launchCount: z.number().int().min(1).max(10_000),
});

const securityGroupRuleSchema = z.object({
  id: z.string().min(1).max(128),
  protocol: z.enum(['tcp', 'udp', 'icmp', '-1']),
  fromPort: z.number().int().min(0).max(65_535),
  toPort: z.number().int().min(0).max(65_535),
  cidr: z.string().min(1).max(64),
});

const securityGroupSchema = z.object({
  id: z.string().min(1).max(64),
  name: z.string().min(1).max(255),
  description: z.string().max(255),
  ingress: z.array(securityGroupRuleSchema),
});

const subnetSchema = z.object({
  id: z.string().min(1).max(64),
  az: z.string().min(1).max(64),
  cidr: z.string().min(1).max(64),
});

export const ec2StateSchema = z.object({
  instances: z.array(instanceSchema),
  volumes: z.array(volumeSchema),
  securityGroups: z.array(securityGroupSchema),
  subnets: z.array(subnetSchema),
  keyPairs: z.array(z.string().max(255)),
  instanceProfiles: z.array(z.string().max(255)),
});

export function createState(): Ec2State {
  return {
    instances: [
      {
        id: 'i-web-1',
        name: 'web-1',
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
        tags: [
          { key: 'env', value: 'production' },
          { key: 'service', value: 'storefront' },
        ],
        launchedOn: '2026-11-02T09:12:00Z',
        launchCount: 1,
      },
      {
        id: 'i-web-2',
        name: 'web-2',
        amiId: 'ami-0a1b2c3d4e5f60001',
        instanceType: 't3.small',
        availabilityZone: 'us-east-1b',
        subnetId: 'subnet-0b2',
        keyPairName: 'playground-key',
        securityGroupIds: ['sg-open'],
        iamInstanceProfile: null,
        userData: false,
        detailedMonitoring: false,
        state: 'running',
        publicIp: '54.86.44.91',
        privateIp: '10.0.2.22',
        workload: 'web',
        tags: [{ key: 'env', value: 'production' }],
        launchedOn: '2026-11-18T14:40:00Z',
        launchCount: 1,
      },
      {
        id: 'i-batch-worker',
        name: 'batch-worker',
        amiId: 'ami-0b2c3d4e5f6000301',
        instanceType: 'c5.large',
        availabilityZone: 'us-east-1a',
        subnetId: 'subnet-0a1',
        keyPairName: 'playground-key',
        securityGroupIds: ['sg-admin'],
        iamInstanceProfile: 'batch-instance-role',
        userData: true,
        detailedMonitoring: true,
        state: 'stopped',
        publicIp: null,
        privateIp: '10.0.1.31',
        workload: 'temporary',
        tags: [{ key: 'env', value: 'batch' }],
        launchedOn: '2026-11-26T06:05:00Z',
        launchCount: 2,
      },
      {
        id: 'i-db-legacy',
        name: 'db-legacy',
        amiId: 'ami-0a1b2c3d4e5f60001',
        instanceType: 'm7i.large',
        availabilityZone: 'us-east-1b',
        subnetId: 'subnet-0b2',
        keyPairName: null,
        securityGroupIds: ['sg-admin'],
        iamInstanceProfile: null,
        userData: false,
        detailedMonitoring: false,
        state: 'terminated',
        publicIp: null,
        privateIp: '10.0.2.40',
        workload: 'database',
        tags: [{ key: 'env', value: 'production' }],
        launchedOn: '2026-09-14T08:00:00Z',
        launchCount: 1,
      },
    ],
    volumes: [
      {
        id: 'vol-web-1-root',
        name: 'web-1-root',
        deviceName: '/dev/xvda',
        sizeGb: 8,
        type: 'gp3',
        encrypted: true,
        deleteOnTermination: true,
        instanceId: 'i-web-1',
        orphaned: false,
      },
      {
        id: 'vol-web-2-root',
        name: 'web-2-root',
        deviceName: '/dev/xvda',
        sizeGb: 8,
        type: 'gp3',
        encrypted: false,
        deleteOnTermination: true,
        instanceId: 'i-web-2',
        orphaned: false,
      },
      {
        id: 'vol-web-2-uploads',
        name: 'web-2-uploads',
        deviceName: '/dev/xvdf',
        sizeGb: 100,
        type: 'gp2',
        encrypted: true,
        deleteOnTermination: true,
        instanceId: 'i-web-2',
        orphaned: false,
      },
      {
        id: 'vol-batch-worker-st1',
        name: 'batch-worker-st1',
        deviceName: '/dev/xvda',
        sizeGb: 500,
        type: 'st1',
        encrypted: true,
        deleteOnTermination: false,
        instanceId: 'i-batch-worker',
        orphaned: false,
      },
      {
        id: 'vol-db-legacy-data',
        name: 'db-legacy-data',
        deviceName: '/dev/xvdf',
        sizeGb: 100,
        type: 'io2',
        encrypted: false,
        deleteOnTermination: false,
        instanceId: null,
        orphaned: true,
      },
    ],
    securityGroups: [
      {
        id: 'sg-web',
        name: 'sg-web',
        description: 'HTTPS from anywhere, SSH from the office range',
        ingress: [
          { id: 'rule-web-https', protocol: 'tcp', fromPort: 443, toPort: 443, cidr: '0.0.0.0/0' },
          { id: 'rule-web-ssh', protocol: 'tcp', fromPort: 22, toPort: 22, cidr: '10.0.0.0/8' },
        ],
      },
      {
        id: 'sg-admin',
        name: 'sg-admin',
        description: 'SSH from inside the VPC only',
        ingress: [
          { id: 'rule-admin-ssh', protocol: 'tcp', fromPort: 22, toPort: 22, cidr: '10.0.0.0/8' },
        ],
      },
      {
        id: 'sg-open',
        name: 'sg-open',
        description: 'SSH from every address on the internet',
        ingress: [
          { id: 'rule-open-ssh', protocol: 'tcp', fromPort: 22, toPort: 22, cidr: '0.0.0.0/0' },
        ],
      },
    ],
    subnets: [
      { id: 'subnet-0a1', az: 'us-east-1a', cidr: '10.0.1.0/24' },
      { id: 'subnet-0b2', az: 'us-east-1b', cidr: '10.0.2.0/24' },
      { id: 'subnet-0c3', az: 'us-east-1c', cidr: '10.0.3.0/24' },
    ],
    keyPairs: ['playground-key'],
    instanceProfiles: ['web-instance-role', 'batch-instance-role'],
  };
}

/** Validate persisted data; `null` means the workspace should offer a reset. */
export function migrate(raw: unknown, fromVersion: number): Ec2State | null {
  if (fromVersion !== EC2_SCHEMA_VERSION) return null;
  const parsed = ec2StateSchema.safeParse(raw);
  if (!parsed.success) return null;
  return parsed.data;
}
