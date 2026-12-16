import type { ServiceEntry } from '../types';

/**
 * Amazon EC2. The simulator for this entry covers launch validation, instance
 * types, Availability Zone placement, storage and the stop/terminate difference.
 */
export const ec2Service: ServiceEntry = {
  schemaVersion: 1,
  id: 'ec2',
  name: 'Amazon Elastic Compute Cloud',
  shortName: 'EC2',
  category: 'compute',
  difficulty: 'foundation',
  oneLiner: 'Resizable virtual servers you rent by the second, with full control of the OS',
  whatItDoes:
    'You launch an instance from an Amazon Machine Image into a subnet, and it runs in that subnet Availability Zone until you stop or terminate it. The instance type fixes the vCPU, memory, network and storage bandwidth the host gives you. You own everything above the hypervisor: the operating system, patching, the application and the security group rules.',
  whenToUse: [
    'Run a workload that needs a persistent operating system, custom daemons or an installer-only licensed application',
    'Host a stateful service that needs local block storage and a network identity that does not change',
    'Lift and shift an on-premises server before you decide how to re-architect it',
    'Run batch or build jobs where a Spot discount is worth the interruption risk',
    'Learn how networking and operating systems behave when you have root access',
  ],
  whenNotToUse: [
    'Do not run a request-driven function on EC2 when Lambda removes the cost of idle capacity',
    'Do not schedule containers by hand on EC2 when ECS or EKS already does the scheduling',
    'Do not run a production database on a single instance when RDS handles backups, patching and failover',
  ],
  keyConcepts: [
    {
      term: 'Instance type',
      definition:
        'A family, generation and size such as m7g.large, where the family sets the vCPU-to-memory ratio and the size scales both',
    },
    {
      term: 'AMI',
      definition:
        'A regional image of a root volume plus launch permissions; the same AMI ID does not exist in another Region',
    },
    {
      term: 'Key pair',
      definition:
        'AWS stores the public half and injects it at launch; the private half is only ever yours and cannot be recovered',
    },
    {
      term: 'EBS volume',
      definition:
        'Network-attached block storage bound to one Availability Zone that survives a stop and can be snapshotted',
    },
    {
      term: 'Instance store',
      definition:
        'Disks attached to the physical host; the fastest storage available, and all data is lost on stop or terminate',
    },
    {
      term: 'User data',
      definition:
        'A script supplied at launch that runs on first boot only, not on every restart',
    },
    {
      term: 'Elastic IP address',
      definition:
        'A static public IPv4 address reserved in your account so a stop and start does not change the address',
    },
    {
      term: 'Instance profile',
      definition:
        'The container that attaches one IAM role to an instance, so the SDK gets temporary credentials from the metadata service',
    },
  ],
  practicalExample:
    'Launch one web server with aws ec2 run-instances --image-id ami-0abc123 --instance-type t3.micro --key-name acp-lab-key --security-group-ids sg-0a1b2c3d --subnet-id subnet-0f1e2d3c --tag-specifications "ResourceType=instance,Tags=[{Key=Name,Value=web-1a}]". The subnet decides the Availability Zone, so you never pass one separately. The AMI must exist in the instance Region and the security group must belong to the subnet VPC, or the launch is rejected. Attach an IAM role so the application can call S3 without stored keys.',
  relatedServices: [
    {
      id: 'vpc',
      why: 'The subnet, route table and network ACL determine whether the instance can reach anything',
    },
    {
      id: 'security-groups',
      why: 'Security groups attached to the instance interfaces are the only allow list for its traffic',
    },
    {
      id: 'iam',
      why: 'An instance profile gives the workload temporary credentials, replacing keys on disk',
    },
    {
      id: 'elb',
      why: 'Instances are registered in a target group so the load balancer can health check and route to them',
    },
  ],
  costDrivers: [
    'Instance hours, billed per second with a 60-second minimum, by type, Region and operating system',
    'EBS storage per GB-month plus provisioned IOPS and throughput above the gp3 baseline',
    'Public IPv4 addresses, which are charged whether they are attached to a running instance or an idle Elastic IP',
    'Data transfer out to the internet and across Availability Zones',
    'Windows or marketplace licences included in the price of the AMI',
  ],
  commonMistakes: [
    {
      mistake: 'Stopping an instance and expecting the same public IPv4 address after starting it again',
      consequence:
        'The address is released on stop, so DNS records and allow lists break until you attach an Elastic IP',
    },
    {
      mistake: 'Storing access keys in a file on the instance',
      consequence:
        'Anyone who reaches the host has long-lived credentials; an attached IAM role would have supplied temporary ones',
    },
    {
      mistake: 'Opening port 22 to 0.0.0.0/0',
      consequence:
        'Automated scanners find the port within minutes and start guessing passwords, which is how most compromised instances start',
    },
    {
      mistake: 'Running steady production load on a burstable t3 instance',
      consequence:
        'When CPU credits run out the instance drops to its baseline performance, so latency rises with no change in traffic',
    },
  ],
  interviewQuestions: [
    {
      question: 'What is the difference between stopping and terminating an instance?',
      answer:
        'Stop shuts the guest down and keeps the EBS root volume with its data; you stop paying for compute but keep paying for the volume. The public IPv4 address is released and any instance store data is lost. Terminate deletes the instance and, by default, the root EBS volume, and the instance ID is never reused.',
    },
    {
      question: 'How does an instance read from S3 without credentials on disk?',
      answer:
        'You attach an IAM role through an instance profile. The instance metadata service serves short-lived credentials that the SDK refreshes automatically. Requiring IMDSv2 means a session token is needed first, which blocks the simplest server-side request forgery attempt to read those credentials.',
    },
    {
      question: 'Why is an m7g.large usually cheaper than an m7i.large, and what is the catch?',
      answer:
        'The g suffix means Graviton, AWS-designed ARM64 processors, which AWS prices below comparable x86 instances. The catch is that your AMI, container images and native libraries must be built for arm64; an x86-only binary will not start on the instance.',
    },
  ],
  docsUrl: 'https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/concepts.html',
  simulatorId: 'ec2',
};
