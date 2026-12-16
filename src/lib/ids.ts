/**
 * Identifier helpers.
 *
 * Simulator state is persisted and compared in tests, so ids must be stable and
 * collision-resistant without depending on the render cycle.
 */

/** RFC-4122 id with a deterministic fallback for insecure contexts. */
export function createId(prefix?: string): string {
  const cryptoObj = globalThis.crypto;
  const raw =
    cryptoObj && typeof cryptoObj.randomUUID === 'function'
      ? cryptoObj.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return prefix ? `${prefix}-${raw}` : raw;
}

/**
 * Deterministic id for authored content (scenarios, services, checklist items).
 * Stable across reloads so bookmarks and progress survive.
 */
export function contentId(namespace: string, value: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `${namespace}-${(hash >>> 0).toString(36)}`;
}

export function slugify(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 64);
}

const SAFE_NAME = /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/;

/**
 * S3 bucket-name rules: 3–63 characters, lowercase letters, digits, dots and
 * hyphens, must start and end with a letter or digit, no `..`, no IP address.
 * The simulator surfaces the exact failing rule, so this returns a reason.
 */
export function validateBucketName(name: string): { ok: true } | { ok: false; reason: string } {
  if (name.length < 3 || name.length > 63) {
    return { ok: false, reason: 'Bucket names must be between 3 and 63 characters' };
  }
  // Checked before the character rule: "media..origin" would otherwise be
  // reported as a character problem, which sends the learner the wrong way.
  if (name.includes('..')) return { ok: false, reason: 'Bucket names cannot contain two dots in a row' };
  if (!SAFE_NAME.test(name)) {
    return {
      ok: false,
      reason: 'Use lowercase letters, digits, dots and hyphens, starting and ending with a letter or digit',
    };
  }
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(name)) {
    return { ok: false, reason: 'Bucket names cannot be formatted as an IP address' };
  }
  if (name.startsWith('xn--') || name.endsWith('-s3alias')) {
    return { ok: false, reason: 'This reserved prefix or suffix cannot be used' };
  }
  return { ok: true };
}

/** EC2 instance / resource names: letters, digits, hyphens, 1–64 characters. */
export function validateResourceName(name: string): { ok: true } | { ok: false; reason: string } {
  if (name.trim().length === 0) return { ok: false, reason: 'A name is required' };
  if (name.length > 64) return { ok: false, reason: 'Names must be 64 characters or fewer' };
  if (!/^[A-Za-z0-9][A-Za-z0-9 _.:/-]*$/.test(name)) {
    return { ok: false, reason: 'Use letters, digits, spaces, hyphens, dots and slashes' };
  }
  return { ok: true };
}
