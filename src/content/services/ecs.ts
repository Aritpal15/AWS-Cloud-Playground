import type { ServiceEntry } from '../types';

/** Amazon ECS: task definitions, services and the Fargate versus EC2 choice. */
export const ecsService: ServiceEntry = {
  schemaVersion: 1,
  id: 'ecs',
  name: 'Amazon Elastic Container Service',
  shortName: 'ECS',
  category: 'compute',
  difficulty: 'intermediate',
  oneLiner: 'Runs and scales containers on Fargate or on EC2 capacity you manage',
  whatItDoes:
    'You describe a task definition: the images, CPU and memory, ports, environment, logging and the two IAM roles a task uses. A service keeps a requested number of those tasks running, replaces failed ones and registers them with a load balancer target group. Capacity comes from Fargate, where AWS runs the tasks, or from EC2 instances you register in a cluster.',
  whenToUse: [
    'Run a containerised web service without managing host operating systems, using Fargate',
    'Adopt containers without adopting Kubernetes',
    'Run batch jobs as one-off tasks with their own resource limits',
    'Keep long-running services on EC2 capacity you already pay for through reservations',
    'Deploy a new image with a rolling or blue/green deployment and roll back if it fails',
  ],
  whenNotToUse: [
    'Do not choose ECS when the team already runs Kubernetes tooling and needs that ecosystem; use EKS',
    'Do not run one small container on ECS when a single instance or a Lambda function is simpler',
    'Do not choose Fargate for a workload that needs host access, GPU devices or a persistent local disk',
  ],
  keyConcepts: [
    {
      term: 'Task definition',
      definition:
        'The versioned blueprint: images, CPU and memory, ports, volumes, logging and the roles a task uses',
    },
    {
      term: 'Task',
      definition:
        'One running instance of a task definition, with its own network interface and container set',
    },
    {
      term: 'Service',
      definition:
        'A scheduler that keeps a desired count of tasks running, replaces failures and registers them with a load balancer',
    },
    {
      term: 'Cluster',
      definition:
        'The logical grouping that holds services and tasks, either on Fargate capacity or on EC2 instances you register',
    },
    {
      term: 'Task role',
      definition:
        'The IAM role the application code inside the container uses for its AWS API calls',
    },
    {
      term: 'Execution role',
      definition:
        'The IAM role the ECS agent uses to pull the image from ECR and write container logs',
    },
    {
      term: 'Capacity provider',
      definition:
        'The link between a cluster and the capacity it may use, such as a Fargate provider or an Auto Scaling group',
    },
    {
      term: 'Service discovery',
      definition:
        'A private name registered for each task through Cloud Map, so services find each other without a load balancer',
    },
  ],
  practicalExample:
    'Register a task definition using the image 111122223333.dkr.ecr.eu-west-2.amazonaws.com/acp-api:1.4.0 with 0.5 vCPU and 1 GB, container port 8080, an execution role that may pull from ECR and write to CloudWatch Logs, and a task role that may read one DynamoDB table. Create the service with a desired count of two in private subnets, attached to the tg-api target group. Fargate tasks in a private subnet need a NAT gateway or an ECR interface endpoint before they can pull that image.',
  relatedServices: [
    {
      id: 'elb',
      why: 'The service registers tasks with a target group, and the health check decides whether a task keeps serving',
    },
    {
      id: 'iam',
      why: 'The task role and the execution role are separate permissions, and mixing them up fails at pull time or at runtime',
    },
    {
      id: 'ec2',
      why: 'The EC2 launch type runs tasks on instances you manage, patch and scale yourself',
    },
    {
      id: 'cloudwatch',
      why: 'Container logs go to a log group and CPU and memory utilisation drive the service autoscaling policy',
    },
  ],
  costDrivers: [
    'Fargate vCPU and memory per second while a task is running, with a minimum billing duration',
    'EC2 instances in the cluster, plus their EBS volumes, when you use the EC2 launch type',
    'ECR image storage and data transfer out',
    'Load balancer hours and capacity units behind the service',
    'CloudWatch Logs ingestion from the container log driver',
  ],
  commonMistakes: [
    {
      mistake: 'Putting the application permissions in the execution role, or the image pull permissions in the task role',
      consequence:
        'The task cannot pull the image with the task role, and the application gets AccessDenied with the execution role',
    },
    {
      mistake: 'Running Fargate tasks in a private subnet with no egress path',
      consequence:
        'The task cannot pull its image from ECR or call an external API, so it fails during start-up and the service replaces it in a loop',
    },
    {
      mistake: 'Setting the container memory limit above the task memory',
      consequence:
        'The task definition is rejected, because container limits cannot exceed the memory allocated to the task',
    },
    {
      mistake: 'Registering tasks with a target group whose health check path does not exist',
      consequence:
        'Tasks start, fail the health check and are replaced by the service, which looks like an application crash rather than a configuration mismatch',
    },
  ],
  interviewQuestions: [
    {
      question: 'What is the difference between the task role and the execution role?',
      answer:
        'The execution role is used by the ECS agent before your code starts: pulling the image from ECR, writing to CloudWatch Logs, and reading secrets injected at start-up. The task role is assumed by the application inside the container and is what your SDK calls use. Granting the task role ECR permissions does not fix an image pull, and granting the execution role table access does not help the code.',
    },
    {
      question: 'How does a Fargate service behind a load balancer become healthy?',
      answer:
        'The task must start, listen on the container port the target group uses, and be reachable from the load balancer security group. The health check path has to return a success code, and the task must run in a subnet the load balancer can route to. When the check fails, the service replaces the task, so the same failure repeats until the configuration is fixed.',
    },
    {
      question: 'When do you choose Fargate over the EC2 launch type?',
      answer:
        'Fargate when you want no hosts to patch or capacity to plan, and the per-task price fits the workload. EC2 when you need GPU access, host-level control, custom AMI settings, very high task density, or you already pay for reserved instances. The task definition is largely the same; the difference is who owns the capacity and the bill.',
    },
  ],
  docsUrl: 'https://docs.aws.amazon.com/AmazonECS/latest/developerguide/Welcome.html',
};
