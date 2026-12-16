import { cn } from '@lib/dom';
import { SkeletonShade } from './SkeletonShade';

export interface NavigationSkeletonProps {
  readonly className?: string;
}

/** Widths of the five sections, so the row does not look like a repeating motif. */
const SECTION_WIDTHS: readonly string[] = ['3.5rem', '4rem', '3rem', '4.5rem', '4rem'];

/**
 * The top bar's own loading state.
 *
 * Measured from `TopBar`: a 56px bar with a hairline underneath, the wordmark,
 * a 12px rule, the account readout in mono, five sections at 36px and a 34px
 * bordered action. Below `lg` the sections collapse into the menu button and
 * below `md` the account readout disappears, exactly as the real bar does.
 */
export function NavigationSkeleton({ className }: NavigationSkeletonProps): React.JSX.Element {
  return (
    <div className={cn('acp-sk-nav', className)}>
      <div className="acp-sk-nav__wordmark">
        <SkeletonShade width="8rem" height="var(--space-5)" radius="var(--radius-xs)" />
      </div>

      <span className="acp-sk-nav__divider" aria-hidden="true" />

      <div className="acp-sk-nav__account">
        <SkeletonShade variant="line" density="quiet" width="3.5rem" height="var(--space-2)" />
        <SkeletonShade variant="line" density="quiet" width="3rem" height="var(--space-2)" />
      </div>

      <ul className="acp-sk-nav__sections">
        {SECTION_WIDTHS.map((width) => (
          <li className="acp-sk-nav__section" key={width}>
            <SkeletonShade variant="line" width={width} />
          </li>
        ))}
      </ul>

      <div className="acp-sk-nav__actions">
        <SkeletonShade width="8.25rem" height="var(--space-8)" radius="var(--radius-md)" />
        <span className="acp-sk-nav__menu">
          <SkeletonShade width="2.25rem" height="2.25rem" radius="var(--radius-md)" />
        </span>
      </div>
    </div>
  );
}
