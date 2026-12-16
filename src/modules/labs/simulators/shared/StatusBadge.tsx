import { Badge, type BadgeTone } from '@design';

/** How a kit badge reads. `allow` and `accent` map onto the design-system tones. */
export type StatusTone = 'neutral' | 'allow' | 'warn' | 'deny' | 'accent';

const TONE_MAP: Readonly<Record<StatusTone, BadgeTone>> = {
  neutral: 'neutral',
  allow: 'good',
  warn: 'warn',
  deny: 'deny',
  accent: 'info',
};

export interface StatusBadgeProps {
  /** The word the badge shows. Colour never carries the meaning alone. */
  readonly label: string;
  readonly tone?: StatusTone;
  /** Optional explanation for the hover title. */
  readonly title?: string;
  /**
   * Optional `data-testid` on a wrapper. The badge itself carries no test id so
   * a component that renders many of them can be asserted one verdict at a time.
   */
  readonly testId?: string;
  readonly className?: string;
}

/**
 * A one-word status with a semantic tone.
 *
 * Simulators pass a verb the reader already understands — `Allowed`, `Denied`,
 * `Public`, `Unencrypted` — and the tone only reinforces it.
 */
export function StatusBadge({ label, tone = 'neutral', title, testId, className }: StatusBadgeProps) {
  const badge = (
    <Badge tone={TONE_MAP[tone]} title={title} className={className}>
      {label}
    </Badge>
  );

  if (!testId) return badge;

  return (
    <span data-testid={testId} data-tone={TONE_MAP[tone]}>
      {badge}
    </span>
  );
}
