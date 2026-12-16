import { useEffect, useRef } from 'react';
import { NavLink } from 'react-router-dom';
import { ArrowUpRight } from 'lucide-react';
import { APP, SIMULATED_ACCOUNT } from '@lib/constants';
import { trapFocus } from '@lib/dom';
import { NAV_ITEMS } from './navigation-model';

interface MobileNavSheetProps {
  readonly onClose: () => void;
  readonly returnFocusTo?: React.RefObject<HTMLElement | null>;
}

/**
 * Full-screen section menu for small screens. Big display-type rows instead of
 * a squeezed copy of the desktop bar: the navigation keeps its character when
 * space disappears.
 */
export function MobileNavSheet({ onClose, returnFocusTo }: MobileNavSheetProps): React.JSX.Element {
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;
    // Capture the element now: by cleanup time the ref may point elsewhere.
    const returnTo = returnFocusTo?.current ?? null;
    const firstLink = panel.querySelector<HTMLElement>('a, button');
    firstLink?.focus();
    const releaseTrap = trapFocus(panel);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      releaseTrap();
      document.body.style.overflow = previousOverflow;
      returnTo?.focus();
    };
  }, [returnFocusTo]);

  return (
    <div className="fixed inset-0 z-50 lg:hidden" role="presentation">
      <div
        className="absolute inset-0 bg-[var(--color-ink-1000)]"
        aria-hidden
        onClick={onClose}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label="Sections"
        className="relative flex h-full flex-col bg-[var(--color-ink-950)]"
      >
        <div className="flex h-14 items-center justify-between border-b border-[var(--line)] px-[var(--shell-gutter)]">
          <span className="font-[family-name:var(--font-display)] text-[15px]">{APP.name}</span>
          <button
            type="button"
            onClick={onClose}
            className="rounded-[var(--radius-md)] border border-[var(--line)] px-2.5 py-1.5 text-[12px] text-[var(--text-secondary)]"
          >
            Close
          </button>
        </div>

        <nav aria-label="Sections" className="flex-1 overflow-y-auto px-[var(--shell-gutter)] py-8">
          <ul className="flex flex-col">
            {NAV_ITEMS.map((item, index) => (
              <li key={item.id} className="border-b border-[var(--line-quiet)] last:border-0">
                <NavLink
                  to={item.path}
                  onClick={onClose}
                  className="group flex items-start gap-4 py-5"
                >
                  <span
                    aria-hidden
                    className="mt-2 w-5 shrink-0 font-[family-name:var(--font-mono)] text-[11px] text-[var(--text-faint)] tnum"
                  >
                    {String(index + 1).padStart(2, '0')}
                  </span>
                  <span className="flex-1">
                    <span className="flex items-baseline justify-between gap-3">
                      <span className="font-[family-name:var(--font-display)] text-[clamp(1.6rem,7vw,2.2rem)] leading-none text-[var(--text-primary)]">
                        {item.label}
                      </span>
                      <ArrowUpRight
                        aria-hidden
                        size={16}
                        strokeWidth={1.5}
                        className="mt-1 text-[var(--text-faint)] transition-colors duration-[120ms] group-hover:text-[var(--color-signal-300)]"
                      />
                    </span>
                    <span className="mt-2 block max-w-[42ch] text-[13px] leading-snug text-[var(--text-muted)]">
                      {item.description}
                    </span>
                  </span>
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>

        <div className="border-t border-[var(--line)] px-[var(--shell-gutter)] py-4">
          <p className="font-[family-name:var(--font-mono)] text-[11px] text-[var(--text-muted)]">
            {SIMULATED_ACCOUNT.defaultRegion} · account {SIMULATED_ACCOUNT.id} · simulation only
          </p>
        </div>
      </div>
    </div>
  );
}
