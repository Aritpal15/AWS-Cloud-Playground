import { useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { APP, SAFETY_NOTICE, SIMULATED_ACCOUNT, AWS_REGIONS } from '@lib/constants';
import { useWorkspace } from '@modules/workspace/store';
import { AltitudeStrip, PageAtmosphere, useScrollReveal } from '@components/atmosphere';
import { Wordmark } from '@components/brand';
import { TopBar } from '../navigation/TopBar';
import { AltitudeRail } from '../navigation/AltitudeRail';

interface RootLayoutProps {
  readonly children: React.ReactNode;
}

function SiteFooter(): React.JSX.Element {
  const region = useWorkspace((state) => state.preferences.region);
  const altitude = AWS_REGIONS.find((item) => item.code === region)?.altitude ?? 0;

  return (
    <footer className="relative z-[1] mt-24 border-t border-[var(--line)]">
      {/* Signature detail: the altitude strip marks the end of a world. */}
      <div className="mx-auto max-w-[var(--shell-max)] px-[var(--shell-gutter)]">
        <AltitudeStrip
          region={region}
          altitude={altitude}
          qnh={1013}
          tail={`account ${SIMULATED_ACCOUNT.id} · v${APP.version}`}
          className="border-b border-[var(--line-quiet)]"
        />

        <div className="grid gap-8 py-10 md:grid-cols-[1.4fr_1fr_1fr]">
          <div>
            <Wordmark size="md" />
            <p className="mt-2 max-w-[46ch] text-[13px] leading-relaxed text-[var(--text-muted)]">
              {SAFETY_NOTICE}
            </p>
          </div>

          <nav aria-label="Product">
            <p className="text-[11px] text-[var(--text-faint)]">Product</p>
            <ul className="mt-3 space-y-2 text-[13px]">
              <li>
                <Link to="/labs" className="text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
                  Cloud Labs
                </Link>
              </li>
              <li>
                <Link to="/library" className="text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
                  Service Library
                </Link>
              </li>
              <li>
                <Link to="/scenarios" className="text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
                  Scenarios
                </Link>
              </li>
              <li>
                <Link to="/workspace" className="text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
                  My Workspace
                </Link>
              </li>
            </ul>
          </nav>

          <div>
            <p className="text-[11px] text-[var(--text-faint)]">Project</p>
            <ul className="mt-3 space-y-2 text-[13px]">
              <li>
                <a
                  href={APP.repositoryUrl}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  Source on GitHub
                </a>
              </li>
              <li>
                <a
                  href="https://docs.aws.amazon.com/"
                  target="_blank"
                  rel="noreferrer noopener"
                  className="text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  AWS documentation
                </a>
              </li>
              <li className="text-[var(--text-faint)]">Licensed {APP.license}</li>
            </ul>

            <p className="mt-6 text-[11px] text-[var(--text-faint)]">Legal</p>
            <ul className="mt-3 space-y-2 text-[13px]">
              <li>
                <Link to="/privacy" className="text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
                  Privacy policy
                </Link>
              </li>
              <li>
                <Link to="/terms" className="text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
                  Terms and conditions
                </Link>
              </li>
              <li className="text-[var(--text-faint)]">
                This site sets no cookies and runs no analytics
              </li>
            </ul>
          </div>
        </div>
      </div>
    </footer>
  );
}

export function RootLayout({ children }: RootLayoutProps): React.JSX.Element {
  const { pathname } = useLocation();
  const motionPreference = useWorkspace((state) => state.preferences.motion);
  // One observer for the whole shell: content enters once, as it is reached.
  const mainRef = useScrollReveal<HTMLElement>({
    routeKey: pathname,
    enabled: motionPreference !== 'reduced',
  });

  useEffect(() => {
    // The simulated account context is fixed for the session; make it explicit
    // for anyone inspecting the page.
    document.documentElement.dataset['simulation'] = 'true';
  }, []);

  return (
    <div className="relative min-h-dvh bg-[var(--surface-base)]">
      {/* The storm behind every route: sky, strata, grain. Fixed, inert, and the
          only thing that knows the world continues between pages. */}
      <PageAtmosphere parallax={motionPreference !== 'reduced'} />

      <a
        href="#main"
        className="sr-only-focusable fixed left-4 top-4 z-50 rounded-[var(--radius-md)] border border-[var(--line-strong)] bg-[var(--surface-panel)] px-3 py-2 text-[13px] text-[var(--text-primary)]"
      >
        Skip to content
      </a>

      <TopBar />

      {/* `relative z-1` puts the page above the fixed atmosphere: the sky is a
          backdrop, never a layer over the content. */}
      <main id="main" ref={mainRef} className="relative z-[1] pt-14">
        {children}
      </main>

      <AltitudeRail />
      <SiteFooter />
      {/* Two polite regions: route changes and simulator announcements. */}
      <div id="acp-route-announcer" aria-live="polite" aria-atomic="true" className="sr-only" />
      <div id="acp-live-polite" aria-live="polite" aria-atomic="true" className="sr-only" />
      <div id="acp-live-assertive" aria-live="assertive" aria-atomic="true" className="sr-only" />
    </div>
  );
}
