import type { TraceResult, TraceStep } from '@simulation/types';
import { StatusBadge, type StatusTone } from './StatusBadge';

export interface TraceViewerProps {
  readonly trace: TraceResult;
  /** Optional heading above the outcome line. */
  readonly title?: string;
  readonly className?: string;
}

const VERDICT_LABEL: Readonly<Record<TraceStep['verdict'], string>> = {
  allow: 'Allowed',
  deny: 'Denied',
  skip: 'Skipped',
  error: 'Error',
};

const VERDICT_TONE: Readonly<Record<TraceStep['verdict'], StatusTone>> = {
  allow: 'allow',
  deny: 'deny',
  skip: 'neutral',
  error: 'warn',
};

/**
 * The numbered walk of a connectivity or permission decision.
 *
 * Steps are rendered in evaluation order regardless of the array order they
 * arrive in, because the number is the point: a learner reads hop 1, then hop 2,
 * and sees exactly where the packet or the request stopped. Each step names the
 * component that decided — a security group, a network ACL, a route table, a
 * policy statement — and the chip says whether that hop allowed, denied or was
 * skipped.
 */
export function TraceViewer({ trace, title, className }: TraceViewerProps) {
  const steps = [...trace.steps].sort((a, b) => a.step - b.step);

  return (
    <section className={className} aria-label={title ?? 'Evaluation trace'}>
      {title ? <h3 className="acp-trace__title">{title}</h3> : null}

      <div className="acp-trace__head">
        <StatusBadge
          label={trace.outcome === 'allow' ? 'Allowed' : 'Denied'}
          tone={trace.outcome === 'allow' ? 'allow' : 'deny'}
          testId="trace-outcome"
        />
        <p className="acp-trace__summary">{trace.summary}</p>
      </div>

      <ol className="acp-trace">
        {steps.map((step) => (
          <li className="acp-trace__step" key={`${step.step}-${step.source}`} data-step={step.step}>
            <span className="acp-trace__index" aria-hidden="true">
              {step.step}
            </span>
            <div>
              <StatusBadge
                label={VERDICT_LABEL[step.verdict]}
                tone={VERDICT_TONE[step.verdict]}
                testId={`trace-verdict-${step.step}`}
              />
              <span className="acp-trace__source">{step.source}</span>
              <span className="acp-trace__detail">{step.detail}</span>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
