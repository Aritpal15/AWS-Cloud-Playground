import type { ServiceEntry } from '../types';

/** Amazon DynamoDB: the service that made eventual consistency a household term. */
export const dynamodbService: ServiceEntry = {
  schemaVersion: 1,
  id: 'dynamodb',
  name: 'Amazon DynamoDB',
  shortName: 'DynamoDB',
  category: 'database',
  difficulty: 'intermediate',
  oneLiner: 'Serverless key-value and document store with single-digit millisecond reads',
  whatItDoes:
    'You define a table with a partition key and an optional sort key, and DynamoDB spreads items across partitions by hashing the partition key. There are no joins and no schema to migrate: an item is a map of attributes up to 400 KB. Capacity is either provisioned in read and write units or on-demand, and secondary indexes give you additional access patterns without a second table.',
  whenToUse: [
    'Serve a session store, cart or user profile where access is always by a known key',
    'Handle very high request rates that would exhaust relational connection limits',
    'Keep a table at high availability without managing instances, patching or failover',
    'Store event or telemetry records with a partition key of device ID and a sort key of timestamp',
    'Run globally distributed writes with global tables inside the Regions you choose',
  ],
  whenNotToUse: [
    'Do not use it for ad-hoc analytics or joins across tables; export to S3 and query with Athena instead',
    'Do not use it when you need multi-table ACID transactions as the normal path; a relational database is the honest fit',
    'Do not model a table before you know the access patterns; the key design is the schema and it is expensive to change',
  ],
  keyConcepts: [
    {
      term: 'Partition key',
      definition:
        'The mandatory attribute whose hash decides the physical partition, so it also decides how evenly load spreads',
    },
    {
      term: 'Sort key',
      definition:
        'An optional second attribute that orders items sharing a partition key and allows range queries within that partition',
    },
    {
      term: 'Item',
      definition:
        'A single record of up to 400 KB, made of attributes, with no fixed schema across items',
    },
    {
      term: 'Read consistency',
      definition:
        'Reads are eventually consistent by default; a strongly consistent read returns the latest data and costs twice the capacity',
    },
    {
      term: 'Capacity mode',
      definition:
        'Provisioned read and write capacity units, or on-demand billing per request, chosen per table',
    },
    {
      term: 'Global secondary index',
      definition:
        'A separate index with its own partition and sort key that answers a second access pattern; reads on it are always eventually consistent',
    },
    {
      term: 'DynamoDB Streams',
      definition:
        'An ordered log of item changes that a Lambda function or other consumer can read for each table',
    },
    {
      term: 'Time to live',
      definition:
        'A per-item timestamp after which DynamoDB deletes the item in the background, at no write cost',
    },
  ],
  practicalExample:
    'Create a table with aws dynamodb create-table --table-name acp-orders --attribute-definitions AttributeName=customerId,AttributeType=S AttributeName=createdAt,AttributeType=S --key-schema AttributeName=customerId,KeyType=HASH AttributeName=createdAt,KeyType=RANGE --billing-mode PAY_PER_REQUEST. Reading "every order for one customer, newest first" is then a query on that customer partition key with ScanIndexForward=false. Reading "every order in the account by date" would need a global secondary index, because a scan over the whole table gets slower as it grows.',
  relatedServices: [
    {
      id: 'lambda',
      why: 'Streams and queue triggers commonly feed a function that writes to the table',
    },
    {
      id: 'iam',
      why: 'Access is per table and per item through condition keys, so the policy usually names the table ARN and a leading key',
    },
    {
      id: 'cloudwatch',
      why: 'Throttled requests, consumed capacity and successful request latency are the metrics that reveal a hot partition',
    },
    {
      id: 's3',
      why: 'Export to S3 is how large tables are analysed, and S3 is also where large item payloads belong',
    },
  ],
  costDrivers: [
    'Read and write capacity units under provisioned mode, or requests under on-demand mode',
    'Storage per GB-month for the table plus any secondary indexes',
    'Backups beyond the free window, and point-in-time recovery',
    'Streams reads and data transfer out of the Region',
    'Global table replication writes and cross-Region transfer',
  ],
  commonMistakes: [
    {
      mistake: 'Choosing a partition key with low cardinality, such as a status value',
      consequence:
        'Every write lands on one partition, the table throttles at the partition limit, and adding capacity does not help',
    },
    {
      mistake: 'Scanning the table to answer a query',
      consequence:
        'A scan reads every item and bills every read unit, so latency and cost grow with table size instead of with the result',
    },
    {
      mistake: 'Expecting a global secondary index read to be strongly consistent',
      consequence:
        'Indexes replicate asynchronously, so a strongly consistent read on an index is rejected; only the base table offers it',
    },
    {
      mistake: 'Storing a large object in an item and hitting the 400 KB limit',
      consequence:
        'The write is rejected; put the payload in S3 and keep the key and metadata in the item',
    },
  ],
  interviewQuestions: [
    {
      question: 'How does a hot partition show up, and how do you fix it?',
      answer:
        'Throttled requests and consumed write capacity stay high on part of the table while overall utilisation looks low, and CloudWatch shows throttling with a healthy table otherwise. The cause is a partition key with too few distinct values or one very popular value. Fix it by choosing a key with high cardinality, adding a write-sharding suffix, or spreading the hot item across several items.',
    },
    {
      question: 'What is the difference between eventually consistent and strongly consistent reads here?',
      answer:
        'An eventually consistent read may return stale data and costs one read capacity unit per 4 KB. A strongly consistent read returns the latest acknowledged write, costs two units per 4 KB, and is not available on global secondary indexes because those replicate asynchronously. Choose it only when reading your own recent write and stale data would be a bug.',
    },
    {
      question: 'How do you model a table before you know the access patterns?',
      answer:
        'You do not. DynamoDB has no joins and limited query flexibility, so the access patterns decide the key design. Write down each access pattern with its expected volume and latency, then choose partition and sort keys that answer all of them with queries, and add global secondary indexes for the rest. Changing keys later usually means a new table and a migration.',
    },
  ],
  docsUrl:
    'https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/HowItWorks.ReadConsistency.html',
};
