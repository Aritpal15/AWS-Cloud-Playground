/**
 * Centralised application configuration.
 *
 * Anything that a deployer might need to change lives here or in `.env`, never
 * scattered through components. `import.meta.env` values are typed in
 * `src/vite-env.d.ts` and are all optional: the app runs with an empty `.env`.
 */

export const APP = {
  name: 'AWS Cloud Playground',
  shortName: 'Cloud Playground',
  /** Used in the altitude strip and metadata. */
  tagline: 'Simulate the cloud before you ship it',
  description:
    'An interactive AWS simulation studio. Build buckets, instances, VPCs, IAM policies, load balancers and security groups, then read why they work or fail. No account, no credentials, no cost.',
  version: '1.0.0',
  repositoryUrl: 'https://github.com/your-org/aws-cloud-playground',
  license: 'MIT',
} as const;

/** Simulated AWS account context. Fictional, and clearly labelled as such. */
export const SIMULATED_ACCOUNT = {
  id: '123456789012',
  alias: 'playground-sandbox',
  defaultRegion: 'us-east-1',
  defaultAz: 'us-east-1a',
  availabilityZones: ['us-east-1a', 'us-east-1b', 'us-east-1c'] as const,
} as const;

export const AWS_REGIONS = [
  { code: 'us-east-1', label: 'N. Virginia', altitude: 1240 },
  { code: 'us-west-2', label: 'Oregon', altitude: 980 },
  { code: 'eu-west-1', label: 'Ireland', altitude: 460 },
  { code: 'eu-central-1', label: 'Frankfurt', altitude: 720 },
  { code: 'ap-south-1', label: 'Mumbai', altitude: 1540 },
  { code: 'ap-southeast-2', label: 'Sydney', altitude: 340 },
] as const;

export type RegionCode = (typeof AWS_REGIONS)[number]['code'];

export const NAV_SECTIONS = [
  { id: 'explore', label: 'Explore', path: '/' },
  { id: 'labs', label: 'Cloud Labs', path: '/labs' },
  { id: 'library', label: 'Service Library', path: '/library' },
  { id: 'scenarios', label: 'Scenarios', path: '/scenarios' },
  { id: 'workspace', label: 'My Workspace', path: '/workspace' },
] as const;

export type NavSectionId = (typeof NAV_SECTIONS)[number]['id'];

/** Storage keys. Additive only — bumping a key orphans a user's saved work. */
export const STORAGE_KEYS = {
  preferences: 'preferences',
  progress: 'progress',
  bookmarks: 'bookmarks',
  savedSimulationIndex: 'saved-simulations',
  savedSimulation: (id: string) => `simulation:${id}`,
  scenarioAttempt: (scenarioId: string) => `scenario:${scenarioId}`,
  onboardingSeen: 'onboarding-seen',
} as const;

export const SAFETY_NOTICE =
  'This is an educational simulation. No AWS resources are created, no credentials are used and nothing is charged.';
