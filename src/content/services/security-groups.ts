import type { ServiceEntry } from '../types';

/**
 * Security groups. The simulator for this entry covers statefulness, allow-only
 * rules, group referencing and the difference from a network ACL.
 */
export const securityGroupsService: ServiceEntry = {
  schemaVersion: 1,
  id: 'security-groups',
  name: 'Security groups for Amazon EC2',
  shortName: 'Security groups',
  category: 'security',
  difficulty: 'foundation',
  oneLiner: 'Stateful allow lists attached to network interfaces, one per traffic direction',
  whatItDoes:
    'A security group is a stateful allow list attached to an elastic network interface, and it is the last filter before traffic reaches an instance. A new group denies all inbound traffic and allows all outbound traffic, and you add the specific sources, ports and protocols you need. There is no deny rule, and replies to allowed inbound traffic are always allowed back out even when no outbound rule matches them.',
  whenToUse: [
    'Allow port 443 only from the load balancer security group rather than from a range of addresses',
    'Let one application tier reach another by referencing the other tier group instead of a CIDR block',
    'Keep a database unreachable from the internet while allowing the application tier in',
    'Give each tier its own group so a change to one tier cannot silently widen another',
  ],
  whenNotToUse: [
    'Do not use a security group when you need to block a known-bad address; there is no deny rule, so use a network ACL or AWS Network Firewall',
    'Do not reference a peer security group when the traffic passes through a middlebox appliance; allow the appliance address or its subnet instead, because the reference only matches interfaces that carry that group',
    'Do not use a security group as a web application firewall; it cannot inspect HTTP content, paths or headers',
  ],
  keyConcepts: [
    {
      term: 'Stateful',
      definition:
        'Return traffic for a connection that an inbound rule allowed is tracked and permitted automatically, so no outbound rule is needed for the reply',
    },
    {
      term: 'Allow list',
      definition:
        'Rules can only allow traffic; the absence of a match is a deny, and AWS offers no way to write an explicit deny rule',
    },
    {
      term: 'Default behaviour',
      definition:
        'A new group has no inbound rules and one outbound rule that allows all traffic, and removing that outbound rule blocks all egress',
    },
    {
      term: 'Attachment',
      definition:
        'A group applies to a network interface, up to five groups per interface by default, and the rules of every attached group are combined',
    },
    {
      term: 'Security group referencing',
      definition:
        'Naming another group as the source allows traffic from the interfaces that group is attached to, not from the group object itself',
    },
    {
      term: 'Connection tracking',
      definition:
        'AWS tracks each flow, so a rule change applies to new connections and existing connections keep their recorded verdict',
    },
    {
      term: 'Rule source',
      definition:
        'A rule source can be a CIDR block, a single /32 address, a managed prefix list or another security group',
    },
    {
      term: 'Quotas',
      definition:
        '60 inbound and 60 outbound rules per group and 5 groups per network interface by default; both can be raised',
    },
  ],
  practicalExample:
    'Create sg-alb allowing 443 from 0.0.0.0/0, sg-app allowing 8080 from sg-alb, and sg-db allowing 3306 from sg-app. Add the middle rule with aws ec2 authorize-security-group-ingress --group-id sg-0aaa111 --protocol tcp --port 8080 --source-group sg-0bbb222. The internet can now reach only the load balancer, the load balancer can reach the application on 8080, and the database accepts connections from the application tier only. Because every group is stateful, the reply from 8080 needs no outbound rule of its own.',
  relatedServices: [
    {
      id: 'vpc',
      why: 'Groups live in a VPC and can only reference another group in the same VPC unless the VPCs are peered or joined by a transit gateway',
    },
    {
      id: 'ec2',
      why: 'Instances inherit every rule from the groups attached to their network interfaces',
    },
    {
      id: 'elb',
      why: 'A load balancer has its own group, and it must be allowed in by the target group before health checks can pass',
    },
    {
      id: 'rds',
      why: 'A database subnet group plus a group that allows 3306 from the application tier is what keeps a managed database private',
    },
  ],
  costDrivers: [
    'Security groups are free: there is no hourly charge and no charge per rule',
    'The resources the rules govern still bill normally, so allowing traffic to a NAT gateway does not change its hourly cost',
    'Reachability Analyzer and Network Access Analyzer are billed separately when you use them to debug rules',
  ],
  commonMistakes: [
    {
      mistake: 'Looking for a way to add a deny rule',
      consequence:
        'There is no deny option, so the source stays allowed until you remove the allow rule or add a network ACL in front of the subnet',
    },
    {
      mistake: 'Referencing a peer group when the traffic is routed through a middlebox appliance',
      consequence:
        'The reference only matches interfaces carrying that group, so traffic arriving from the appliance is dropped; allow the appliance address or subnet instead',
    },
    {
      mistake: 'Deleting the default outbound rule and expecting inbound connections to fail too',
      consequence:
        'Replies to allowed inbound traffic still pass because the group is stateful, so the breakage appears only on new outbound connections such as package downloads',
    },
    {
      mistake: 'Attaching five broad groups because one narrow rule was easier to add elsewhere',
      consequence:
        'The rules of every attached group are combined, so one wide-open group widens the instance and the narrow rule gives no protection',
    },
  ],
  interviewQuestions: [
    {
      question: 'What is the difference between a security group and a network ACL?',
      answer:
        'A security group is stateful and attached to a network interface. It has allow rules only, and return traffic for an allowed connection is permitted automatically. A network ACL is stateless and attached to a subnet, with numbered allow and deny rules evaluated from the lowest number, and it needs an explicit rule for return traffic. Both are evaluated, one at the subnet boundary and one at the interface.',
    },
    {
      question:
        'One security group references another in the same VPC, but traffic is still dropped. What do you check?',
      answer:
        'Whether the referenced group is actually attached to the source network interface, because the rule matches interfaces and not the group object. Then the source side: the sending instance still needs an outbound rule that permits the traffic, and a group reference in an outbound rule is also required when egress is restricted. Finally check for a middlebox, where the reference does not match and you must allow the appliance address or subnet.',
    },
    {
      question: 'Why does removing an outbound rule leave an established connection working?',
      answer:
        'The flow was already recorded in connection tracking and security groups are stateful, so replies continue to be allowed while the connection exists. The change applies to new connections, which is why an application that opens a connection per request fails at once while a long-lived pooled connection seems unaffected.',
    },
  ],
  docsUrl: 'https://docs.aws.amazon.com/vpc/latest/userguide/security-group-rules.html',
  simulatorId: 'security-groups',
};
