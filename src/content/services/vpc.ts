import type { ServiceEntry } from '../types';

/**
 * Amazon VPC. The simulator for this entry covers CIDR planning, subnet sizing,
 * route tables, gateways and the difference between public and private subnets.
 */
export const vpcService: ServiceEntry = {
  schemaVersion: 1,
  id: 'vpc',
  name: 'Amazon Virtual Private Cloud',
  shortName: 'VPC',
  category: 'network',
  difficulty: 'intermediate',
  oneLiner: 'Your own isolated network inside one Region, with subnets, routes and gateways',
  whatItDoes:
    'A VPC is an IPv4 range you own inside a single Region, divided into subnets that each sit in one Availability Zone. Route tables decide where traffic goes, an internet gateway connects the VPC to the internet, and network ACLs plus security groups filter what is allowed. Two VPCs are isolated from each other unless you join them with peering, a transit gateway or PrivateLink.',
  whenToUse: [
    'Give a team an address space and a blast radius that no other workload shares',
    'Separate internet-facing load balancers from private application and database subnets',
    'Connect to an on-premises network with a VPN or Direct Connect and control the routing yourself',
    'Reach S3 or DynamoDB privately with a gateway endpoint instead of leaving through the internet',
  ],
  whenNotToUse: [
    'Do not build one VPC per environment when separate accounts or subnets already isolate them, because every NAT gateway is billed hourly',
    'Do not put production in the default VPC; it is pre-wired for internet access and you did not design it',
    'Do not pick CIDR ranges that overlap if you may peer later, because overlap cannot be fixed after creation',
  ],
  keyConcepts: [
    {
      term: 'CIDR block',
      definition:
        'The IPv4 range of the VPC, between /16 and /28, which cannot be resized after creation',
    },
    {
      term: 'Subnet',
      definition:
        'A slice of the VPC range in exactly one Availability Zone; AWS reserves five addresses in every subnet',
    },
    {
      term: 'Route table',
      definition:
        'A set of destination-to-target rules; a subnet uses exactly one, and the local route for the VPC range is always present',
    },
    {
      term: 'Internet gateway',
      definition:
        'A VPC-attached, horizontally scaled gateway that translates between private and public IPv4 addresses',
    },
    {
      term: 'NAT gateway',
      definition:
        'A managed address translator in a public subnet that lets private subnets start outbound connections and refuses inbound ones',
    },
    {
      term: 'Network ACL',
      definition:
        'A stateless, numbered allow-and-deny list evaluated once as traffic enters or leaves a subnet',
    },
    {
      term: 'Security group',
      definition:
        'A stateful allow list attached to an elastic network interface and evaluated per direction of traffic',
    },
    {
      term: 'VPC endpoint',
      definition:
        'A private path from the VPC to a supported AWS service, either a gateway endpoint in a route table or an interface endpoint in a subnet',
    },
  ],
  practicalExample:
    'Create the network with aws ec2 create-vpc --cidr-block 10.20.0.0/16, then add public subnets 10.20.1.0/24 and 10.20.2.0/24 in two Availability Zones. Attach an internet gateway and give the public route table a 0.0.0.0/0 route to it. Create a NAT gateway in each public subnet with its own Elastic IP, and point the private route table for 10.20.11.0/24 at the NAT gateway in the same Availability Zone. One NAT gateway per zone means an Availability Zone failure does not take outbound internet access with it.',
  relatedServices: [
    {
      id: 'ec2',
      why: 'Every instance gets its private address from a subnet and its traffic obeys that subnet route table',
    },
    {
      id: 'elb',
      why: 'A load balancer is attached to subnets and only receives traffic that those subnets can route',
    },
    {
      id: 'security-groups',
      why: 'Security groups live in the VPC and can only reference other groups in the same VPC unless the VPCs are joined',
    },
    {
      id: 'route-53',
      why: 'A private hosted zone is associated with a VPC, so names resolve only inside that network',
    },
  ],
  costDrivers: [
    'NAT gateway hours plus data processed per GB, billed per gateway per Availability Zone',
    'Public IPv4 addresses, charged for every address in use including idle Elastic IPs',
    'Interface endpoints, billed per hour per Availability Zone and per GB processed',
    'Data transfer between Availability Zones, out to the internet and over a VPN or Direct Connect',
    'VPC flow logs delivered to S3 or CloudWatch Logs, billed as storage and ingestion',
  ],
  commonMistakes: [
    {
      mistake: 'Sizing a VPC at /24',
      consequence:
        'You get 256 addresses, five are reserved in every subnet, and the range cannot be enlarged, so a two-Availability-Zone build hits the limit early',
    },
    {
      mistake: 'Running a single NAT gateway for every Availability Zone',
      consequence:
        'The private subnets in the other zone lose internet access when that zone fails, and cross-zone traffic is billed on top',
    },
    {
      mistake: 'Assuming an attached internet gateway makes a subnet public',
      consequence:
        'A subnet is public only when its route table sends 0.0.0.0/0 to the gateway, and instances still need a public address for the return path',
    },
    {
      mistake: 'Choosing overlapping CIDR ranges for VPCs that must peer',
      consequence: 'Peering fails outright, and the only repair is rebuilding one VPC with a new address range',
    },
  ],
  interviewQuestions: [
    {
      question: 'What makes a subnet public?',
      answer:
        'A route table association that contains a route for 0.0.0.0/0 with an internet gateway as its target. The instances in it also need a public IPv4 address or an Elastic IP, because the gateway performs one-to-one translation to that address; without one, reply traffic has nowhere to return to.',
    },
    {
      question: 'Why does a NAT gateway sit in a public subnet, and why do you run one per Availability Zone?',
      answer:
        'It needs a route to the internet gateway and an Elastic IP so it can translate outbound traffic for the private subnets. A NAT gateway is created inside a single subnet, which belongs to a single Availability Zone, so each zone needs its own gateway to survive a zonal failure and to keep traffic inside the zone.',
    },
    {
      question: 'How does an instance in a private subnet reach S3 without a NAT gateway?',
      answer:
        'Add a gateway endpoint for S3 to the subnet route table. The route table then sends traffic for the S3 prefix list to the endpoint rather than to 0.0.0.0/0. Gateway endpoints are free, whereas the interface endpoint alternative is billed per hour and per GB.',
    },
  ],
  docsUrl: 'https://docs.aws.amazon.com/vpc/latest/userguide/vpc-cidr-blocks.html',
  simulatorId: 'vpc',
};
