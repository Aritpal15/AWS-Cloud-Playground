/**
 * Route navigation model.
 *
 * One list drives the top bar, the altitude rail, the mobile sheet and the
 * workspace breadcrumbs, so navigation can never drift between surfaces.
 */
import { NAV_SECTIONS, type NavSectionId } from '@lib/constants';

export interface NavItem {
  readonly id: NavSectionId;
  readonly label: string;
  readonly path: string;
  /** Shown in the mobile sheet under the label. */
  readonly description: string;
}

export const NAV_ITEMS: readonly NavItem[] = [
  {
    id: NAV_SECTIONS[0].id,
    label: NAV_SECTIONS[0].label,
    path: NAV_SECTIONS[0].path,
    description: 'The cloud as a place. What this studio is for and how to move through it.',
  },
  {
    id: NAV_SECTIONS[1].id,
    label: NAV_SECTIONS[1].label,
    path: NAV_SECTIONS[1].path,
    description: 'Six working simulators: S3, EC2, VPC, IAM, load balancing and security groups.',
  },
  {
    id: NAV_SECTIONS[2].id,
    label: NAV_SECTIONS[2].label,
    path: NAV_SECTIONS[2].path,
    description: 'What each AWS service does, when to reach for it and when not to.',
  },
  {
    id: NAV_SECTIONS[3].id,
    label: NAV_SECTIONS[3].label,
    path: NAV_SECTIONS[3].path,
    description: 'Real incidents to diagnose against the simulators, with scoring and explanations.',
  },
  {
    id: NAV_SECTIONS[4].id,
    label: NAV_SECTIONS[4].label,
    path: NAV_SECTIONS[4].path,
    description: 'Saved configurations, bookmarks, completed scenarios and your progress.',
  },
] as const;

/** Which nav section a pathname belongs to. `null` for in-page anchors. */
export function sectionFromPath(pathname: string): NavSectionId | null {
  if (pathname === '/') return 'explore';
  if (pathname.startsWith('/labs')) return 'labs';
  if (pathname.startsWith('/library')) return 'library';
  if (pathname.startsWith('/scenarios')) return 'scenarios';
  if (pathname.startsWith('/workspace')) return 'workspace';
  return null;
}
