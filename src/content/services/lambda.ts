import type { ServiceEntry } from '../types';

/** AWS Lambda. Quotas in this entry were checked against the Lambda quotas page. */
export const lambdaService: ServiceEntry = {
  schemaVersion: 1,
  id: 'lambda',
  name: 'AWS Lambda',
  shortName: 'Lambda',
  category: 'compute',
  difficulty: 'intermediate',
  oneLiner: 'Runs your function on an event, billed per request and per gigabyte-second',
  whatItDoes:
    'You upload code as a function, and AWS runs it in response to an event such as an HTTP request, an S3 notification, a queue message or a schedule. Each invocation runs in an execution environment that AWS may reuse, so global state survives between invocations but is never guaranteed. You pay for requests plus the time the function runs, measured in gigabyte-seconds.',
  whenToUse: [
    'Process an S3 upload by validating the file, resizing the image or writing metadata',
    'Drain an SQS queue when the work per message is short and the traffic is spiky',
    'Run a scheduled job that takes seconds or minutes rather than hours',
    'Expose a small HTTP endpoint through API Gateway or a function URL',
    'Glue two services together without running a server for the integration',
  ],
  whenNotToUse: [
    'Do not run a 24/7 worker process; the timeout ceiling and per-invocation billing make it a poor fit',
    'Do not lift a monolith with heavy startup into functions without measuring cold starts first',
    'Do not keep state in memory or /tmp between invocations; store it in DynamoDB, S3 or RDS',
  ],
  keyConcepts: [
    {
      term: 'Execution environment',
      definition:
        'The isolated sandbox that runs one invocation; it may be reused, so global variables and /tmp can survive between invocations',
    },
    {
      term: 'Handler',
      definition:
        'The entry point AWS calls with the event object and the context object',
    },
    {
      term: 'Execution role',
      definition:
        'The IAM role whose temporary credentials the function uses for every AWS API call it makes',
    },
    {
      term: 'Timeout',
      definition:
        'The maximum run time for one invocation, configurable from 1 second up to 30 minutes',
    },
    {
      term: 'Memory',
      definition:
        '128 MB to 10,240 MB in 1 MB steps, with CPU share allocated in proportion to the memory setting',
    },
    {
      term: 'Cold start',
      definition:
        'The first invocation in a new environment, which includes starting the runtime and initialising your code',
    },
    {
      term: 'Concurrency',
      definition:
        'How many invocations run at once; 1,000 per Region by default, with a reserved concurrency setting per function',
    },
    {
      term: 'Event source mapping',
      definition:
        'The AWS-managed poller that reads batches from a queue or stream and invokes the function with them',
    },
  ],
  practicalExample:
    'Create a function with aws lambda create-function --function-name acp-thumbnail --runtime nodejs22.x --handler index.handler --role arn:aws:iam::111122223333:role/acp-thumbnail-role --zip-file fileb://function.zip --memory-size 512 --timeout 30. Add a resource-based permission so S3 may invoke it, then configure a bucket notification for s3:ObjectCreated:*. Every upload triggers one invocation, and the execution role is what allows the function to write the thumbnail back to the bucket.',
  relatedServices: [
    {
      id: 's3',
      why: 'Bucket notifications are the most common trigger, and the function usually reads and writes the same bucket',
    },
    {
      id: 'sqs',
      why: 'An event source mapping polls the queue and invokes the function with batches, which smooths bursty work',
    },
    {
      id: 'iam',
      why: 'The execution role decides every AWS call the function can make, so a missing action surfaces as AccessDenied in the logs',
    },
    {
      id: 'cloudwatch',
      why: 'Invocations, errors, duration and concurrency are CloudWatch metrics, and logs go to a CloudWatch log group',
    },
  ],
  costDrivers: [
    'Requests, charged per million invocations',
    'Gigabyte-seconds: allocated memory multiplied by run time, billed per millisecond',
    'Provisioned concurrency, billed per hour whether or not it is used',
    'Ephemeral storage above the default /tmp allocation',
    'Data transfer out and the downstream services the function calls',
  ],
  commonMistakes: [
    {
      mistake: 'Attaching a function to a VPC and expecting the internet access it had before',
      consequence:
        'Its network interface is now in your subnets, so a private subnet needs a NAT gateway or an endpoint before the function can reach anything outside the VPC',
    },
    {
      mistake: 'Setting a timeout shorter than the downstream call',
      consequence:
        'The invocation is killed mid-request, the caller sees a timeout, and the work is often retried a second or third time',
    },
    {
      mistake: 'Creating the AWS SDK client inside the handler on every call',
      consequence:
        'Connection setup is billed as duration; creating the client outside the handler lets a reused environment keep it',
    },
    {
      mistake: 'Treating /tmp as durable storage',
      consequence:
        'The directory belongs to one execution environment and disappears when AWS recycles it, so the data is lost without warning',
    },
  ],
  interviewQuestions: [
    {
      question: 'Why does a Lambda function in a private subnet time out when it calls an external API?',
      answer:
        'Attaching the function to a VPC puts its network interface in your subnets, so it can only reach what those subnets route. A private subnet needs a 0.0.0.0/0 route to a NAT gateway in a public subnet, or an endpoint for the AWS service it calls. Check the subnet route table first, then the security group egress rules on the function interface.',
    },
    {
      question: 'What does reserved concurrency do, and when do you use it?',
      answer:
        'It caps how many invocations of that function can run at once and guarantees that the function can reach that number even when the account total is exhausted. Use it to protect a downstream database from a burst, and to stop one function from consuming the whole account concurrency quota during an incident.',
    },
    {
      question: 'How do you make a function latency predictable?',
      answer:
        'Reduce what runs during initialisation: ship only the dependencies you use, initialise SDK clients outside the handler, and keep the deployment package small. For latency-critical endpoints, provisioned concurrency keeps environments warm so the init phase is paid before requests arrive. Use the Init duration metric to see the real cold-start cost instead of guessing.',
    },
  ],
  docsUrl: 'https://docs.aws.amazon.com/lambda/latest/dg/gettingstarted-limits.html',
};
