import type { ReactNode } from 'react';
import { cn } from '@lib/dom';
import type { Severity } from '@simulation/types';

/**
 * Semantic tone. `allow` is kept alongside `good` because the network and IAM
 * simulators speak in allow/deny, not in severity: the two render identically
 * and both are correct for their call site.
 */
export type BadgeTone = 'neutral' | 'info' | 'good' | 'allow' | 'warn' | 'deny';

const SEVERITY_TONE: Record<Severity, BadgeTone> = {
  critical: 'deny',
  high: 'deny',
  medium: 'warn',
  low: 'neutral',
  info: 'info',
  good: 'good',
};

/** `critical | high → deny`, `medium → warn`, `low → neutral`, `info | good` as named. */
export function severityTone(severity: Severity): BadgeTone {
  return SEVERITY_TONE[severity];
}

export interface BadgeProps {
  /** Pass a severity and the tone is derived; pass `tone` to set it directly. */
  readonly severity?: Severity;
  readonly tone?: BadgeTone;
  readonly variant?: 'subtle' | 'outline';
  readonly children: ReactNode;
  readonly className?: string;
  readonly title?: string;
}

/**
 * A short status word. Colour never carries the meaning alone: the label always
 * says what it is ("Denied", "Warning", "Verified").
 */
export function Badge({ severity, tone, variant = 'subtle', children, className, title }: BadgeProps) {
  const resolved = tone ?? (severity ? severityTone(severity) : 'neutral');
  return (
    <span className={cn('acp-badge', className)} data-tone={resolved} data-variant={variant} title={title}>
      {children}
    </span>
  );
}

export interface StatusDotProps {
  readonly severity?: Severity;
  readonly tone?: BadgeTone;
  readonly label?: string;
  /** Name for screen readers when no visible label sits beside the dot. */
  readonly srLabel?: string;
  readonly className?: string;
}

/**
 * The eight-pixel state mark used beside a row label. It is a real state, not
 * decoration: use it only where something is live, allowed, degraded or denied.
 */
export function StatusDot({ severity, tone, label, srLabel, className }: StatusDotProps) {
  const resolved = tone ?? (severity ? severityTone(severity) : 'neutral');

  if (label) {
    return (
      <span className={cn('acp-statusdot', className)} data-tone={resolved}>
        <span className="acp-statusdot__dot" aria-hidden="true" />
        <span className="acp-statusdot__label">{label}</span>
      </span>
    );
  }

  if (srLabel) {
    return (
      <span className={cn('acp-statusdot', className)} data-tone={resolved} role="img" aria-label={srLabel}>
        <span className="acp-statusdot__dot" aria-hidden="true" />
      </span>
    );
  }

  return (
    <span className={cn('acp-statusdot', className)} data-tone={resolved} aria-hidden="true">
      <span className="acp-statusdot__dot" />
    </span>
  );
}
