import type { ServiceEntry, ServiceCategory, ContentServiceId, InterviewPrompt } from '../types';
import { s3Service } from './s3';
import { ec2Service } from './ec2';
import { vpcService } from './vpc';
import { iamService } from './iam';
import { elbService } from './elb';
import { securityGroupsService } from './security-groups';
import { cloudfrontService } from './cloudfront';
import { route53Service } from './route-53';
import { lambdaService } from './lambda';
import { rdsService } from './rds';
import { dynamodbService } from './dynamodb';
import { cloudwatchService } from './cloudwatch';
import { acmService } from './acm';
import { kmsService } from './kms';
import { sqsService } from './sqs';
import { snsService } from './sns';
import { ecsService } from './ecs';
import { eksService } from './eks';

/**
 * The service library, ordered exactly as `AWS_SERVICE_IDS` so navigation order
 * is data order. The six simulator services come first.
 */
export const SERVICE_LIBRARY: readonly ServiceEntry[] = [
  s3Service,
  ec2Service,
  vpcService,
  iamService,
  elbService,
  securityGroupsService,
  cloudfrontService,
  route53Service,
  lambdaService,
  rdsService,
  dynamodbService,
  cloudwatchService,
  acmService,
  kmsService,
  sqsService,
  snsService,
  ecsService,
  eksService,
];

/** Number of library entries, available without importing the array itself. */
export const SERVICE_COUNT = SERVICE_LIBRARY.length;

/** Lookup by id. Built once; entries are immutable data. */
export const SERVICE_BY_ID: ReadonlyMap<ContentServiceId, ServiceEntry> = new Map(
  SERVICE_LIBRARY.map((entry) => [entry.id, entry] as const),
);

/** Returns the entry for an id, or `undefined` when the id is unknown. */
export function getService(id: ContentServiceId): ServiceEntry | undefined {
  return SERVICE_BY_ID.get(id);
}

/**
 * Grouping used by the library browse view. A record literal rather than a
 * reduce so a new category is a compile error, not an empty section.
 */
export const SERVICES_BY_CATEGORY: Readonly<Record<ServiceCategory, readonly ServiceEntry[]>> = {
  storage: SERVICE_LIBRARY.filter((entry) => entry.category === 'storage'),
  compute: SERVICE_LIBRARY.filter((entry) => entry.category === 'compute'),
  network: SERVICE_LIBRARY.filter((entry) => entry.category === 'network'),
  security: SERVICE_LIBRARY.filter((entry) => entry.category === 'security'),
  database: SERVICE_LIBRARY.filter((entry) => entry.category === 'database'),
  integration: SERVICE_LIBRARY.filter((entry) => entry.category === 'integration'),
  observability: SERVICE_LIBRARY.filter((entry) => entry.category === 'observability'),
  management: SERVICE_LIBRARY.filter((entry) => entry.category === 'management'),
};

/** The six entries that link to an interactive simulator. */
export const SIMULATED_SERVICES: readonly ServiceEntry[] = SERVICE_LIBRARY.filter(
  (entry) => entry.simulatorId !== undefined,
);

/** Every authored interview question, flattened with its service attribution. */
export function allInterviewQuestions(): readonly InterviewPrompt[] {
  return SERVICE_LIBRARY.flatMap((entry) =>
    entry.interviewQuestions.map((item) => ({
      serviceId: entry.id,
      serviceName: entry.shortName,
      question: item.question,
      answer: item.answer,
    })),
  );
}
