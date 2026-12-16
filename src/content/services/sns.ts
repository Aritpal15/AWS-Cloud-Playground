import type { ServiceEntry } from '../types';

/** Amazon SNS: topics, subscriptions, filter policies and fan-out. */
export const snsService: ServiceEntry = {
  schemaVersion: 1,
  id: 'sns',
  name: 'Amazon Simple Notification Service',
  shortName: 'SNS',
  category: 'integration',
  difficulty: 'foundation',
  oneLiner: 'Pub/sub topics that push one message to many subscribers at once',
  whatItDoes:
    'A publisher sends a message to a topic, and SNS delivers a copy to every subscription that matches it: an SQS queue, a Lambda function, an HTTPS endpoint, an email address, an SMS number or a mobile push endpoint. Subscription filter policies let each subscriber receive only the messages it cares about. Retries and a delivery dead-letter queue handle endpoints that keep failing.',
  whenToUse: [
    'Fan one event out to several queues and functions from a single publish',
    'Notify an on-call engineer when a CloudWatch alarm changes state',
    'Send a transactional SMS or email to a user',
    'Send an event to subscribers that each want a different subset, using filter policies',
  ],
  whenNotToUse: [
    'Do not use SNS as durable storage; a failed delivery is lost unless a queue is a subscriber',
    'Do not use SNS for one-to-one work; use SQS so exactly one consumer processes each message',
    'Do not publish large payloads; put the payload in S3 and publish the object key',
  ],
  keyConcepts: [
    {
      term: 'Topic',
      definition:
        'The named channel publishers send to, in either standard or FIFO form',
    },
    {
      term: 'Subscription',
      definition:
        'A delivery endpoint attached to a topic with a protocol such as sqs, lambda, https, email or sms',
    },
    {
      term: 'Filter policy',
      definition:
        'A policy on one subscription that limits delivery to messages whose attributes match it',
    },
    {
      term: 'Fan-out',
      definition:
        'Publishing once while several queues or functions each receive their own copy',
    },
    {
      term: 'Message attributes',
      definition:
        'Typed key-value metadata carried beside the body, and the fields that filter policies match on',
    },
    {
      term: 'Delivery retry policy',
      definition:
        'The retry schedule for an HTTP or HTTPS endpoint that does not answer with a success code',
    },
    {
      term: 'Dead-letter queue',
      definition:
        'A queue that receives messages SNS could not deliver to a subscription',
    },
    {
      term: 'Raw message delivery',
      definition:
        'Delivering the payload to an SQS subscriber without the SNS envelope around it',
    },
  ],
  practicalExample:
    'Create a topic for order events, then subscribe the fulfilment queue and an analytics function. Give the fulfilment subscription a filter policy of {"eventType":["order.placed"]} and leave analytics unfiltered, so fulfilment receives only new orders while analytics receives every event. Add a delivery dead-letter queue to the HTTPS webhook subscription, because without it a webhook that stays down past the retry schedule loses the notification silently.',
  relatedServices: [
    {
      id: 'sqs',
      why: 'A queue as a subscriber keeps the message durable when the consumer is down, which a direct push cannot do',
    },
    {
      id: 'lambda',
      why: 'A function subscription runs once per delivered notification and fails into the subscription dead-letter queue',
    },
    {
      id: 'cloudwatch',
      why: 'Alarm actions publish to an SNS topic, which is how a metric state change becomes a page or an email',
    },
  ],
  costDrivers: [
    'Publishes, billed per million requests',
    'Notifications delivered, billed per million and priced differently per protocol',
    'SMS, billed per message and by destination country',
    'The SQS queues and Lambda invocations behind each subscription, which bill on their own',
  ],
  commonMistakes: [
    {
      mistake: 'Fanning out to every subscriber with no filter policy',
      consequence:
        'Every function runs for every event, so cost and blast radius grow with each new subscriber you add',
    },
    {
      mistake: 'Expecting a failing HTTPS endpoint to retry indefinitely',
      consequence:
        'Retries stop at the end of the delivery policy, and without a dead-letter queue the message is gone with no record',
    },
    {
      mistake: 'Using a topic where one consumer must handle each message',
      consequence:
        'Every subscriber receives every message, so a work item is processed several times in parallel',
    },
    {
      mistake: 'Publishing the payload itself instead of a pointer',
      consequence:
        'The publish is rejected above the message size limit; store the payload in S3 and publish the key',
    },
  ],
  interviewQuestions: [
    {
      question: 'How do you fan an event out to several consumers that each need a different subset?',
      answer:
        'Publish to one topic and subscribe an SQS queue per consumer, each with its own filter policy on message attributes. Each queue then buffers independently, so a slow consumer does not affect the others. Enable raw message delivery so the consumer receives the payload without the SNS envelope, and give each subscription a dead-letter queue.',
    },
    {
      question: 'What happens when an HTTPS subscriber is down?',
      answer:
        'SNS retries according to the subscription delivery policy, then stops. Without a dead-letter queue configured on that subscription, the message is dropped with no further record. For anything that must not be lost, subscribe an SQS queue instead of an HTTP endpoint, or add a dead-letter queue to the subscription.',
    },
    {
      question: 'Why put an SQS queue between SNS and a worker instead of subscribing the worker directly?',
      answer:
        'The topic handles distribution and the queue handles durability and backpressure. A queue keeps the message when the worker is unavailable, retries on its own schedule, buffers a burst, and gives one consumer per message. Subscribing a Lambda function directly means a delivery failure is handled by SNS retries, not by the queue.',
    },
  ],
  docsUrl: 'https://docs.aws.amazon.com/sns/latest/dg/welcome.html',
};
