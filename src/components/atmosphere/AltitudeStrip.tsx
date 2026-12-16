import type { CSSProperties } from 'react';
import { formatAltitude, formatCount } from '@lib/format';
import { cn } from '@lib/dom';

export interface AltitudeStripProps {
  /** AWS region code, shown verbatim in mono: `us-east-1`. */
  readonly region: string;
  /** Altitude in metres. Formatted by `@lib/format`, never inline. */
  readonly altitude?: number;
  /** Pressure setting in hPa. */
  readonly qnh?: number;
  /** Scroll progress through the section, 0–1. Draws the needle on the rule. */
  readonly progress?: number;
  /** Trailing reading, right aligned: `section 02`, `124 objects`. */
  readonly tail?: string;
  /** Lifts the region to the secondary text role. */
  readonly emphasis?: boolean;
  readonly className?: string;
}

/**
 * The signature detail of the whole product.
 *
 * A hairline instrument rule carrying region, altitude and pressure in tabular
 * mono, exactly the way a flight deck reads them: `us-east-1 · alt 1,240 m ·
 * qnh 1013`. It marks a section boundary and appears nowhere else, so its
 * presence alone tells you where you are in the page.
 *
 * The optional needle tracks scroll progress along the rule. It is decorative
 * (the content is already in the DOM order) and therefore hidden from assistive
 * technology instead of announced on every scroll tick.
 */
export function AltitudeStrip({
  region,
  altitude,
  qnh,
  progress,
  tail,
  emphasis = false,
  className,
}: AltitudeStripProps) {
  const clamped = progress === undefined ? undefined : Math.min(Math.max(progress, 0), 1);
  const needleStyle: CSSProperties | undefined =
    clamped === undefined ? undefined : { left: `${clamped * 100}%` };

  return (
    <div className={cn('acp-altitude', className)}>
      <span className="acp-altitude__track" aria-hidden="true">
        {needleStyle ? <span className="acp-altitude__needle" style={needleStyle} /> : null}
      </span>

      <span className="acp-altitude__item" data-emphasis={emphasis ? '' : undefined}>
        {region}
      </span>

      {altitude !== undefined ? (
        <>
          <span className="acp-altitude__sep" aria-hidden="true">
            ·
          </span>
          <span className="acp-altitude__item">alt {formatAltitude(altitude)}</span>
        </>
      ) : null}

      {qnh !== undefined ? (
        <>
          <span className="acp-altitude__sep" aria-hidden="true">
            ·
          </span>
          <span className="acp-altitude__item">qnh {formatCount(qnh)}</span>
        </>
      ) : null}

      {tail ? <span className="acp-altitude__item acp-altitude__tail">{tail}</span> : null}
    </div>
  );
}
