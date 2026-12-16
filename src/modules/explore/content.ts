/**
 * Authored copy for the Explore journey.
 *
 * Kept as data so the sections stay pure composition and the wording can be
 * reviewed in one place. Every claim here is checkable against the simulators —
 * nothing is a promise the product does not keep.
 */

export interface PremisePoint {
  readonly id: string;
  readonly label: string;
  readonly detail: string;
}

export const PREMISE_POINTS: readonly PremisePoint[] = [
  {
    id: 'evaluated',
    label: 'Configuration drives evaluation',
    detail:
      'A security group without a rule for 443 does not produce a warning you have to trust — the connectivity test resolves to denied and names the group that stopped it.',
  },
  {
    id: 'explained',
    label: 'Denials arrive in order',
    detail:
      'Every failed request is a numbered trace: route table, then gateway, then security group. You read the hop that failed, not a red box that says it did not work.',
  },
  {
    id: 'local',
    label: 'Nothing leaves the browser',
    detail:
      'There is no account, no credential and no API call. The whole studio is a static site; saved work lives in your own browser storage.',
  },
];

export interface TraceHop {
  readonly id: string;
  readonly step: string;
  readonly name: string;
  readonly detail: string;
  /** `allow` keeps the request moving; `deny` ends it here. */
  readonly verdict: 'allow' | 'deny';
}

export const TRACE_HOPS: readonly TraceHop[] = [
  {
    id: 'client',
    step: '01',
    name: 'Client',
    detail: 'A request leaves a laptop on the internet for 203.0.113.24:443.',
    verdict: 'allow',
  },
  {
    id: 'igw',
    step: '02',
    name: 'Internet gateway',
    detail: 'The VPC has an attached internet gateway, so the packet enters the VPC.',
    verdict: 'allow',
  },
  {
    id: 'route',
    step: '03',
    name: 'Route table',
    detail:
      'The subnet is associated with a table whose longest matching route sends 0.0.0.0/0 to the gateway. The subnet is therefore public.',
    verdict: 'allow',
  },
  {
    id: 'sg',
    step: '04',
    name: 'Security group',
    detail:
      'No inbound rule matches TCP 443 from 203.0.113.0/24. Security groups are deny-by-default, so the packet stops here.',
    verdict: 'deny',
  },
  {
    id: 'instance',
    step: '05',
    name: 'Instance',
    detail: 'Unreached. The application never sees the connection, and the health check will mark the target unhealthy.',
    verdict: 'deny',
  },
];

export const CONSOLE_HIGHLIGHTS: Readonly<Record<string, readonly string[]>> = {
  s3: [
    'Create buckets and objects with real naming rules',
    'Storage classes, minimum durations and retrieval cost',
    'Versioning, delete markers and lifecycle transitions',
    'Bucket policies and Block Public Access evaluated, not simulated by eye',
  ],
  ec2: [
    'Launch instances with AMI, type, subnet and volumes',
    'pending → running → stopping → stopped → terminated',
    'Unencrypted volumes, missing instance profiles, single-AZ spread',
    'Hourly, EBS and public IPv4 cost for the running fleet',
  ],
  vpc: [
    'CIDR planning with overlap detection',
    'Public and private subnets derived from their route tables',
    'Internet and NAT gateways, including the NAT-in-private-subnet mistake',
    'Inbound and outbound traces hop by hop',
  ],
  'security-groups': [
    'Inbound and outbound rules by CIDR or by group reference',
    'Stateful return traffic, shown explicitly in the trace',
    'TCP, UDP, ICMP and all-traffic rules with validation',
    'Exposure scoring for 22 and 3389 open to the world',
  ],
  iam: [
    'Users, groups, roles, trust policies and boundaries',
    'Policy documents parsed with statement-level errors',
    'Explicit deny beating an allow, with the decisive statement named',
    'Least-privilege findings on wildcards and unused policies',
  ],
  elb: [
    'Application and network load balancers across at least two AZs',
    'Target groups, listeners and path-based rules',
    'Health checks that fail for a specific, named reason',
    'Traffic split that skips unhealthy targets',
  ],
};

export interface ConsoleRow {
  readonly id: string;
  readonly title: string;
  readonly shortTitle: string;
  readonly tagline: string;
  readonly difficulty: 'foundation' | 'intermediate' | 'advanced';
  readonly minutes: number;
}

/**
 * The six consoles as the landing page lists them.
 *
 * Deliberately duplicated from the simulator definitions rather than imported
 * from `@modules/labs/simulators/registry`: the registry is the entry point for
 * every simulator's state, evaluation and UI, and importing it here put 66 kB of
 * compressed JavaScript — all six consoles — on the landing page's critical path
 * to render six lines of text. `tests/unit/content/console-rows.test.ts` asserts
 * these rows still match the registry, so the copy cannot drift.
 */
export const CONSOLE_ROWS: readonly ConsoleRow[] = [
  {
    id: 's3',
    title: 'Amazon Simple Storage Service',
    shortTitle: 'S3',
    difficulty: 'foundation',
    tagline: 'Durability, storage classes, versioning and public access',
    minutes: 20,
  },
  {
    id: 'ec2',
    title: 'Amazon Elastic Compute Cloud',
    shortTitle: 'EC2',
    difficulty: 'intermediate',
    tagline: 'Instance types, lifecycle, storage and exposure',
    minutes: 25,
  },
  {
    id: 'vpc',
    title: 'Amazon Virtual Private Cloud',
    shortTitle: 'VPC',
    difficulty: 'intermediate',
    tagline: 'Build a two-AZ network, route it, then read why a packet was allowed or dropped',
    minutes: 25,
  },
  {
    id: 'security-groups',
    title: 'AWS Security Groups',
    shortTitle: 'Security Groups',
    difficulty: 'foundation',
    tagline:
      'Write inbound and outbound rules, then read the exact rule that allowed or denied a packet',
    minutes: 20,
  },
  {
    id: 'iam',
    title: 'AWS Identity and Access Management',
    shortTitle: 'IAM',
    difficulty: 'advanced',
    tagline: 'Write a policy, run a request, and read exactly why IAM allowed or denied it',
    minutes: 25,
  },
  {
    id: 'elb',
    title: 'Elastic Load Balancing',
    shortTitle: 'ELB',
    difficulty: 'intermediate',
    tagline: 'Wire a load balancer, break a health check, and read exactly which condition failed',
    minutes: 25,
  },
];

export interface HomeScenario {
  readonly id: string;
  readonly title: string;
  readonly situation: string;
  readonly outcome: string;
  readonly area: string;
}

export const HOME_SCENARIOS: readonly HomeScenario[] = [
  {
    id: 'health-check-timeout',
    title: 'The target that never became healthy',
    situation:
      'A load balancer reports every target as unhealthy five minutes after a deploy. The instances are running and the application responds on the box.',
    outcome:
      'The health-check port is open in the application security group but not from the load balancer group. The trace names the group and the missing rule.',
    area: 'load balancing',
  },
  {
    id: 'quiet-deny',
    title: 'An access denied with no obvious cause',
    situation:
      'A role that reads a bucket starts failing after a permissions change. Its policy still allows s3:GetObject on the bucket ARN.',
    outcome:
      'A later statement denies s3:* on the same resource. Explicit deny wins regardless of order, and the evaluation shows which statement decided it.',
    area: 'identity',
  },
  {
    id: 'no-egress',
    title: 'The instance that cannot reach the internet',
    situation:
      'A private-subnet instance cannot download packages. The subnet has a route table and the security group allows all outbound traffic.',
    outcome:
      'There is no route to a NAT gateway, and the gateway that does exist was created in a private subnet. Both are reported separately.',
    area: 'networking',
  },
];

export const GALLERY_STATS: readonly { readonly label: string; readonly value: string }[] = [
  { label: 'Consoles', value: '6' },
  { label: 'Service entries', value: '18' },
  { label: 'Authored scenarios', value: '12' },
  { label: 'Requests to a server', value: '0' },
];
