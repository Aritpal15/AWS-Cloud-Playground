/**
 * Document metadata for a single-page application.
 *
 * Two tiers, because a route's best title sometimes lives in data the shell must
 * not bundle:
 *  - tier 0: the shell applies a title and description for every route pattern;
 *  - tier 1: a page that has loaded its own data (a service entry, a scenario, a
 *    console) upgrades the title with the specific name.
 *
 * Writes are imperative rather than a React store because metadata is DOM, not
 * render output: there is nothing to re-render, and doing it here keeps the
 * ordering between a parent layout and its child page deterministic (a higher
 * priority always wins for the current path, in whichever order the effects run).
 */

export interface DocumentMeta {
  readonly title: string;
  readonly description: string;
}

const SITE = 'AWS Cloud Playground';
const DEFAULT_DESCRIPTION =
  'An interactive AWS simulation studio. Build buckets, instances, VPCs, IAM policies, load balancers and security groups, then read why they work or fail. No account, no credentials, no cost.';

/** Static titles per route pattern. Deliberately data-free. */
const STATIC_TITLES: readonly { readonly pattern: RegExp; readonly title: string; readonly description: string }[] = [
  {
    pattern: /^\/$/,
    title: `${SITE} — simulate the cloud before you ship it`,
    description: DEFAULT_DESCRIPTION,
  },
  {
    pattern: /^\/labs\/?$/,
    title: `Cloud Labs — six AWS consoles you cannot break · ${SITE}`,
    description:
      'Six functional AWS consoles: S3, EC2, VPC, security groups, IAM and load balancing. Every configuration change re-evaluates the design.',
  },
  {
    pattern: /^\/labs\/[^/]+\/?$/,
    title: `AWS simulation console · ${SITE}`,
    description:
      'Build and break a configuration in a real AWS simulation console, then read the trace that explains the result.',
  },
  {
    pattern: /^\/library\/?$/,
    title: `AWS service library — when to use what · ${SITE}`,
    description:
      'Eighteen AWS services explained plainly: what each does, when to use it and when not to, key concepts, cost drivers and interview answers.',
  },
  {
    pattern: /^\/library\/[^/]+\/?$/,
    title: `AWS service reference · ${SITE}`,
    description:
      'A plain, accurate reference entry for one AWS service, with a link to the simulator that teaches it.',
  },
  {
    pattern: /^\/scenarios\/?$/,
    title: `Scenario challenges — diagnose a broken AWS account · ${SITE}`,
    description:
      'Twelve authored incident scenarios across networking, identity, storage, availability and load balancing, scored against the checks that matter.',
  },
  {
    pattern: /^\/scenarios\/[^/]+\/?$/,
    title: `Scenario challenge · ${SITE}`,
    description:
      'A broken AWS configuration, an objective, and checks that explain what is still wrong.',
  },
  {
    pattern: /^\/workspace\/?$/,
    title: `My workspace — saved simulations and progress · ${SITE}`,
    description:
      'Saved simulator configurations, bookmarked services, completed scenarios and your learning progress. All of it stays in this browser.',
  },
  {
    pattern: /^\/privacy\/?$/,
    title: `Privacy policy · ${SITE}`,
    description:
      'What this studio stores, where it is stored, and what it deliberately does not collect. No cookies, no analytics, no accounts.',
  },
  {
    pattern: /^\/terms\/?$/,
    title: `Terms and conditions · ${SITE}`,
    description:
      'Acceptable use, the limits of an educational simulation, the MIT licence and the disclaimers that apply to this site.',
  },
];

const NOT_FOUND_META: DocumentMeta = {
  title: `Page not found · ${SITE}`,
  description: 'This address does not match a section, a simulator, a service or a scenario.',
};

interface ActiveWrite {
  readonly path: string;
  readonly priority: number;
}

let active: ActiveWrite | null = null;

function setTag(selector: string, attribute: 'name' | 'property', key: string, content: string): void {
  let tag = document.head.querySelector<HTMLMetaElement>(selector);
  if (!tag) {
    tag = document.createElement('meta');
    tag.setAttribute(attribute, key);
    document.head.appendChild(tag);
  }
  tag.setAttribute('content', content);
}

function setCanonical(url: string): void {
  let link = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!link) {
    link = document.createElement('link');
    link.rel = 'canonical';
    document.head.appendChild(link);
  }
  link.href = url;
}

/**
 * The origin canonical and sharing URLs are built from.
 *
 * `VITE_APP_URL` is the deployment-time answer and always wins: it is what lets a
 * build state its own public address without the app inventing one. When it is
 * not set — the normal case for a local preview or a fork — the origin the page
 * was actually served from is correct by definition. A trailing slash is
 * stripped so a configured `https://example.com/` does not produce `//labs`.
 */
function canonicalOrigin(): string {
  const configured = import.meta.env.VITE_APP_URL?.trim();
  if (configured) return configured.replace(/\/+$/, '');
  return window.location.origin;
}

/**
 * Apply a document title, description, canonical URL and the Open Graph and
 * Twitter equivalents.
 *
 * `priority` 0 is the shell's route default, 1 is page-level detail. A write is
 * ignored when the path has changed since (a stale effect from the previous
 * route must not win) or when a lower priority arrives after a higher one.
 */
export function applyDocumentMeta(meta: DocumentMeta, options: { path: string; priority: number }): void {
  if (typeof document === 'undefined') return;
  const { path, priority } = options;

  if (active && active.path === path && priority < active.priority) return;
  active = { path, priority };

  const origin = canonicalOrigin();
  const url = `${origin}${path}`;
  const image = `${origin}/og-image.png`;

  document.title = meta.title;
  setTag('meta[name="description"]', 'name', 'description', meta.description);
  setTag('meta[property="og:title"]', 'property', 'og:title', meta.title);
  setTag('meta[property="og:description"]', 'property', 'og:description', meta.description);
  setTag('meta[property="og:url"]', 'property', 'og:url', url);
  setTag('meta[property="og:image"]', 'property', 'og:image', image);
  setTag('meta[name="twitter:title"]', 'name', 'twitter:title', meta.title);
  setTag('meta[name="twitter:description"]', 'name', 'twitter:description', meta.description);
  setTag('meta[name="twitter:image"]', 'name', 'twitter:image', image);
  setCanonical(url);
}

/** The shell's default for a pathname. Always priority 0. */
export function applyRouteMeta(pathname: string): void {
  const match = STATIC_TITLES.find((entry) => entry.pattern.test(pathname));
  const meta = match ?? NOT_FOUND_META;
  applyDocumentMeta({ title: meta.title, description: meta.description }, { path: pathname, priority: 0 });
}

/** Called by a page once it knows the specific name of what it is showing. */
export function upgradeDocumentMeta(pathname: string, meta: Partial<DocumentMeta> & { title: string }): void {
  const match = STATIC_TITLES.find((entry) => entry.pattern.test(pathname));
  applyDocumentMeta(
    { title: meta.title, description: meta.description ?? match?.description ?? DEFAULT_DESCRIPTION },
    { path: pathname, priority: 1 },
  );
}

export { DEFAULT_DESCRIPTION, NOT_FOUND_META };
