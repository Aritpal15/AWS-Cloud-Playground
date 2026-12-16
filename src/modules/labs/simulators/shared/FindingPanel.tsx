import type { Finding, FindingArea, Severity } from '@simulation/types';
import { sortFindings } from '@simulation/evaluate';
import { EmptyZone } from './EmptyZone';
import { StatusBadge, type StatusTone } from './StatusBadge';

export interface FindingPanelProps {
  readonly findings: readonly Finding[];
  /** Shown when there is nothing to report. Defaults to `No findings`. */
  readonly emptyLabel?: string;
  /** Group by concern (default). Turn off for one flat list. */
  readonly groupByArea?: boolean;
  readonly className?: string;
}

const AREA_ORDER: readonly FindingArea[] = [
  'security',
  'connectivity',
  'permission',
  'durability',
  'availability',
  'cost',
  'configuration',
];

const AREA_LABEL: Readonly<Record<FindingArea, string>> = {
  security: 'Security',
  connectivity: 'Connectivity',
  permission: 'Permissions',
  durability: 'Durability',
  availability: 'Availability',
  cost: 'Cost',
  configuration: 'Configuration',
};

const SEVERITY_LABEL: Readonly<Record<Severity, string>> = {
  critical: 'Critical',
  high: 'High',
  medium: 'Medium',
  low: 'Low',
  info: 'Info',
  good: 'Verified',
};

const SEVERITY_TONE: Readonly<Record<Severity, StatusTone>> = {
  critical: 'deny',
  high: 'deny',
  medium: 'warn',
  low: 'neutral',
  info: 'accent',
  good: 'allow',
};

function FindingItem({ finding }: { readonly finding: Finding }) {
  return (
    <article className="acp-findings__item">
      <div className="acp-findings__head">
        <StatusBadge
          label={SEVERITY_LABEL[finding.severity]}
          tone={SEVERITY_TONE[finding.severity]}
        />
        <h3 className="acp-findings__title">{finding.title}</h3>
        {finding.resourceName ? (
          <span className="acp-findings__resource">{finding.resourceName}</span>
        ) : null}
      </div>

      <p className="acp-findings__detail">{finding.detail}</p>

      {finding.fix ? <p className="acp-findings__fix">{`Fix: ${finding.fix}`}</p> : null}

      {finding.evidence && finding.evidence.length > 0 ? (
        <ul className="acp-findings__evidence">
          {finding.evidence.map((item) => (
            <li key={`${item.label}:${item.value}`}>
              <span className="acp-findings__evidence-label">{item.label}</span>
              {': '}
              <span>{item.value}</span>
            </li>
          ))}
        </ul>
      ) : null}

      {finding.docsUrl ? (
        <a
          className="acp-findings__doc-link"
          href={finding.docsUrl}
          target="_blank"
          rel="noreferrer noopener"
        >
          AWS documentation
        </a>
      ) : null}
    </article>
  );
}

/**
 * The findings of an evaluation, grouped by concern and ordered by severity.
 *
 * One finding per id (the most severe copy wins, which is the
 * `dedupeFindings` rule), severities in the same order everywhere, and every
 * finding shows the evidence that justifies it — the ACK value, the CIDR, the
 * count — because a verdict without its evidence is just an opinion.
 */
export function FindingPanel({
  findings,
  emptyLabel,
  groupByArea = true,
  className,
}: FindingPanelProps) {
  const ordered = sortFindings(findings);

  if (ordered.length === 0) {
    return <EmptyZone title={emptyLabel ?? 'No findings'} />;
  }

  if (!groupByArea) {
    return (
      <div className={className}>
        {ordered.map((finding) => (
          <FindingItem key={finding.id} finding={finding} />
        ))}
      </div>
    );
  }

  return (
    <div className={className ? `acp-findings ${className}` : 'acp-findings'}>
      {AREA_ORDER.map((area) => {
        const group = ordered.filter((finding) => finding.area === area);
        if (group.length === 0) return null;
        return (
          <div key={area} role="group" aria-label={AREA_LABEL[area]}>
            <p className="acp-findings__group-title">{AREA_LABEL[area]}</p>
            {group.map((finding) => (
              <FindingItem key={finding.id} finding={finding} />
            ))}
          </div>
        );
      })}
    </div>
  );
}
