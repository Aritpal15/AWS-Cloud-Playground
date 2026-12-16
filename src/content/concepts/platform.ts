import type { ConceptEntry } from '../types';

/** Platform concepts: routing health, pricing behaviour and the security split. */
export const platformConcepts: readonly ConceptEntry[] = [
  {
    schemaVersion: 1,
    id: 'target-group',
    term: 'Target group',
    definition:
      'The unit of routing in Elastic Load Balancing: a named set of targets, the protocol and port used to reach them, and the health check that decides which of them receive traffic.',
    example:
      'tg-api holds web-1a and web-2a on port 8080 with a health check on /healthz, and the listener rule for Host api.example.com forwards to it. An unhealthy target leaves rotation but stays in the group.',
    mistakeItPrevents:
      'Registering an instance with the load balancer but never adding it to the target group the listener uses, so the instance receives no traffic and reports unused.',
    relatedServiceIds: ['elb', 'ec2'],
    docsUrl:
      'https://docs.aws.amazon.com/elasticloadbalancing/latest/application/load-balancer-target-groups.html',
    difficulty: 'intermediate',
  },
  {
    schemaVersion: 1,
    id: 'health-check',
    term: 'Health check',
    definition:
      'A repeating request defined by protocol, port, path, interval, timeout, expected success code and threshold counts, whose result decides whether a target stays in service.',
    example:
      'HTTP GET /healthz every 30 seconds with a 5-second timeout, success code 200, two consecutive failures to mark a target unhealthy and five consecutive successes to return it to service.',
    mistakeItPrevents:
      'Pointing the check at a page that redirects or requires a login, so a working application is marked unhealthy and removed from rotation.',
    relatedServiceIds: ['elb', 'ec2', 'route-53'],
    docsUrl:
      'https://docs.aws.amazon.com/elasticloadbalancing/latest/application/target-group-health-checks.html',
    difficulty: 'foundation',
  },
  {
    schemaVersion: 1,
    id: 'listener-rule',
    term: 'Listener rule',
    definition:
      'A condition on an incoming request, such as host, path, header, method or source address, together with a priority and an action that chooses a target group or a fixed response.',
    example:
      'Priority 1 forwards Host api.example.com with path /v2/* to tg-api, and priority 2 forwards everything else to tg-web. One HTTPS listener on one load balancer serves both services.',
    mistakeItPrevents:
      'Standing up a second load balancer for a new path because the routing options were unknown, which doubles the hourly cost and adds no availability.',
    relatedServiceIds: ['elb'],
    docsUrl:
      'https://docs.aws.amazon.com/elasticloadbalancing/latest/application/load-balancer-listeners.html',
    difficulty: 'intermediate',
  },
  {
    schemaVersion: 1,
    id: 'eventual-consistency',
    term: 'Eventual consistency',
    definition:
      'A read may return data older than the most recent acknowledged write, because the write is confirmed before every replica has it. A strongly consistent read waits for that guarantee instead, at a higher cost.',
    example:
      'A GetItem issued straight after a PutItem can return the previous item; that read costs one capacity unit. A strongly consistent read returns the new item and costs two, and a read replica in RDS shows the same lag.',
    mistakeItPrevents:
      'Reading your own write with a default read, seeing the old value and writing again to fix it, which duplicates the side effect the first write already caused.',
    relatedServiceIds: ['dynamodb', 'rds'],
    docsUrl:
      'https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/HowItWorks.ReadConsistency.html',
    difficulty: 'intermediate',
  },
  {
    schemaVersion: 1,
    id: 'burst-credit',
    term: 'Burst credit',
    definition:
      'A burstable instance earns CPU credits whenever it runs below its baseline and spends them to run above it. When the balance reaches zero the instance is held at the baseline, unless unlimited mode is enabled and billed for it.',
    example:
      'A t3.micro earns credits at a baseline of 10 percent of one vCPU. A build that pins the CPU for twenty minutes spends the balance, and the next build stays at the baseline until credits accrue again.',
    mistakeItPrevents:
      'Benchmarking on a burstable instance with a full credit balance, then finding the production service runs at baseline throughput once the credits are gone.',
    relatedServiceIds: ['ec2', 'cloudwatch'],
    docsUrl:
      'https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/burstable-performance-instances.html',
    difficulty: 'intermediate',
  },
  {
    schemaVersion: 1,
    id: 'shared-responsibility-model',
    term: 'Shared responsibility model',
    definition:
      'The split of duties between AWS and the customer. AWS secures the infrastructure that runs every service, and the customer secures what they configure and put on it, in proportion to how managed the service is.',
    example:
      'On RDS, AWS patches the engine and the host, while you own the schema, the database users, the security group and the backup retention. On EC2 you also own the operating system patches and the volume encryption.',
    mistakeItPrevents:
      'Assuming a managed service is secure by default, when public access, weak credentials and open security groups remain the customer responsibility.',
    relatedServiceIds: ['iam', 'ec2', 'rds', 's3'],
    docsUrl: 'https://aws.amazon.com/compliance/shared-responsibility-model/',
    difficulty: 'foundation',
  },
];
