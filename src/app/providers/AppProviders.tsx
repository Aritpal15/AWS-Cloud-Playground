import { Component, Suspense, lazy, useEffect, type ErrorInfo, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { useWorkspace } from '@modules/workspace/store';

/**
 * GSAP, ScrollTrigger and Lenis live behind this lazy boundary, so the routes
 * that do not animate never download them. See `./MotionRuntime`.
 */
const MotionRuntime = lazy(() => import('./MotionRuntime'));

interface BoundaryState {
  readonly error: Error | null;
}

/**
 * Last line of defence. A simulator bug must never blank the whole studio: the
 * boundary shows what broke, offers a recovery path, and keeps navigation alive.
 */
class ErrorBoundary extends Component<{ readonly children: ReactNode }, BoundaryState> {
  override state: BoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): BoundaryState {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    // No third-party telemetry and no credentials: the console is the only sink.
    console.error('Unhandled application error', error, info.componentStack);
  }

  override render(): ReactNode {
    const { error } = this.state;
    if (!error) return this.props.children;

    return (
      <div className="mx-auto flex min-h-[70vh] max-w-[var(--shell-max)] flex-col justify-center px-[var(--shell-gutter)]">
        <p className="font-[family-name:var(--font-mono)] text-[11px] text-[var(--text-faint)]">
          Something failed to render
        </p>
        <h1 className="mt-3 font-[family-name:var(--font-display)] text-[clamp(2rem,4vw,3rem)] leading-none">
          This screen stopped working
        </h1>
        <p className="mt-4 max-w-[56ch] text-[14px] leading-relaxed text-[var(--text-secondary)]">
          The rest of the studio is still usable. Reload to try again — your saved simulations and
          progress are stored in this browser and are not affected.
        </p>
        <pre className="mt-6 max-w-full overflow-x-auto rounded-[var(--radius-lg)] border border-[var(--line)] bg-[var(--surface-panel)] p-4 font-[family-name:var(--font-mono)] text-[12px] text-[var(--text-muted)]">
          {error.message}
        </pre>
        <div className="mt-6 flex gap-3">
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="rounded-[var(--radius-md)] bg-[var(--color-ink-0)] px-4 py-2 text-[13px] font-medium text-[var(--color-ink-950)]"
          >
            Reload the page
          </button>
          <a
            href="./"
            className="rounded-[var(--radius-md)] border border-[var(--line-strong)] px-4 py-2 text-[13px] text-[var(--text-primary)]"
          >
            Back to Explore
          </a>
        </div>
      </div>
    );
  }
}

/** Hydrates workspace state from storage exactly once, before the UI reads it. */
function WorkspaceHydrator({ children }: { readonly children: ReactNode }): ReactNode {
  useEffect(() => {
    // Reading the action from the store at call time keeps the method bound and
    // avoids holding a selector reference across renders.
    useWorkspace.getState().hydrate();
  }, []);
  return children;
}

/**
 * The motion preference, and the one route that needs the motion runtime.
 *
 * The preference itself is a DOM attribute and costs nothing, so it is applied
 * here. Smooth scroll and every ScrollTrigger belong to the Explore journey
 * (`docs/DESIGN.md` §Motion), so the runtime is mounted on `/` only: the other
 * routes neither create an animation nor pay for GSAP and Lenis.
 */
function MotionProvider({ children }: { readonly children: ReactNode }): ReactNode {
  const { pathname } = useLocation();
  const motionPreference = useWorkspace((state) => state.preferences.motion);

  useEffect(() => {
    if (motionPreference === 'system') return;
    document.documentElement.dataset['motion'] = motionPreference;
  }, [motionPreference]);

  return (
    <>
      {pathname === '/' ? (
        <Suspense fallback={null}>
          <MotionRuntime />
        </Suspense>
      ) : null}
      {children}
    </>
  );
}

export function AppProviders({ children }: { readonly children: ReactNode }): React.JSX.Element {
  return (
    <ErrorBoundary>
      <WorkspaceHydrator>
        <MotionProvider>{children}</MotionProvider>
      </WorkspaceHydrator>
    </ErrorBoundary>
  );
}
