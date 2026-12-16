import type { ServiceEntry } from '../types';

/** Amazon SQS: queues, visibility timeouts, FIFO and dead-letter queues. */
export const sqsService: ServiceEntry = {
  schemaVersion: 1,
  id: 'sqs',
  name: 'Amazon Simple Queue Service',
  shortName: 'SQS',
  category: 'integration',
  difficulty: 'foundation',
  oneLiner: 'Durable message queues that decouple a producer from the worker draining them',
  whatItDoes:
    'A producer sends a message to a queue, and a consumer polls for messages, processes them and deletes them when the work is done. Standard queues give at-least-once delivery and best-effort ordering at very high throughput; FIFO queues preserve order within a message group and remove duplicates at a lower ceiling. A message that is not deleted within its visibility timeout becomes visible again and can be delivered twice.',
  whenToUse: [
    'Absorb a traffic spike so a slow downstream service is not overwhelmed',
    'Decouple a web request from work that can finish later, such as sending an email',
    'Retry failing work through a dead-letter queue instead of losing it',
    'Buffer events between an application and a batch consumer',
    'Keep dependent events in order for one entity with a FIFO queue and a message group ID',
  ],
  whenNotToUse: [
    'Do not use a queue as a database; a processed message is deleted and retention is limited',
    'Do not use a queue when several subscribers all need the same message; use SNS or EventBridge and fan out to queues',
    'Do not use a standard queue when strict ordering is required; choose FIFO and accept its throughput ceiling',
  ],
  keyConcepts: [
    {
      term: 'Visibility timeout',
      definition:
        'The window during which a received message is hidden from other consumers, 30 seconds by default and up to 12 hours',
    },
    {
      term: 'Long polling',
      definition:
        'A receive call that waits up to 20 seconds for a message instead of returning an empty response immediately',
    },
    {
      term: 'Dead-letter queue',
      definition:
        'A separate queue that receives messages which exceeded the configured maximum receive count',
    },
    {
      term: 'Retention period',
      definition:
        'How long an unconsumed message stays in the queue: four days by default, up to 14 days',
    },
    {
      term: 'Message group',
      definition:
        'A FIFO-only identifier that keeps messages in order within the group while other groups are processed in parallel',
    },
    {
      term: 'At-least-once delivery',
      definition:
        'A standard queue can deliver the same message more than once, so consumers must be idempotent',
    },
    {
      term: 'Delay queue',
      definition:
        'A per-queue or per-message delay of up to 15 minutes before the message becomes visible',
    },
    {
      term: 'Message size',
      definition:
        'Up to 256 KB per message; larger payloads belong in S3 with the object key in the message body',
    },
  ],
  practicalExample:
    'Create the work queue and its failure queue first with aws sqs create-queue --queue-name acp-email-tasks and aws sqs create-queue --queue-name acp-email-tasks-dlq. Attach a redrive policy with maxReceiveCount 5, so a message that fails five times moves to the dead-letter queue instead of cycling forever. Set the visibility timeout comfortably above the worst-case processing time, because a timeout shorter than the work lets a second consumer start the same task.',
  relatedServices: [
    {
      id: 'lambda',
      why: 'An event source mapping polls the queue and invokes the function with batches, and it deletes messages only when the invocation succeeds',
    },
    {
      id: 'sns',
      why: 'An SNS topic fans a message out into several queues, and each queue buffers its own consumer',
    },
    {
      id: 'cloudwatch',
      why: 'ApproximateNumberOfMessagesVisible and ApproximateAgeOfOldestMessage are the metrics that show a growing backlog',
    },
    {
      id: 'iam',
      why: 'Producers need sqs:SendMessage and consumers need receive and delete rights, usually on the queue ARN only',
    },
  ],
  costDrivers: [
    'Requests, billed per million, where each 64 KB chunk of a message counts as a request',
    'Data transfer out of the queue to a consumer in another Region',
    'The dead-letter queue, which has its own requests and its own retention',
    'KMS requests when server-side encryption uses a customer managed key',
  ],
  commonMistakes: [
    {
      mistake: 'Expecting a standard queue to preserve order',
      consequence:
        'Ordering is best effort and duplicates are possible, so a consumer that assumes sequence will produce wrong state',
    },
    {
      mistake: 'Setting a visibility timeout shorter than the processing time',
      consequence:
        'The message becomes visible again mid-work, a second consumer starts the same job, and the side effect happens twice',
    },
    {
      mistake: 'Deleting the message before the work is durable',
      consequence:
        'A crash after the delete loses the message permanently; delete only after the side effect is committed',
    },
    {
      mistake: 'Polling in a tight loop with short polling',
      consequence:
        'Every empty response is a billed request and adds latency, while long polling waits up to 20 seconds and costs less',
    },
  ],
  interviewQuestions: [
    {
      question: 'Why was the same message processed twice?',
      answer:
        'A standard queue promises at-least-once delivery, so duplicates are normal. The usual trigger is a visibility timeout shorter than the processing time, or a consumer that crashed after doing the work and before deleting the message. Make the handler idempotent with a key you can deduplicate on, or use a FIFO queue with a deduplication ID when ordering and deduplication are requirements.',
    },
    {
      question: 'How do you choose a visibility timeout?',
      answer:
        'Set it above the worst-case processing time, then watch ApproximateAgeOfOldestMessage and the dead-letter queue rather than guessing. Too short and two consumers run the same message; too long and a genuine failure is not retried until the timer expires. When the consumer is a Lambda function, match the timeout to six times the function timeout, which is the documented starting point.',
    },
    {
      question: 'When do you use a FIFO queue instead of a standard queue?',
      answer:
        'When ordering within an entity and duplicate suppression matter more than throughput. FIFO delivers in order within a message group, removes duplicates by deduplication ID, and requires a .fifo name. Standard queues have far higher throughput and no ordering guarantee, which is fine for independent work items.',
    },
  ],
  docsUrl:
    'https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/welcome.html',
};
