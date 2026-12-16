/// <reference types="vite/client" />

/**
 * Deployment-time configuration. Every value is optional: the application runs
 * with an empty environment, which is what keeps it usable as a static site
 * with no secrets.
 */
interface ImportMetaEnv {
  /** Public URL of the deployment, used for canonical links and Open Graph. */
  readonly VITE_APP_URL?: string;
  /** Optional CloudFront distribution domain, shown in the deployment notes. */
  readonly VITE_CDN_DOMAIN?: string;
  /** Optional region hint for the simulated console context. */
  readonly VITE_DEFAULT_REGION?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
