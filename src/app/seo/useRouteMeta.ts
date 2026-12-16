import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { applyRouteMeta } from './meta';

/**
 * Applies the shell's route metadata on every navigation.
 *
 * Mounted once, next to the router, so even a route that never renders content
 * (a not-found path, a failed chunk) still gets a correct title.
 */
export function useRouteMeta(): void {
  const { pathname } = useLocation();

  useEffect(() => {
    applyRouteMeta(pathname);
    // A client-side navigation must start at the top of the new page; nothing
    // else resets the scroll position in a single-page application.
    window.scrollTo(0, 0);
  }, [pathname]);
}
