import type { ReactNode } from 'react';
import { Field } from '@design';
import { cn } from '@lib/dom';

export interface FormRowProps {
  /** The visible label. Sentence case, no trailing colon. */
  readonly label: string;
  /** Id of the control, so the label points at it. */
  readonly htmlFor?: string;
  readonly hint?: string;
  readonly error?: string;
  readonly required?: boolean;
  /** `stacked` (default) puts the label above; `inline` beside the control. */
  readonly layout?: 'stacked' | 'inline';
  readonly children: ReactNode;
  readonly className?: string;
}

/**
 * One labelled form row.
 *
 * Composition over invention: the design system's `Field` already renders the
 * label, the described-by wiring and the `role="alert"` error, so this only adds
 * the two layouts a simulator form needs. Use it when a control that is not
 * already a `TextInput`/`Select` (a segmented control, a rule builder row, a
 * pair of ports) needs a label.
 */
export function FormRow({
  label,
  htmlFor,
  hint,
  error,
  required = false,
  layout = 'stacked',
  children,
  className,
}: FormRowProps) {
  return (
    <div className={cn('acp-form-row', className)} data-layout={layout}>
      <Field id={htmlFor} label={label} hint={hint} error={error} required={required}>
        {children}
      </Field>
    </div>
  );
}
