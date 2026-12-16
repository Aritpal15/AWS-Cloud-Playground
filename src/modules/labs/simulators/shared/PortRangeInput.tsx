import { NumberInput } from '@design';
import { protocolKind } from '@simulation/net/protocols';
import type { ProtocolName } from '@simulation/net/protocols';

export interface PortRangeInputProps {
  readonly from: number;
  readonly to: number;
  readonly onChange: (next: { from: number; to: number }) => void;
  /** Decides the labels: ports for TCP/UDP, type and code for ICMP. */
  readonly protocol: ProtocolName;
  /** Group label; defaults to `Ports`. */
  readonly label?: string;
  readonly id?: string;
  readonly disabled?: boolean;
  readonly className?: string;
}

function toText(value: number): string {
  return Number.isFinite(value) ? String(value) : '';
}

function parseField(raw: string): number {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return 0;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * The port half of a security-group, NACL or health-check rule.
 *
 * The control changes shape with the protocol because AWS does: TCP and UDP take
 * a from/to port range, ICMP takes a type and code (with `-1` meaning "any"), and
 * an all-traffic rule has no ports at all — so the fields are disabled and the
 * hint says why instead of leaving two dead inputs.
 */
export function PortRangeInput({
  from,
  to,
  onChange,
  protocol,
  label = 'Ports',
  id,
  disabled = false,
  className,
}: PortRangeInputProps) {
  const kind = protocolKind(protocol);
  const isIcmp = kind === 'icmp';
  const isAll = kind === 'any';

  const firstLabel = isIcmp ? 'Type' : 'From port';
  const secondLabel = isIcmp ? 'Code' : 'To port';
  const min = isIcmp ? -1 : 0;
  const max = isIcmp ? 255 : 65_535;

  let error: string | undefined;
  if (!isAll) {
    const bounds = isIcmp ? 'ICMP type and code run from -1 to 255' : 'Ports run from 0 to 65535';
    if (from > max || to > max || from < min || to < min) {
      error = bounds;
    } else if (!isIcmp && from > to) {
      error = 'The first port must be lower than the second';
    }
  }

  return (
    <div className={className}>
      <div className="acp-port-range" role="group" aria-label={label}>
        <NumberInput
          id={id ? `${id}-from` : undefined}
          label={firstLabel}
          value={toText(from)}
          onValueChange={(next) => onChange({ from: parseField(next), to })}
          min={min}
          max={max}
          showSteppers={false}
          disabled={disabled || isAll}
          error={isAll ? undefined : error}
          hint={isAll ? 'All traffic has no ports to set' : undefined}
        />
        <span className="acp-port-range__sep" aria-hidden="true">
          {isIcmp ? '/' : '–'}
        </span>
        <NumberInput
          id={id ? `${id}-to` : undefined}
          label={secondLabel}
          value={toText(to)}
          onValueChange={(next) => onChange({ from, to: parseField(next) })}
          min={min}
          max={max}
          showSteppers={false}
          disabled={disabled || isAll}
        />
      </div>
    </div>
  );
}
