import { useEffect, useRef, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { Menu, X, Command } from 'lucide-react';
import { APP, SIMULATED_ACCOUNT } from '@lib/constants';
import { cn } from '@lib/dom';
import { Wordmark } from '@components/brand';
import { NAV_ITEMS, sectionFromPath } from './navigation-model';
import { MobileNavSheet } from './MobileNavSheet';

/**
 * The top bar. Deliberately quiet: a wordmark, the five sections, one action.
 * Density follows the design contract — 56px tall, hairlines only, no glass.
 */
export function TopBar(): React.JSX.Element {
  const { pathname } = useLocation();
  const active = sectionFromPath(pathname);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);

  // Close the sheet on route change so the next page starts at the top.
  const [lastPath, setLastPath] = useState(pathname);
  if (lastPath !== pathname) {
    setLastPath(pathname);
    if (menuOpen) setMenuOpen(false);
  }

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        setMenuOpen(false);
        menuButtonRef.current?.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [menuOpen]);

  return (
    <header className="fixed inset-x-0 top-0 z-40 border-b border-[var(--line)] bg-[var(--color-ink-950)]">
      <div className="mx-auto flex h-14 max-w-[var(--shell-max)] items-center gap-6 px-[var(--shell-gutter)]">
        <NavLink to="/" className="shrink-0" aria-label={`${APP.name} home`}>
          <Wordmark size="sm" />
        </NavLink>

        <span
          aria-hidden
          className="hidden h-3 w-px bg-[var(--line)] xl:block"
        />

        {/* The account context is supporting detail, not navigation: it stays
            out of the bar until there is room for every section label on one
            line. It is still on the page (altitude strip, footer) below `xl`. */}
        <p className="hidden items-center gap-2 font-[family-name:var(--font-mono)] text-[11px] whitespace-nowrap text-[var(--text-muted)] xl:flex">
          <span>{SIMULATED_ACCOUNT.defaultRegion}</span>
          <span aria-hidden className="text-[var(--color-ink-500)]">/</span>
          <span className="tnum">{SIMULATED_ACCOUNT.id}</span>
        </p>

        <nav aria-label="Sections" className="ml-auto hidden lg:block">
          <ul className="flex items-center gap-1">
            {NAV_ITEMS.map((item) => {
              const isActive = item.id === active;
              return (
                <li key={item.id}>
                  <NavLink
                    to={item.path}
                    aria-current={isActive ? 'page' : undefined}
                    className={cn(
                      'relative block px-2.5 py-2 text-[13px] whitespace-nowrap transition-colors duration-[120ms] ease-[var(--ease-storm)]',
                      isActive
                        ? 'text-[var(--text-primary)]'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]',
                    )}
                  >
                    {item.label}
                    <span
                      aria-hidden
                      className={cn(
                        'absolute inset-x-2.5 -bottom-px h-px transition-colors duration-[120ms] ease-[var(--ease-storm)]',
                        isActive ? 'bg-[var(--color-signal-400)]' : 'bg-transparent',
                      )}
                    />
                  </NavLink>
                </li>
              );
            })}
          </ul>
        </nav>

        <div className="ml-auto flex shrink-0 items-center gap-2 lg:ml-0">
          <NavLink
            to="/labs"
            // From `xl` only: between `lg` and `xl` the section nav is already
            // on screen, and the button is what made the row wrap.
            className="hidden items-center gap-1.5 rounded-[var(--radius-md)] border border-[var(--line-strong)] px-3 py-1.5 text-[13px] whitespace-nowrap text-[var(--text-primary)] transition-colors duration-[120ms] ease-[var(--ease-storm)] hover:border-[var(--color-ink-400)] hover:bg-[var(--surface-control)] sm:inline-flex lg:hidden xl:inline-flex"
          >
            <Command aria-hidden size={13} strokeWidth={1.5} />
            Open Cloud Labs
          </NavLink>
          <button
            ref={menuButtonRef}
            type="button"
            onClick={() => setMenuOpen(true)}
            aria-expanded={menuOpen}
            aria-haspopup="dialog"
            aria-label="Open section menu"
            className="inline-flex h-9 w-9 items-center justify-center rounded-[var(--radius-md)] border border-[var(--line)] text-[var(--text-secondary)] transition-colors duration-[120ms] hover:bg-[var(--surface-control)] hover:text-[var(--text-primary)] lg:hidden"
          >
            {menuOpen ? <X aria-hidden size={16} strokeWidth={1.5} /> : <Menu aria-hidden size={16} strokeWidth={1.5} />}
          </button>
        </div>
      </div>

      {menuOpen ? (
        <MobileNavSheet onClose={() => setMenuOpen(false)} returnFocusTo={menuButtonRef} />
      ) : null}
    </header>
  );
}
