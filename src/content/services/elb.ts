import type { ServiceEntry } from '../types';

/**
 * Elastic Load Balancing. The simulator for this entry covers listeners, rules,
 * target groups and health checks.
 */
export const elbService: ServiceEntry = {
  schemaVersion: 1,
  id: 'elb',
  name: 'Elastic Load Balancing',
  shortName: 'ELB',
  category: 'network',
  difficulty: 'intermediate',
  oneLiner: 'One DNS name across healthy targets, with layer 7 or layer 4 routing options',
  whatItDoes:
    'A load balancer gives clients one DNS name and distributes traffic across healthy targets in several Availability Zones. A listener decides which protocol and port it accepts, listener rules match host, path or header and forward to a target group, and each target group health checks its own targets. Application Load Balancers work at layer 7 for HTTP, HTTPS and gRPC; Network Load Balancers work at layer 4 for TCP, UDP and TLS.',
  whenToUse: [
    'Spread HTTP traffic across instances in at least two Availability Zones behind one name',
    'Send app.example.com/api to one service and static.example.com to another without extra load balancers',
    'Terminate TLS with an ACM certificate and forward plain HTTP to targets inside the VPC',
    'Give a TCP service one static IP per Availability Zone and preserve client source addresses with a Network Load Balancer',
    'Register a Lambda function behind an Application Load Balancer to keep one HTTP entry point',
  ],
  whenNotToUse: [
    'Do not put a load balancer in front of a single instance that never scales; the hourly charge buys no availability',
    'Do not use a load balancer as a CDN; CloudFront caches content at the edge and a load balancer does not',
    'Do not choose a Classic Load Balancer for new work; it has no target groups and no host or path rules',
  ],
  keyConcepts: [
    {
      term: 'Listener',
      definition:
        'The protocol and port the load balancer accepts connections on, plus a default action used when no rule matches',
    },
    {
      term: 'Listener rule',
      definition:
        'A condition on host, path, header, method or source address with a priority and an action, evaluated in priority order',
    },
    {
      term: 'Target group',
      definition:
        'The targets, the protocol and port used to reach them, and the health check settings that decide who receives traffic',
    },
    {
      term: 'Health check',
      definition:
        'A repeating request defined by protocol, path, interval, timeout, success code and threshold counts, which decides whether a target is in service',
    },
    {
      term: 'Target health state',
      definition:
        'One of initial, healthy, unhealthy, unused or draining, where unused usually means the target or its Availability Zone is not in use',
    },
    {
      term: 'Deregistration delay',
      definition:
        'The drain period after a target is removed, 300 seconds by default, during which in-flight requests finish',
    },
    {
      term: 'Cross-zone load balancing',
      definition:
        'Whether each load balancer node sends traffic only within its own Availability Zone or to healthy targets in every enabled zone',
    },
    {
      term: 'Fail open',
      definition:
        'When every target in every enabled zone is unhealthy, the load balancer sends traffic to all of them anyway rather than returning 503',
    },
  ],
  practicalExample:
    'Create an Application Load Balancer in two public subnets, then a target group named tg-web with protocol HTTP on port 8080 and a health check on /healthz expecting 200. Register web-1a and web-2a as instance targets. Add a listener on 443 with an ACM certificate and a default action that forwards to tg-web. The load balancer calls /healthz every 30 seconds with a 5-second timeout, marks a target unhealthy after two consecutive failures, and returns it to service after five consecutive successes.',
  relatedServices: [
    {
      id: 'ec2',
      why: 'Instances are registered in a target group and must pass the health check before the load balancer sends them traffic',
    },
    {
      id: 'acm',
      why: 'A public certificate for an HTTPS listener is issued and renewed by ACM, free, in the load balancer Region',
    },
    {
      id: 'route-53',
      why: 'An alias record points a custom name at the load balancer without a TTL mismatch on the address',
    },
    {
      id: 'security-groups',
      why: 'The load balancer group must allow clients in, and the target group must allow the load balancer to reach the health check port',
    },
  ],
  costDrivers: [
    'An hourly charge per load balancer in each enabled Availability Zone',
    'Capacity units for new connections, active connections, processed bytes and, on an Application Load Balancer, rule evaluations',
    'Cross-zone data transfer when traffic crosses Availability Zone boundaries',
    'Data transfer out to the internet from the load balancer nodes',
    'The targets themselves, which keep billing whatever the load balancer decides',
  ],
  commonMistakes: [
    {
      mistake: 'Pointing the health check at a page that answers with a 302 redirect',
      consequence:
        'The default success code is 200 only, so every check fails with a response code mismatch and the target never enters service',
    },
    {
      mistake: 'Attaching the load balancer to two Availability Zones but registering targets in one',
      consequence:
        'Half the capacity sits idle and the design still depends on the single zone that holds every target',
    },
    {
      mistake: 'Forgetting a rule that lets the load balancer reach the target security group',
      consequence:
        'Health checks and requests are dropped at the target interface, so the target stays unhealthy with no error in the application log',
    },
    {
      mistake: 'Deregistering a target with the drain delay set to zero during a deploy',
      consequence:
        'In-flight requests are cut mid-response, which is exactly what the default 300-second delay exists to prevent',
    },
  ],
  interviewQuestions: [
    {
      question: 'A target shows unhealthy, but the application answers on the instance. What do you check?',
      answer:
        'Start with the target group health check settings: protocol, port, path and success code. Then confirm the target security group allows that port from the load balancer security group, that the target subnet route table reaches the load balancer, and that the target Availability Zone is enabled on the load balancer. A target in a zone that is not enabled reports unused, not unhealthy, which points at the load balancer configuration instead.',
    },
    {
      question: 'When do you choose a Network Load Balancer over an Application Load Balancer?',
      answer:
        'When you need layer 4 behaviour: a static IP per Availability Zone, source address preservation, or very high throughput with low latency for TCP or UDP. A Network Load Balancer does not parse HTTP, so host and path routing need an Application Load Balancer. Choose the Application Load Balancer when you need HTTP routing, authentication actions or Lambda targets.',
    },
    {
      question: 'What happens when every registered target is unhealthy?',
      answer:
        'The load balancer fails open and routes to all targets in all enabled Availability Zones despite the failed checks. That keeps a partially working service reachable instead of returning 503 to every client. Alarm on the healthy host count rather than assuming the load balancer will refuse traffic when the fleet is unhealthy.',
    },
  ],
  docsUrl:
    'https://docs.aws.amazon.com/elasticloadbalancing/latest/application/load-balancer-target-groups.html',
  simulatorId: 'elb',
};
