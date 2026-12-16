import type { ServiceEntry } from '../types';

/** Amazon EKS: managed Kubernetes control plane, node models and pod identity. */
export const eksService: ServiceEntry = {
  schemaVersion: 1,
  id: 'eks',
  name: 'Amazon Elastic Kubernetes Service',
  shortName: 'EKS',
  category: 'compute',
  difficulty: 'advanced',
  oneLiner: 'Managed Kubernetes control plane with worker capacity in your own account',
  whatItDoes:
    'EKS runs the Kubernetes API server and etcd for you in an AWS-managed account and connects them to worker capacity in your VPC. You choose how to supply that capacity: managed node groups, self-managed nodes, Fargate profiles or EKS Auto Mode. Pods get AWS permissions through IAM roles for service accounts or EKS Pod Identity, so each workload has its own credentials instead of sharing the node role.',
  whenToUse: [
    'Run Kubernetes with a managed control plane you do not patch or back up yourself',
    'Standardise many services on the Kubernetes API, Helm charts and the surrounding tooling',
    'Give each workload its own IAM identity with IAM roles for service accounts',
    'Mix steady workloads on node groups with isolated or spiky pods on Fargate',
  ],
  whenNotToUse: [
    'Do not choose EKS for one small service; the control plane has a fixed hourly cost and a wide operational surface',
    'Do not choose EKS when the team has no Kubernetes experience and ECS covers the requirement',
    'Do not run your own control plane on EC2 unless you need a version or configuration AWS does not offer',
  ],
  keyConcepts: [
    {
      term: 'Control plane',
      definition:
        'The API server, scheduler and etcd that AWS runs in an account you do not manage, billed hourly per cluster',
    },
    {
      term: 'Managed node group',
      definition:
        'A group of EC2 worker nodes that EKS creates, upgrades and drains as part of a cluster version change',
    },
    {
      term: 'Fargate profile',
      definition:
        'A rule that runs pods matching a namespace and label selector on Fargate capacity instead of on nodes',
    },
    {
      term: 'IAM roles for service accounts',
      definition:
        'A mapping from a Kubernetes service account to an IAM role through the cluster OIDC provider, so one pod gets its own credentials',
    },
    {
      term: 'EKS Pod Identity',
      definition:
        'The agent-based alternative that associates an IAM role with a service account without an OIDC provider per cluster',
    },
    {
      term: 'VPC CNI',
      definition:
        'The plugin that gives each pod a real address from the subnet range, so pod addresses consume subnet space',
    },
    {
      term: 'Cluster endpoint access',
      definition:
        'Whether the API server endpoint is public, private or both, which decides where kubectl and nodes can connect from',
    },
    {
      term: 'Access entries',
      definition:
        'The mapping from IAM principals to Kubernetes users and groups, alongside the older aws-auth ConfigMap',
    },
  ],
  practicalExample:
    'Create the cluster with aws eks create-cluster --name acp-lab --role-arn arn:aws:iam::111122223333:role/acp-eks-cluster-role --resources-vpc-config subnetIds=subnet-0a1b,subnet-0c2d,endpointPublicAccess=false,endpointPrivateAccess=true. Add a managed node group in two private subnets, install the VPC CNI add-on, and associate a service account with an IAM role so one deployment can read its own DynamoDB table. With only a private endpoint, apply manifests from inside the VPC or through a bastion, because kubectl outside the VPC cannot reach the API server.',
  relatedServices: [
    {
      id: 'ec2',
      why: 'Managed and self-managed node groups are EC2 instances you size and pay for, even though EKS manages the lifecycle',
    },
    {
      id: 'iam',
      why: 'Cluster, node and pod identities are three different IAM roles, and the pod role is the one that should carry application permissions',
    },
    {
      id: 'vpc',
      why: 'The cluster endpoint, node placement and pod addresses all depend on the subnets and routing you designed',
    },
  ],
  costDrivers: [
    'A fixed hourly charge per cluster for the control plane, with a higher rate once a version leaves standard support',
    'EC2 node hours and their EBS volumes, or Fargate vCPU and memory per pod',
    'Control plane log ingestion when you enable audit, API or authenticator logs',
    'Data transfer between nodes, Availability Zones and the internet',
    'EKS add-ons and any marketplace software you run on the cluster',
  ],
  commonMistakes: [
    {
      mistake: 'Creating a cluster with only a private endpoint and no network path from your workstation',
      consequence:
        'kubectl cannot reach the API server and the cluster looks broken; apply manifests from a bastion, a VPN or CI that runs inside the VPC',
    },
    {
      mistake: 'Letting every pod use the node instance role',
      consequence:
        'Every workload on the node inherits the node permissions, which usually include image pulls and more; use a service account role per workload',
    },
    {
      mistake: 'Ignoring the Kubernetes version support window',
      consequence:
        'The cluster falls behind, add-ons and node groups stop matching, and upgrading several versions at once turns into a risky change',
    },
    {
      mistake: 'Sizing subnets for nodes and forgetting pods',
      consequence:
        'The VPC CNI assigns pod addresses from the subnet, so addresses run out while the nodes still have capacity',
    },
  ],
  interviewQuestions: [
    {
      question: 'How does a pod get AWS permissions in EKS?',
      answer:
        'With IAM roles for service accounts you trust the cluster OIDC provider and annotate a service account with a role ARN, so the pod receives credentials from a projected token. EKS Pod Identity does the same job through an agent and an association resource without an OIDC provider per cluster. Both keep permissions off the node role, so each workload has its own identity in CloudTrail.',
    },
    {
      question: 'Why can kubectl not reach a cluster whose endpoint is private?',
      answer:
        'The endpoint only resolves and routes inside the VPC, so you need a network path: a bastion host, a VPN or Direct Connect, or a CI runner in the VPC. Enabling public access with an allow-listed CIDR range is the other option, but it widens the attack surface and should be a deliberate decision.',
    },
    {
      question: 'Managed node group or Fargate profile?',
      answer:
        'Managed node groups give you EC2 capacity with control over instance types and AMI family, and you pay for the instances whether or not pods are scheduled. Fargate profiles run pods with no nodes to patch and no idle capacity to pay for, but they are selected by namespace and label, and workloads that need DaemonSets do not fit. Many platforms run steady load on node groups and isolated or bursty work on Fargate.',
    },
  ],
  docsUrl: 'https://docs.aws.amazon.com/eks/latest/userguide/what-is-eks.html',
};
