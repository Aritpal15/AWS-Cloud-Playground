import type { ConceptEntry } from '../types';

/** Networking concepts: the vocabulary the VPC simulator assumes you have. */
export const networkConcepts: readonly ConceptEntry[] = [
  {
    schemaVersion: 1,
    id: 'region-and-availability-zone',
    term: 'Region and Availability Zone',
    definition:
      'A Region is a geographic area with its own independent infrastructure. An Availability Zone is one or more discrete data centres inside that Region, with separate power, cooling and network, so a failure in one zone does not take the others with it.',
    example:
      'us-east-1 is a Region and us-east-1a, us-east-1b and us-east-1c are its Availability Zones. A subnet, an EBS volume and a NAT gateway each belong to exactly one zone, which is why a two-zone design needs one of each per zone.',
    mistakeItPrevents:
      'Building a two-tier application in a single Availability Zone and calling it highly available, when one zonal failure stops the whole application.',
    relatedServiceIds: ['vpc', 'ec2', 'rds', 'elb'],
    docsUrl:
      'https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/using-regions-availability-zones.html',
    difficulty: 'foundation',
  },
  {
    schemaVersion: 1,
    id: 'cidr',
    term: 'CIDR block',
    definition:
      'Classless Inter-Domain Routing notation is an address followed by a slash and a prefix length, where the prefix length states how many leading bits name the network and the rest name hosts.',
    example:
      '10.20.0.0/16 covers 65,536 addresses from 10.20.0.0 to 10.20.255.255. A subnet at 10.20.11.0/24 covers 256 addresses inside it, and AWS reserves five of those in every subnet.',
    mistakeItPrevents:
      'Choosing a /24 VPC because the number looks tidy, then discovering that a VPC range cannot be enlarged and a two-zone build has too few addresses left for instances.',
    relatedServiceIds: ['vpc', 'ec2'],
    docsUrl: 'https://docs.aws.amazon.com/vpc/latest/userguide/vpc-cidr-blocks.html',
    difficulty: 'foundation',
  },
  {
    schemaVersion: 1,
    id: 'route-table',
    term: 'Route table',
    definition:
      'A set of rules that map a destination range to a target such as an internet gateway, a NAT gateway, a network interface or another VPC. A subnet follows exactly one route table, and the local route for the VPC range is always present.',
    example:
      'The table for app-private-1a holds 10.20.0.0/16 → local and 0.0.0.0/0 → nat-0a1b2c, the NAT gateway in the public subnet 10.20.1.0/24. The public table holds 0.0.0.0/0 → igw-0ff11 instead.',
    mistakeItPrevents:
      'Attaching an internet gateway and assuming a subnet became public, when its route table still has no default route and its instances cannot leave the VPC.',
    relatedServiceIds: ['vpc', 'ec2', 'elb'],
    docsUrl: 'https://docs.aws.amazon.com/vpc/latest/userguide/RouteTables.html',
    difficulty: 'foundation',
  },
  {
    schemaVersion: 1,
    id: 'longest-prefix-match',
    term: 'Longest prefix match',
    definition:
      'When several routes match a destination, the router uses the most specific one, meaning the route with the longest matching prefix. Order in the table does not matter, and the biggest range is never preferred.',
    example:
      'With 10.20.0.0/16 → local and 0.0.0.0/0 → igw-0ff11 in one table, traffic to 10.20.4.9 follows the local route, and only traffic outside the VPC range goes to the gateway.',
    mistakeItPrevents:
      'Expecting a 0.0.0.0/0 route to a firewall appliance to inspect VPC-to-VPC traffic, which the more specific local route keeps inside the VPC.',
    relatedServiceIds: ['vpc'],
    docsUrl: 'https://docs.aws.amazon.com/vpc/latest/userguide/RouteTables.html',
    difficulty: 'intermediate',
  },
  {
    schemaVersion: 1,
    id: 'internet-gateway-vs-nat-gateway',
    term: 'Internet gateway and NAT gateway',
    definition:
      'An internet gateway is attached to the VPC and translates between a public address and the private address in both directions. A NAT gateway sits in a public subnet and lets private resources start outbound connections that inbound traffic cannot use.',
    example:
      'A web instance with an Elastic IP reaches the internet through igw-0ff11 and can be reached from it. A private application instance reaches the internet through nat-0a1b2c, which rewrites the source address, so replies come back but no client outside can open a connection in.',
    mistakeItPrevents:
      'Giving private instances public addresses because they need to download packages, when a NAT gateway or a VPC endpoint would reach the internet without exposing them.',
    relatedServiceIds: ['vpc', 'ec2', 'lambda'],
    docsUrl: 'https://docs.aws.amazon.com/vpc/latest/userguide/vpc-nat-gateway.html',
    difficulty: 'intermediate',
  },
  {
    schemaVersion: 1,
    id: 'public-vs-private-subnet',
    term: 'Public and private subnet',
    definition:
      'These words describe routing, not a setting on the subnet. A public subnet is one whose route table sends 0.0.0.0/0 to an internet gateway; a private subnet is one that does not.',
    example:
      'app-public-1a at 10.20.1.0/24 routes 0.0.0.0/0 to igw-0ff11. app-private-1a at 10.20.11.0/24 routes 0.0.0.0/0 to the NAT gateway. An instance in the public subnet also needs a public address before the internet can reach it.',
    mistakeItPrevents:
      'Trusting a subnet name such as private when its route table still points at an internet gateway, which is how databases end up reachable from outside.',
    relatedServiceIds: ['vpc', 'ec2'],
    docsUrl: 'https://docs.aws.amazon.com/vpc/latest/userguide/VPC_Internet_Gateway.html',
    difficulty: 'foundation',
  },
];
