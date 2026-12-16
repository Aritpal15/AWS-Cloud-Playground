import { useId } from 'react';
import { TextInput } from '@design';
import { formatCount } from '@lib/format';
import { parseCidr, usableAddressCount } from '@simulation/net/ipv4';
import { cn } from '@lib/dom';

export interface CidrInputProps {
  readonly value: string;
  readonly onChange: (value: string) => void;
  /** Defaults to `CIDR block`. */
  readonly label?: string;
  /** Overrides the derived host-count hint. */
  readonly hint?: string;
  /** An error from the simulator's own validation; takes precedence. */
  readonly error?: string;
  readonly id?: string;
  readonly disabled?: boolean;
  /** Force a prefix length: a VPC needs /16–/28, a subnet /16–/28 as well. */
  readonly requiredPrefix?: number;
  readonly required?: boolean;
  readonly className?: string;
}

/**
 * IPv4 CIDR field with the three messages AWS users actually hit.
 *
 * Validation runs on the value as typed and explains the fix rather than the
 * rule number: a block that is not a CIDR, a block with host bits set
 * (`10.0.0.5/24`), and a prefix length the caller requires. A valid block shows
 * how many addresses a host can actually use, which is the number people
 * misjudge when they size a subnet.
 */
export function CidrInput({
  value,
  onChange,
  label = 'CIDR block',
  hint,
  error,
  id,
  disabled = false,
  requiredPrefix,
  required = false,
  className,
}: CidrInputProps) {
  const autoId = useId();
  const controlId = id ?? `acp-cidr-${autoId}`;
  const trimmed = value.trim();
  const block = trimmed.length > 0 ? parseCidr(trimmed) : null;

  let derivedError: string | undefined;
  if (trimmed.length > 0) {
    if (!block) {
      derivedError = 'Use the form a.b.c.d/prefix, for example 10.0.0.0/16';
    } else if (block.hasHostBits) {
      derivedError = `The block must start at its network address, for example ${block.text}`;
    } else if (requiredPrefix !== undefined && block.prefix !== requiredPrefix) {
      derivedError = `This block is a /${block.prefix}; the VPC needs a /${requiredPrefix}`;
    }
  }

  const hintText =
    hint ??
    (block && !block.hasHostBits
      ? `${formatCount(usableAddressCount(block.prefix))} usable addresses`
      : 'IPv4 only. AWS reserves 5 addresses in every subnet');

  return (
    <TextInput
      id={controlId}
      label={label}
      value={value}
      onChange={(event) => onChange(event.currentTarget.value)}
      hint={hintText}
      error={error ?? derivedError}
      disabled={disabled}
      required={required}
      className={cn('acp-kit-mono', className)}
      autoComplete="off"
      spellCheck={false}
      inputMode="text"
      placeholder="10.0.0.0/16"
    />
  );
}
