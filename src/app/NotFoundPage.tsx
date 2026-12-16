import { Link } from 'react-router-dom';
import { NAV_ITEMS } from './navigation/navigation-model';

export function NotFoundPage(): React.JSX.Element {
  return (
    <div className="mx-auto flex min-h-[72vh] max-w-[var(--shell-max)] flex-col justify-center px-[var(--shell-gutter)]">
      <p className="font-[family-name:var(--font-mono)] text-[11px] text-[var(--text-faint)]">
        404 · no route at this address
      </p>
      <h1 className="mt-3 max-w-[24ch] font-[family-name:var(--font-display)] text-[clamp(2.4rem,5vw,4.2rem)] leading-[0.95] text-[var(--text-primary)]">
        This part of the cloud is empty
      </h1>
      <p className="mt-5 max-w-[52ch] text-[14px] leading-relaxed text-[var(--text-secondary)]">
        The address does not match a section, a simulator, a service or a scenario. Nothing is
        broken — pick a direction below.
      </p>

      <ul className="mt-10 grid gap-px overflow-hidden rounded-[var(--radius-xl)] border border-[var(--line)] bg-[var(--line)] sm:grid-cols-2 lg:grid-cols-3">
        {NAV_ITEMS.map((item) => (
          <li key={item.id} className="bg-[var(--surface-raised)]">
            <Link to={item.path} className="block h-full p-5 transition-colors duration-[120ms] hover:bg-[var(--surface-panel)]">
              <span className="font-[family-name:var(--font-display)] text-[19px] text-[var(--text-primary)]">
                {item.label}
              </span>
              <span className="mt-2 block text-[12.5px] leading-snug text-[var(--text-muted)]">
                {item.description}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
