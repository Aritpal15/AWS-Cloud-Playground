import { Suspense, lazy, useEffect, type ReactNode } from 'react';
import { Route, Routes, useLocation } from 'react-router-dom';
import { RootLayout } from './layouts/RootLayout';
import { AppProviders } from './providers/AppProviders';
import { RouteError } from './RouteError';
import { NotFoundPage } from './NotFoundPage';
import {
  ExploreRouteSkeleton,
  LabRouteSkeleton,
  LabsIndexRouteSkeleton,
  LegalRouteSkeleton,
  LibraryRouteSkeleton,
  ScenarioRunRouteSkeleton,
  ScenariosRouteSkeleton,
  ServiceDetailRouteSkeleton,
  WorkspaceRouteSkeleton,
} from './RouteSkeletons';
import { useRouteMeta } from './seo/useRouteMeta';

/* Route-level code splitting keeps the first paint to the shell plus Explore. */
const ExplorePage = lazy(() => import('@modules/explore/ExplorePage'));
const LabsIndexPage = lazy(() => import('@modules/labs/LabsIndexPage'));
const LabWorkspacePage = lazy(() => import('@modules/labs/LabWorkspacePage'));
const LibraryPage = lazy(() => import('@modules/services/LibraryPage'));
const ServiceDetailPage = lazy(() => import('@modules/services/ServiceDetailPage'));
const ScenariosPage = lazy(() => import('@modules/scenarios/ScenariosPage'));
const ScenarioRunPage = lazy(() => import('@modules/scenarios/ScenarioRunPage'));
const WorkspacePage = lazy(() => import('@modules/workspace/WorkspacePage'));
const PrivacyPage = lazy(() => import('@modules/legal/PrivacyPage'));
const TermsPage = lazy(() => import('@modules/legal/TermsPage'));

/**
 * One route element behind its own boundary.
 *
 * Every route is a lazy chunk, so the fallback is the first thing a visitor sees
 * on a cold deep link. Each one is page-shaped (see `./RouteSkeletons`) rather
 * than the generic shell, which is what keeps the viewport from jumping when the
 * chunk lands.
 */
function lazyRoute(element: ReactNode, fallback: ReactNode): React.JSX.Element {
  return <Suspense fallback={fallback}>{element}</Suspense>;
}

/** Restores scroll position and announces the new route to screen readers. */
function RouteAnnouncer(): null {
  const { pathname } = useLocation();
  useEffect(() => {
    const region = document.getElementById('acp-route-announcer');
    if (region) region.textContent = document.title;
  }, [pathname]);
  return null;
}

export function App(): React.JSX.Element {
  useRouteMeta();

  return (
    <AppProviders>
      <RouteAnnouncer />
      <RootLayout>
        <RouteError>
          <Routes>
            <Route path="/" element={lazyRoute(<ExplorePage />, <ExploreRouteSkeleton />)} />
            <Route path="/labs" element={lazyRoute(<LabsIndexPage />, <LabsIndexRouteSkeleton />)} />
            <Route
              path="/labs/:simulatorId"
              element={lazyRoute(<LabWorkspacePage />, <LabRouteSkeleton />)}
            />
            <Route path="/library" element={lazyRoute(<LibraryPage />, <LibraryRouteSkeleton />)} />
            <Route
              path="/library/:serviceId"
              element={lazyRoute(<ServiceDetailPage />, <ServiceDetailRouteSkeleton />)}
            />
            <Route path="/scenarios" element={lazyRoute(<ScenariosPage />, <ScenariosRouteSkeleton />)} />
            <Route
              path="/scenarios/:scenarioId"
              element={lazyRoute(<ScenarioRunPage />, <ScenarioRunRouteSkeleton />)}
            />
            <Route path="/workspace" element={lazyRoute(<WorkspacePage />, <WorkspaceRouteSkeleton />)} />
            <Route path="/privacy" element={lazyRoute(<PrivacyPage />, <LegalRouteSkeleton />)} />
            <Route path="/terms" element={lazyRoute(<TermsPage />, <LegalRouteSkeleton />)} />
            <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </RouteError>
      </RootLayout>
    </AppProviders>
  );
}
