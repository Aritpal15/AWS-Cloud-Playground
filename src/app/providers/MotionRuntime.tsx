/**
 * The motion runtime: GSAP, ScrollTrigger and Lenis, mounted on the one route
 * that scrolls.
 *
 * It is a separate chunk on purpose. `@motion/useSmoothScroll` imports Lenis and
 * the registered GSAP build, which together are ~53 kB compressed, and every
 * screen paid for them because the provider wrapped the whole application. Only
 * the Explore journey animates (docs/DESIGN.md §Motion: "Lenis smooths the
 * Explore journey only"), so `AppProviders` mounts this component on `/` and
 * nowhere else — the other eight routes never fetch the chunk.
 *
 * It renders nothing. Its whole job is the two hooks.
 */
import { useLocation } from 'react-router-dom';
import { useScrollRefresh, useSmoothScroll } from '@motion/useSmoothScroll';
import { useWorkspace } from '@modules/workspace/store';

export default function MotionRuntime(): null {
  const { pathname } = useLocation();
  const motionPreference = useWorkspace((state) => state.preferences.motion);

  useSmoothScroll({ enabled: motionPreference !== 'reduced', lerp: 0.1 });
  useScrollRefresh(pathname);

  return null;
}
