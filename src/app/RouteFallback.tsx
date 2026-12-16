/**
 * Shown while a route chunk loads. It matches the final layout's shape so the
 * page does not jump when the real content arrives, and it is silent for
 * assistive technology because the route announcer already reports the change.
 */
export function RouteFallback(): React.JSX.Element {
  return (
    <div
      className="mx-auto flex min-h-[60vh] max-w-[var(--shell-max)] flex-col justify-center px-[var(--shell-gutter)]"
      aria-busy="true"
    >
      <div className="h-px w-24 bg-[var(--color-ink-500)]" />
      <div className="mt-6 h-3 w-40 animate-none rounded-[var(--radius-xs)] bg-[var(--color-ink-800)]" />
      <div className="mt-4 h-10 w-[min(28rem,80%)] rounded-[var(--radius-sm)] bg-[var(--color-ink-800)]" />
      <div className="mt-3 h-10 w-[min(20rem,60%)] rounded-[var(--radius-sm)] bg-[var(--color-ink-850)]" />
      <span className="sr-only">Loading</span>
    </div>
  );
}
