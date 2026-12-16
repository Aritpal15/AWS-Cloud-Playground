import { AWS_REGIONS } from '@lib/constants';
import { formatAltitude } from '@lib/format';
import { useWorkspace } from '@modules/workspace/store';

interface InstrumentLineProps {
  /** Where you are, lower case: `service library`, `my workspace`. */
  readonly label: string;
}

/**
 * The altitude strip in miniature: region, height above sea level, section.
 *
 * The same three readings appear in the footer and on the lab index, so a screen
 * announces which part of the studio it belongs to without a breadcrumb bar.
 */
export function InstrumentLine({ label }: InstrumentLineProps): React.JSX.Element {
  const region = useWorkspace((state) => state.preferences.region);
  const altitude = AWS_REGIONS.find((item) => item.code === region)?.altitude ?? 0;

  return (
    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 font-[family-name:var(--font-mono)] text-[11px] text-[var(--text-faint)]">
      <span>{region}</span>
      <span aria-hidden="true">·</span>
      <span className="tnum">{formatAltitude(altitude)}</span>
      <span aria-hidden="true">·</span>
      <span>{label}</span>
    </p>
  );
}
