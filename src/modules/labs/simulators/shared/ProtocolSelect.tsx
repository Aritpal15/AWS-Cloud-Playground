import { Select } from '@design';
import { PROTOCOLS, parseProtocol, type ProtocolName } from '@simulation/net/protocols';

export interface ProtocolSelectProps {
  readonly value: ProtocolName;
  readonly onChange: (value: ProtocolName) => void;
  /** Defaults to `Protocol`. */
  readonly label?: string;
  readonly id?: string;
  readonly disabled?: boolean;
  readonly className?: string;
}

/**
 * Protocol picker for a rule.
 *
 * The options come from the engine's `PROTOCOLS` list, so the control can never
 * offer a protocol the evaluator does not model — the two stay in step because
 * there is one list.
 */
export function ProtocolSelect({
  value,
  onChange,
  label = 'Protocol',
  id,
  disabled = false,
  className,
}: ProtocolSelectProps) {
  return (
    <Select
      id={id}
      label={label}
      value={value}
      disabled={disabled}
      className={className}
      options={PROTOCOLS.map((protocol) => ({
        value: protocol.name,
        label: protocol.label,
      }))}
      onChange={(event) => {
        const next = parseProtocol(event.currentTarget.value);
        if (next) onChange(next);
      }}
    />
  );
}
