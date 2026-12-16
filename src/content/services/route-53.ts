import type { ServiceEntry } from '../types';

/** Amazon Route 53: authoritative DNS, domain registration and health checks. */
export const route53Service: ServiceEntry = {
  schemaVersion: 1,
  id: 'route-53',
  name: 'Amazon Route 53',
  shortName: 'Route 53',
  category: 'network',
  difficulty: 'foundation',
  oneLiner: 'Authoritative DNS, domain registration and health-checked routing for your names',
  whatItDoes:
    'Route 53 is an authoritative DNS service: you create a hosted zone for a domain and it answers queries for the records in that zone. Records can carry routing policies that choose between several answers by weight, latency, health or geography. The same service registers domains and runs the health checks that those policies depend on.',
  whenToUse: [
    'Host the DNS for a domain you registered through Route 53 or transferred to it',
    'Point a custom name at an AWS resource with an alias record so the answer follows the resource',
    'Send traffic to a standby Region with failover routing and a health check',
    'Split a small share of traffic to a new version with weighted records',
    'Resolve internal names only inside your VPCs with a private hosted zone',
  ],
  whenNotToUse: [
    'Do not use Route 53 health checks as your whole monitoring story; they test reachability, not application correctness',
    'Do not design DNS failover to be instant; resolvers keep the old answer until the TTL expires',
    'Do not hardcode load balancer addresses in A records when an alias record can follow the target',
  ],
  keyConcepts: [
    {
      term: 'Hosted zone',
      definition:
        'The container for the records of one domain, either public or private to the VPCs it is associated with',
    },
    {
      term: 'Alias record',
      definition:
        'A record that points at an AWS resource such as a load balancer, bucket or distribution, and can be created at the zone apex',
    },
    {
      term: 'CNAME record',
      definition:
        'A record that maps one name to another name; DNS does not allow one at the zone apex',
    },
    {
      term: 'TTL',
      definition:
        'How long a resolver may cache an answer, which sets the fastest failover you can achieve',
    },
    {
      term: 'Routing policy',
      definition:
        'How Route 53 chooses among several answers: simple, weighted, latency, failover, geolocation, geoproximity, multivalue or IP-based',
    },
    {
      term: 'Health check',
      definition:
        'A test Route 53 runs against an endpoint, whose failure withholds the associated record from answers',
    },
    {
      term: 'Zone apex',
      definition:
        'The bare domain such as example.com; a CNAME is not allowed there, which is why alias records exist',
    },
    {
      term: 'Private hosted zone',
      definition:
        'A zone that answers queries only from the VPCs you associate with it',
    },
  ],
  practicalExample:
    'Register example.com and create a public hosted zone. Add an A alias record for www and another for the zone apex, both pointing at the Application Load Balancer. Alias records cannot carry their own TTL, so they inherit the target value, which is 60 seconds for a load balancer. For api.example.com, add a failover record set: the primary alias to the us-east-1 load balancer with a health check and the secondary to the eu-west-1 load balancer. With a 60-second inherited TTL, resolvers stop returning the failed Region within about a minute.',
  relatedServices: [
    {
      id: 'elb',
      why: 'Alias records are the supported way to point a custom name at a load balancer',
    },
    {
      id: 'cloudfront',
      why: 'A distribution needs an alternate domain name backed by a certificate and a DNS record',
    },
    {
      id: 's3',
      why: 'A bucket configured for static website hosting can be reached through an alias record without a CNAME at the apex',
    },
    {
      id: 'vpc',
      why: 'A private hosted zone only answers inside the VPCs associated with it',
    },
  ],
  costDrivers: [
    'A monthly charge per hosted zone, plus a small charge at creation',
    'Queries, billed per million, and more for queries to records other than aliases',
    'Health checks, billed per check per month, with optional HTTPS and string matching',
    'Domain registration and renewal at the registrar price for the TLD',
  ],
  commonMistakes: [
    {
      mistake: 'Creating a CNAME at the zone apex',
      consequence:
        'Route 53 rejects the record; the apex needs an alias record or an A record, which is the reason alias records exist',
    },
    {
      mistake: 'Setting a one-hour TTL and expecting immediate failover',
      consequence:
        'Resolvers keep the old answer for up to an hour, so users keep reaching the failed Region long after the health check noticed',
    },
    {
      mistake: 'Hardcoding the load balancer IP addresses in A records',
      consequence:
        'Load balancer nodes are replaced and addresses change, so some clients keep dialling an address that no longer answers',
    },
    {
      mistake: 'Creating a private hosted zone and not associating it with the VPC',
      consequence:
        'The names never resolve inside the VPC, and the failure looks like a broken application rather than a DNS mistake',
    },
  ],
  interviewQuestions: [
    {
      question: 'What is the difference between an alias record and a CNAME?',
      answer:
        'A CNAME maps a name to another name and cannot exist at the zone apex, because the apex already has SOA and NS records. An alias record maps a name to an AWS resource, works at the apex, and follows the target when its addresses change. Queries to alias records that point at AWS resources are not charged, while queries to CNAME records are.',
    },
    {
      question: 'How fast can Route 53 fail over to a standby Region?',
      answer:
        'No faster than the health check plus the TTL. A health check marks a target unhealthy after three consecutive failures by default, and resolvers then cache the previous answer for the record TTL. A 60-second TTL with a 10-second health check interval is a common starting point; lowering the TTL below the health check interval does not make failover faster.',
    },
    {
      question: 'When do you need a private hosted zone?',
      answer:
        'When internal names must resolve only inside your VPCs, for example db.internal.example.com pointing at a database endpoint. You create the zone, associate it with the VPCs that need it, and keep the public zone separate so the internal name is never published to the internet.',
    },
  ],
  docsUrl: 'https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/ResourceRecordTypes.html',
};
