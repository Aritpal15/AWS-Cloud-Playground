import type { ReactNode } from 'react';
import type { AwsServiceId } from '@simulation/types';
import { cn } from '@lib/dom';

/**
 * Original, flat, single-colour service marks.
 *
 * These are not AWS's icons and must never become them: each glyph is an
 * abstract geometric idea for the service (bucket strata, instance block,
 * network mesh, key, distributor, shield wall, edge rhombus, certificate
 * badge, gauge). One colour, inherited from the text role, one 1.5px stroke,
 * drawn on a 16px grid so they stay legible at 16px and scale cleanly beyond.
 *
 * Attribution and rationale live in `docs/COMPONENTS.md`.
 */

export interface ServiceMarkProps {
  readonly serviceId: AwsServiceId;
  /** Pixel size of the square mark. Default 16. */
  readonly size?: number;
  /**
   * Give a title when the mark stands alone and must be announced. Omit it when
   * a visible label already names the service: the mark is then decorative.
   */
  readonly title?: string;
  readonly className?: string;
}

export const SERVICE_MARK_LABELS: Record<AwsServiceId, string> = {
  s3: 'Amazon S3',
  ec2: 'Amazon EC2',
  vpc: 'Amazon VPC',
  iam: 'AWS IAM',
  elb: 'Elastic Load Balancing',
  'security-groups': 'Security group',
  cloudfront: 'Amazon CloudFront',
  'route-53': 'Amazon Route 53',
  lambda: 'AWS Lambda',
  rds: 'Amazon RDS',
  dynamodb: 'Amazon DynamoDB',
  cloudwatch: 'Amazon CloudWatch',
  acm: 'AWS Certificate Manager',
  kms: 'AWS KMS',
  sqs: 'Amazon SQS',
  sns: 'Amazon SNS',
  ecs: 'Amazon ECS',
  eks: 'Amazon EKS',
};

const STROKE = 'acp-servicemark__stroke';
const SOLID = 'acp-servicemark__solid';

const GLYPHS: Record<AwsServiceId, ReactNode> = {
  /* Bucket: a rim, two tapering sides, and one stratum inside. */
  s3: (
    <>
      <path className={STROKE} d="M3.4 4.2h9.2M4.6 4.2l.95 8.1h4.9l.95-8.1" />
      <path className={STROKE} d="M5.1 8.1h5.8" />
    </>
  ),

  /* Instance: a block with a block inside it. */
  ec2: (
    <>
      <rect className={STROKE} x="3.3" y="3.3" width="9.4" height="9.4" rx="1.1" />
      <rect className={STROKE} x="6.2" y="6.2" width="3.6" height="3.6" rx="0.6" />
    </>
  ),

  /* Network mesh: three nodes joined. */
  vpc: (
    <>
      <path className={STROKE} d="M8 5.1 4.6 10.9M8 5.1l3.4 5.8M5.4 11.6h5.2" />
      <circle className={STROKE} cx="8" cy="3.9" r="1.5" />
      <circle className={STROKE} cx="3.9" cy="12" r="1.5" />
      <circle className={STROKE} cx="12.1" cy="12" r="1.5" />
    </>
  ),

  /* Key: ring, stem, two teeth. */
  iam: (
    <>
      <circle className={STROKE} cx="5.6" cy="5.6" r="2.6" />
      <path className={STROKE} d="M7.4 7.4 12.4 12.4M10.3 10.3l1.5-1.5M12 12l1.4-1.4" />
    </>
  ),

  /* Distributor: one source fanning to three targets. */
  elb: (
    <>
      <path className={STROKE} d="M8 4.9v2.4M8 7.3H4.1v2.6M8 7.3h3.9v2.6M8 7.3v2.6" />
      <circle className={STROKE} cx="8" cy="3.4" r="1.4" />
      <circle className={STROKE} cx="4.1" cy="11.4" r="1.4" />
      <circle className={STROKE} cx="11.9" cy="11.4" r="1.4" />
    </>
  ),

  /* Shield wall: a shield with two mortar courses. */
  'security-groups': (
    <>
      <path className={STROKE} d="M8 2.4l4.4 1.7v4.2c0 2.9-1.9 4.8-4.4 5.7-2.5-.9-4.4-2.8-4.4-5.7V4.1z" />
      <path className={STROKE} d="M6.1 6.7h3.8M6.1 9.3h3.8" />
    </>
  ),

  /* Edge: a rhombus with a cache dot at its centre. */
  cloudfront: (
    <>
      <path className={STROKE} d="M8 2.5 13 8l-5 5.5L3 8z" />
      <circle className={SOLID} cx="8" cy="8" r="1.2" />
    </>
  ),

  /* Route: a curved path between two endpoints. */
  'route-53': (
    <>
      <path className={STROKE} d="M4.6 11.6c2.6 0 1.2-7.2 6.8-7.2" />
      <circle className={SOLID} cx="3.8" cy="11.6" r="1.4" />
      <circle className={SOLID} cx="12.4" cy="4.4" r="1.4" />
    </>
  ),

  /* Lambda: the up stroke and the leg. */
  lambda: (
    <>
      <path className={STROKE} d="M3.4 12.6 12.6 3.4M4.9 7.4l4.2 5.2" />
      <path className={STROKE} d="M10.6 3.4h2" />
    </>
  ),

  /* Database: a cylinder. */
  rds: (
    <>
      <ellipse className={STROKE} cx="8" cy="4.2" rx="4.4" ry="1.5" />
      <path className={STROKE} d="M3.6 4.2v7.6c0 .8 2 1.5 4.4 1.5s4.4-.7 4.4-1.5V4.2" />
    </>
  ),

  /* Table: a grid of cells. */
  dynamodb: (
    <>
      <rect className={STROKE} x="3.5" y="3.5" width="9" height="9" rx="1" />
      <path className={STROKE} d="M8 3.5v9M3.5 8h9" />
    </>
  ),

  /* Gauge: a dial with a needle. */
  cloudwatch: (
    <>
      <circle className={STROKE} cx="8" cy="8" r="5" />
      <path className={STROKE} d="M8 8l2.6-2.3" />
      <circle className={SOLID} cx="8" cy="8" r="0.9" />
    </>
  ),

  /* Certificate: a hexagon badge with a check. */
  acm: (
    <>
      <path className={STROKE} d="M8 2.4l4.5 2.6v6L8 13.6 3.5 11V5z" />
      <path className={STROKE} d="M6 8.1 7.4 9.5 10.2 6.7" />
    </>
  ),

  /* Key management: a padlock. */
  kms: (
    <>
      <rect className={STROKE} x="4.4" y="7.3" width="7.2" height="6.2" rx="1" />
      <path className={STROKE} d="M6.2 7.3V5.6a1.8 1.8 0 0 1 3.6 0v1.7" />
      <circle className={SOLID} cx="8" cy="10.4" r="0.9" />
    </>
  ),

  /* Queue: messages waiting in line. */
  sqs: (
    <>
      <path className={STROKE} d="M3.5 5.2h9M3.5 8h9M3.5 10.8h5.4" />
    </>
  ),

  /* Broadcast: a source with two outgoing waves. */
  sns: (
    <>
      <circle className={SOLID} cx="4.4" cy="8" r="1.5" />
      <path className={STROKE} d="M7.4 4.9A5 5 0 0 1 7.4 11.1M9.8 2.8a8 8 0 0 1 0 10.4" />
    </>
  ),

  /* Cluster: four scheduled tasks. */
  ecs: (
    <>
      <rect className={STROKE} x="3.4" y="3.4" width="3.6" height="3.6" rx="0.7" />
      <rect className={STROKE} x="9" y="3.4" width="3.6" height="3.6" rx="0.7" />
      <rect className={STROKE} x="3.4" y="9" width="3.6" height="3.6" rx="0.7" />
      <rect className={STROKE} x="9" y="9" width="3.6" height="3.6" rx="0.7" />
    </>
  ),

  /* Orbit: a control ring with scheduled nodes on it. */
  eks: (
    <>
      <circle className={STROKE} cx="8" cy="8" r="4.6" />
      <circle className={SOLID} cx="8" cy="3.4" r="1.2" />
      <circle className={SOLID} cx="4.1" cy="10.3" r="1.2" />
      <circle className={SOLID} cx="11.9" cy="10.3" r="1.2" />
    </>
  ),
};

/**
 * `<ServiceMark serviceId="s3" />` — a 16px abstract glyph for an AWS service.
 * Sits inline with text and takes its colour from the surrounding text role.
 */
export function ServiceMark({ serviceId, size = 16, title, className }: ServiceMarkProps) {
  return (
    <svg
      className={cn('acp-servicemark', className)}
      width={size}
      height={size}
      viewBox="0 0 16 16"
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      focusable="false"
    >
      {GLYPHS[serviceId]}
    </svg>
  );
}

/** Every service id that has a drawn mark. Useful for tests and catalogues. */
export const SERVICE_MARK_IDS = Object.keys(GLYPHS) as AwsServiceId[];
