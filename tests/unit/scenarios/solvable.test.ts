import { describe, expect, it } from 'vitest';
import { evaluateScenario } from '@modules/scenarios/engine';
import { SCENARIOS, getScenario } from '@modules/scenarios/data';
import { mapList, patch, readRecords, replaceList } from '@modules/scenarios/data/support/records';

/**
 * Solvability.
 *
 * Every scenario must be winnable: there has to exist a state a learner can
 * actually reach in the console that passes all of its checks and breaks none of
 * its guardrails. Each builder below applies the fix the scenario is teaching,
 * so a check that can never pass — a finding that survives every legal edit, a
 * second check that contradicts the first — fails here rather than in front of a
 * learner.
 *
 * These fixtures edit state directly instead of replaying console operations, so
 * what they prove is the scoring contract, not the operation layer. The
 * simulator suites cover the operations themselves.
 */

type State = Record<string, unknown>;

function baseOf(id: string): State {
  const scenario = getScenario(id);
  if (!scenario) throw new Error(`No scenario ${id}`);
  return scenario.createState();
}

function updatePolicy(state: State, name: string, document: unknown): State {
  return mapList(state, 'policies', (policy) =>
    policy.name === name
      ? patch(policy, { document: JSON.stringify(document, null, 2) })
      : policy,
  );
}

function withRoutes(state: State, tableName: string, routes: readonly unknown[]): State {
  return mapList(state, 'routeTables', (table) =>
    table.name === tableName ? patch(table, { routes }) : table,
  );
}

const NAT_ROUTE = (id: string, natId: string): Record<string, unknown> => ({
  id,
  destination: '0.0.0.0/0',
  target: { kind: 'nat', id: natId },
  status: 'active',
});

/* ---------------------------- Amazon S3 ---------------------------------- */

function solveS3Media(): State {
  return mapList(baseOf('s3-public-media-exposure'), 'buckets', (bucket) => {
    if (bucket.name !== 'media-origin') return bucket;
    const kept = readRecords(bucket, 'policy').filter((statement) => statement.principal !== '*');
    return patch(bucket, {
      blockPublicAccess: {
        blockPublicAcls: true,
        ignorePublicAcls: true,
        blockPublicPolicy: true,
        restrictPublicBuckets: true,
      },
      policy: [
        ...kept,
        {
          id: 'stmt-app-read',
          sid: 'AllowAppRoleRead',
          effect: 'Allow',
          principal: 'account',
          actions: ['s3:GetObject'],
          resource: 'objects',
        },
      ],
    });
  });
}

function solveS3Retention(): State {
  return mapList(baseOf('s3-invoice-retention'), 'buckets', (bucket) => {
    if (bucket.name !== 'logs-archive') return bucket;
    return patch(bucket, {
      versioning: 'enabled',
      defaultEncryption: 'SSE-S3',
      lifecycleRules: [
        {
          id: 'rule-invoice-retention',
          name: 'Expire invoice exports',
          prefix: '',
          enabled: true,
          transitions: [{ id: 'tr-invoice-ia', afterDays: 30, storageClass: 'STANDARD_IA' }],
          expirationDays: 400,
          noncurrentExpirationDays: 30,
        },
      ],
    });
  });
}

/* ---------------------------- Amazon EC2 ---------------------------------- */

function solveEc2Spread(): State {
  return mapList(baseOf('ec2-single-zone-fleet'), 'instances', (instance) =>
    instance.name === 'web-2'
      ? patch(instance, { availabilityZone: 'us-east-1b', subnetId: 'subnet-0b2' })
      : instance,
  );
}

function solveEc2Storage(): State {
  const base = baseOf('ec2-leftover-storage');
  const volumes = readRecords(base, 'volumes')
    .filter((volume) => volume.id !== 'vol-db-legacy-data')
    .map((volume) => {
      if (volume.id === 'vol-web-2-root') return patch(volume, { encrypted: true });
      if (volume.id === 'vol-web-2-uploads') return patch(volume, { type: 'gp3' });
      if (volume.id === 'vol-batch-worker-st1') return patch(volume, { deleteOnTermination: true });
      return volume;
    });
  return replaceList(base, 'volumes', volumes);
}

/* ---------------------------- Amazon VPC ---------------------------------- */

function solveVpcEgress(): State {
  const base = baseOf('vpc-private-egress');
  const withA = withRoutes(base, 'private-1a-rtb', [NAT_ROUTE('route-private-a', 'nat-a')]);
  return withRoutes(withA, 'private-1b-rtb', [NAT_ROUTE('route-private-b', 'nat-a')]);
}

function solveVpcZonalNat(): State {
  const base = baseOf('vpc-single-nat-egress');
  const nats = [
    ...readRecords(base, 'natGateways'),
    { id: 'nat-b', name: 'prod-nat-1b', vpcId: 'vpc-main', subnetId: 'subnet-public-b', publicIp: '203.0.113.11' },
  ];
  return withRoutes(replaceList(base, 'natGateways', nats), 'private-1b-rtb', [
    NAT_ROUTE('route-private-b', 'nat-b'),
  ]);
}

/* ------------------------- Security groups -------------------------------- */

function solveSgAdminPort(): State {
  const base = baseOf('sg-admin-port-open');
  const groups = readRecords(base, 'groups').map((group) => {
    if (group.id !== 'sg-web') return group;
    return patch(group, {
      inbound: readRecords(group, 'inbound').map((rule) =>
        rule.id === 'r-web-22' ? patch(rule, { peer: { kind: 'cidr', value: '203.0.113.0/24' } }) : rule,
      ),
    });
  });
  return replaceList(base, 'groups', groups);
}

function solveSgHygiene(): State {
  const base = baseOf('sg-rule-hygiene');
  const groups = readRecords(base, 'groups').map((group) => {
    const inbound = readRecords(group, 'inbound').filter(
      (rule) =>
        rule.id !== 'r-app-8080-copy' && rule.id !== 'r-web-440-450' && rule.id !== 'r-db-all',
    );
    if (group.id !== 'sg-app') return patch(group, { inbound });
    return patch(group, {
      inbound,
      outbound: [
        {
          id: 'r-app-egress',
          protocol: 'all',
          direction: 'outbound',
          peer: { kind: 'cidr', value: '0.0.0.0/0' },
          description: 'Allow all outbound traffic (AWS default)',
        },
      ],
    });
  });
  return replaceList(base, 'groups', groups);
}

/* ------------------------------- IAM -------------------------------------- */

function solveIamDeployScope(): State {
  return updatePolicy(baseOf('iam-deploy-role-least-privilege'), 'DeployPowerUser', {
    Version: '2012-10-17',
    Statement: [
      {
        Sid: 'PublishRelease',
        Effect: 'Allow',
        Action: ['s3:PutObject', 's3:GetObject'],
        Resource: ['arn:aws:s3:::acp-releases/*'],
      },
      {
        Sid: 'ListReleaseBucket',
        Effect: 'Allow',
        Action: ['s3:ListBucket'],
        Resource: ['arn:aws:s3:::acp-releases'],
      },
      {
        Sid: 'DescribeForDeploy',
        Effect: 'Allow',
        Action: ['ec2:DescribeInstances'],
        Resource: ['*'],
      },
    ],
  });
}

function solveIamTrust(): State {
  const base = baseOf('iam-open-trust-policy');
  const roles = readRecords(base, 'roles').map((role) =>
    role.id === 'role-app-runtime'
      ? patch(role, {
          assumeRolePolicyDocument: JSON.stringify(
            {
              Version: '2012-10-17',
              Statement: [
                {
                  Sid: 'AllowStorefrontInstances',
                  Effect: 'Allow',
                  Principal: { Service: ['ec2.amazonaws.com'] },
                  Action: 'sts:AssumeRole',
                },
              ],
            },
            null,
            2,
          ),
        })
      : role,
  );
  return replaceList(base, 'roles', roles);
}

/* --------------------------- Elastic Load Balancing ----------------------- */

function solveElbWeb(): State {
  const base = baseOf('elb-unhealthy-web-targets');
  const groups = readRecords(base, 'securityGroups').map((group) =>
    group.id === 'sg-web-broken'
      ? patch(group, {
          inbound: [
            ...readRecords(group, 'inbound'),
            {
              id: 'sg-web-broken-80',
              protocol: 'tcp',
              fromPort: 80,
              toPort: 80,
              sourceKind: 'security-group',
              source: 'sg-alb',
            },
          ],
        })
      : group,
  );
  return mapList(replaceList(base, 'securityGroups', groups), 'targetGroups', (group) =>
    group.id === 'tg-web'
      ? patch(group, {
          targets: readRecords(group, 'targets').map((target) =>
            target.id === 'target-web-b' ? patch(target, { respondsWith: 200 }) : target,
          ),
        })
      : group,
  );
}

function solveElbApi(): State {
  const base = baseOf('elb-api-target-unreachable');
  const subnets = readRecords(base, 'subnets').map((subnet) =>
    subnet.id === 'subnet-app-1c' ? patch(subnet, { routeTableId: 'rtb-app' }) : subnet,
  );
  const groups = readRecords(base, 'targetGroups').map((group) =>
    group.id === 'tg-api' ? patch(group, { deregistrationDelaySeconds: 300 }) : group,
  );
  const withGroups = replaceList(replaceList(base, 'subnets', subnets), 'targetGroups', groups);
  return mapList(withGroups, 'loadBalancers', (loadBalancer) =>
    loadBalancer.id === 'lb-app'
      ? patch(loadBalancer, {
          idleTimeoutSeconds: 130,
          listeners: readRecords(loadBalancer, 'listeners').map((listener) =>
            listener.id === 'listener-https'
              ? patch(listener, { tlsPolicy: 'ELBSecurityPolicy-TLS13-1-2-2021-06' })
              : listener,
          ),
        })
      : loadBalancer,
  );
}

const SOLUTIONS: Readonly<Record<string, () => State>> = {
  's3-public-media-exposure': solveS3Media,
  's3-invoice-retention': solveS3Retention,
  'ec2-single-zone-fleet': solveEc2Spread,
  'ec2-leftover-storage': solveEc2Storage,
  'vpc-private-egress': solveVpcEgress,
  'vpc-single-nat-egress': solveVpcZonalNat,
  'sg-admin-port-open': solveSgAdminPort,
  'sg-rule-hygiene': solveSgHygiene,
  'iam-deploy-role-least-privilege': solveIamDeployScope,
  'iam-open-trust-policy': solveIamTrust,
  'elb-unhealthy-web-targets': solveElbWeb,
  'elb-api-target-unreachable': solveElbApi,
};

describe('every scenario is solvable', () => {
  it('has a solved fixture for each shipped scenario', () => {
    expect(Object.keys(SOLUTIONS).sort()).toEqual(SCENARIOS.map((scenario) => scenario.id).sort());
  });

  it('reaches a pass, with no check failing and no guardrail broken', () => {
    for (const scenario of SCENARIOS) {
      const solve = SOLUTIONS[scenario.id];
      expect(solve, scenario.id).toBeDefined();
      const evaluation = evaluateScenario(scenario, (solve as () => State)());
      const failures = evaluation.checks
        .filter((check) => !check.passed)
        .map((check) => `${check.id}: ${check.error ?? 'failed'}`);
      expect(failures, scenario.id).toEqual([]);
      expect(evaluation.guardrailViolations, scenario.id).toEqual([]);
      expect(evaluation.score, scenario.id).toBe(100);
      expect(evaluation.passed, scenario.id).toBe(true);
    }
  });
});
