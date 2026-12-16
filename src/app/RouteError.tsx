import { Component, type ErrorInfo, type ReactNode } from 'react';

interface RouteErrorProps {
  readonly children: ReactNode;
}

interface RouteErrorState {
  readonly error: Error | null;
}

/**
 * Catches a failed route chunk.
 *
 * The realistic failure here is a stale deployment: the browser holds an old
 * `index.html`, requests a hashed chunk that no longer exists, and the dynamic
 * import rejects. That is recoverable — reloading fetches the current shell — so
 * the boundary offers exactly that, plus a way to keep using the rest of the app.
 *
 * It renders inline (not full-screen) because the shell around it still works:
 * the top bar, the rail and the footer are outside this boundary.
 */
export class RouteError extends Component<RouteErrorProps, RouteErrorState> {
  override state: RouteErrorState = { error: null };

  static getDerivedStateFromError(error: Error): RouteErrorState {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    // No telemetry by design; the console is the only sink.
    console.error('A route failed to load', error, info.componentStack);
  }

  private readonly handleReload = (): void => {
    window.location.reload();
  };

  override render(): ReactNode {
    const { error } = this.state;
    if (!error) return this.props.children;

    return (
      <div className="mx-auto flex min-h-[60vh] max-w-[var(--shell-max)] flex-col justify-center px-[var(--shell-gutter)]">
        <p className="font-[family-name:var(--font-mono)] text-[11px] text-[var(--text-faint)]">
          This section did not load
        </p>
        <h1 className="mt-3 max-w-[26ch] font-[family-name:var(--font-display)] text-[clamp(2rem,4vw,3.2rem)] leading-[0.98] text-[var(--text-primary)]">
          The page arrived without its code
        </h1>
        <p className="mt-4 max-w-[56ch] text-[14px] leading-relaxed text-[var(--text-secondary)]">
          This usually means the site was updated while you had it open, so the file this page needs
          is gone. Reloading picks up the current version. Your saved simulations live in this
          browser and are not affected.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <button
            type="button"
            onClick={this.handleReload}
            className="inline-flex items-center rounded-[var(--radius-md)] bg-[var(--color-ink-0)] px-4 py-2 text-[13px] font-medium text-[var(--color-ink-950)] transition-colors duration-[120ms] hover:bg-[var(--color-ink-50)]"
          >
            Reload the page
          </button>
          <a
            href="/"
            className="inline-flex items-center rounded-[var(--radius-md)] border border-[var(--line-strong)] px-4 py-2 text-[13px] text-[var(--text-primary)] transition-colors duration-[120ms] hover:bg-[var(--surface-control)]"
          >
            Back to Explore
          </a>
        </div>
        <details className="mt-8 max-w-[70ch]">
          <summary className="cursor-pointer text-[12px] text-[var(--text-faint)]">
            Technical detail
          </summary>
          <pre className="mt-2 overflow-x-auto rounded-[var(--radius-lg)] border border-[var(--line)] bg-[var(--surface-panel)] p-3 font-[family-name:var(--font-mono)] text-[11.5px] text-[var(--text-muted)]">
            {error.message}
          </pre>
        </details>
      </div>
    );
  }
}
