import { useEffect, useRef, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { announce, cn, copyText } from '@lib/dom';

export interface CopyableValueProps {
  /** The exact string written to the clipboard. */
  readonly value: string;
  /** What to show when the value is too long for the row. Defaults to `value`. */
  readonly display?: string;
  /** Accessible name for the copy button, e.g. `Copy bucket ARN`. */
  readonly label?: string;
  /** Announced and shown after a successful copy. */
  readonly copiedLabel?: string;
  readonly className?: string;
}

/**
 * A mono value with a copy button: bucket ARNs, CIDR blocks, policy documents.
 *
 * Copy success is confirmed twice: a short inline tick for the eye and a polite
 * live-region message for anyone who cannot see it.
 */
export function CopyableValue({
  value,
  display,
  label = 'Copy value',
  copiedLabel = 'Copied to clipboard',
  className,
}: CopyableValueProps) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current);
    },
    [],
  );

  const onCopy = async (): Promise<void> => {
    const ok = await copyText(value);
    if (!ok) {
      announce('Could not copy to the clipboard', 'assertive');
      return;
    }
    setCopied(true);
    announce(copiedLabel);
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), 1600);
  };

  return (
    <span className={cn('acp-copy', className)}>
      <span className="acp-copy__value" title={value}>
        {display ?? value}
      </span>
      <button
        type="button"
        className="acp-copy__btn"
        data-copied={copied ? '' : undefined}
        onClick={() => {
          void onCopy();
        }}
        aria-label={copied ? copiedLabel : label}
      >
        {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
      </button>
    </span>
  );
}
