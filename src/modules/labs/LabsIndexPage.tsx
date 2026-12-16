import { Link } from 'react-router-dom';
import { ArrowRight, BookOpen } from 'lucide-react';
import { orderedSimulators } from './simulators/registry';
import { useWorkspace } from '@modules/workspace/store';
import { formatCount } from '@lib/format';

/**
 * The lab index.
 *
 * Deliberately not a card grid: six simulators read as an instrument index, one
 * row each on hairlines, with the number, the service mark, what you operate and
 * how long it takes. Scanning down the left edge is the whole interaction.
 */
export default function LabsIndexPage(): React.JSX.Element {
  const simulators = orderedSimulators();
  const openedSimulators = useWorkspace((state) => state.progress.simulators);

  return (
    <div className="mx-auto max-w-[var(--shell-max)] px-[var(--shell-gutter)] pt-14 pb-24">
      <header className="max-w-[62rem]">
        <div className="flex items-center gap-3 font-[family-name:var(--font-mono)] text-[11px] text-[var(--text-faint)]">
          <span>us-east-1</span>
          <span aria-hidden>·</span>
          <span className="tnum">alt 1,240 m</span>
          <span aria-hidden>·</span>
          <span>cloud labs</span>
        </div>

        <h1 className="mt-6 font-[family-name:var(--font-display)] text-[clamp(2.6rem,5.4vw,4.6rem)] leading-[0.92] tracking-[-0.02em] text-[var(--text-primary)]">
          Six consoles.
          <span className="block text-[var(--text-muted)]">One account you cannot break.</span>
        </h1>

        <p className="mt-6 max-w-[58ch] text-[15px] leading-relaxed text-[var(--text-secondary)]">
          Every console models the real decision boundaries of the service: which rule matched, which
          route won, which check failed. Change a value and the evaluation changes with it. Nothing
          here creates a resource, and nothing is billed.
        </p>

        {/* The one clear way in. S3 first because retention cost is the trade-off
            that makes the rest of the model legible. */}
        <div className="mt-8 flex flex-wrap items-center gap-3">
          <Link
            to="/labs/s3"
            className="group inline-flex items-center gap-2.5 rounded-[var(--radius-md)] bg-[var(--color-ink-0)] px-5 py-2.5 text-[13.5px] font-medium text-[var(--color-ink-950)] transition-colors duration-[120ms] ease-[var(--ease-storm)] hover:bg-[var(--color-ink-50)]"
          >
            Start with Amazon S3
            <ArrowRight
              aria-hidden
              size={15}
              strokeWidth={1.7}
              className="transition-transform duration-[220ms] ease-[var(--ease-storm)] group-hover:translate-x-0.5"
            />
          </Link>
          <p className="font-[family-name:var(--font-mono)] text-[11px] text-[var(--text-faint)]">
            <span className="tnum">20 min</span> · foundation · no account
          </p>
        </div>
      </header>

      <div className="mt-14 grid gap-12 lg:grid-cols-[1fr_18rem]">
        <section aria-label="Simulators">
          <ul className="border-t border-[var(--line)]">
            {simulators.map((simulator, index) => {
              const visits = openedSimulators[simulator.id];
              return (
                <li key={simulator.id} data-reveal-item className="border-b border-[var(--line)]">
                  <Link
                    to={`/labs/${simulator.id}`}
                    className="group grid grid-cols-[2.5rem_1fr_auto] items-start gap-4 py-6 transition-colors duration-[120ms] ease-[var(--ease-storm)] hover:bg-[var(--surface-raised)] sm:grid-cols-[3rem_1fr_10rem_auto] sm:gap-6"
                  >
                    <span className="pt-1 font-[family-name:var(--font-mono)] text-[11px] text-[var(--text-faint)] tnum">
                      {String(index + 1).padStart(2, '0')}
                    </span>

                    <span className="min-w-0">
                      <span className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                        <span className="font-[family-name:var(--font-display)] text-[clamp(1.35rem,2.4vw,1.9rem)] leading-none text-[var(--text-primary)]">
                          {simulator.title}
                        </span>
                        <span className="font-[family-name:var(--font-mono)] text-[11px] text-[var(--text-faint)]">
                          {simulator.shortTitle}
                        </span>
                        {visits ? (
                          <span className="font-[family-name:var(--font-mono)] text-[11px] text-[var(--color-signal-300)] tnum">
                            opened {formatCount(visits.opens)}×
                          </span>
                        ) : null}
                      </span>
                      <span className="mt-2 block max-w-[54ch] text-[13.5px] leading-relaxed text-[var(--text-muted)]">
                        {simulator.tagline}
                      </span>
                      <span className="mt-3 block text-[12px] text-[var(--text-faint)]">
                        {simulator.capabilities.slice(0, 4).join(' · ')}
                      </span>
                    </span>

                    <span className="hidden pt-1 font-[family-name:var(--font-mono)] text-[11px] text-[var(--text-muted)] sm:block">
                      <span className="block tnum">{simulator.estimatedMinutes} min</span>
                      <span className="block text-[var(--text-faint)]">{simulator.difficulty}</span>
                    </span>

                    <span className="flex items-center gap-2 pt-1 text-[var(--text-faint)] transition-colors duration-[120ms] group-hover:text-[var(--color-signal-300)]">
                      <span className="sr-only">Open {simulator.title}</span>
                      <ArrowRight aria-hidden size={16} strokeWidth={1.5} />
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>

        <aside className="lg:pt-1">
          <p className="font-[family-name:var(--font-mono)] text-[11px] text-[var(--text-faint)]">
            Suggested path
          </p>
          <ol className="mt-4 space-y-4 border-l border-[var(--line)] pl-5">
            {[
              ['S3', 'Start with storage: the cost of keeping data is where the trade-offs become obvious.', '/labs/s3'],
              ['Security groups', 'Then decide what is allowed to talk to what, before there is a network.', '/labs/security-groups'],
              ['VPC', 'Now place that traffic in subnets, routes and gateways.', '/labs/vpc'],
              ['IAM', 'Add the question of who is asking, not just where from.', '/labs/iam'],
              ['EC2 and load balancing', 'Finish with compute behind a health check that can fail.', '/labs/ec2'],
            ].map(([label, detail, href]) => (
              <li key={label}>
                <Link to={href} className="group block">
                  <span className="text-[13px] text-[var(--text-secondary)] transition-colors duration-[120ms] group-hover:text-[var(--text-primary)]">
                    {label}
                  </span>
                  <span className="mt-1 block text-[12px] leading-relaxed text-[var(--text-faint)]">
                    {detail}
                  </span>
                </Link>
              </li>
            ))}
          </ol>

          <Link
            to="/library"
            className="mt-8 flex items-start gap-3 rounded-[var(--radius-lg)] border border-[var(--line)] p-4 transition-colors duration-[120ms] hover:bg-[var(--surface-raised)]"
          >
            <BookOpen aria-hidden size={16} strokeWidth={1.5} className="mt-0.5 text-[var(--text-faint)]" />
            <span>
              <span className="block text-[13px] text-[var(--text-primary)]">Service library</span>
              <span className="mt-1 block text-[12px] leading-relaxed text-[var(--text-muted)]">
                Read the concept first. Every simulator links back to its service entry.
              </span>
            </span>
          </Link>
        </aside>
      </div>
    </div>
  );
}
