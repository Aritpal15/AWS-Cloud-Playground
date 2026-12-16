/**
 * IAM pattern matching.
 *
 * Public API:
 *  - `wildcardMatch(pattern, value, options?)` — `*` = any run of characters,
 *    `?` = exactly one character (the real IAM semantics; `?` is not a shell
 *    glob star and does not mean "zero or one")
 *  - `actionMatches(pattern, action)`          — case-insensitive wildcard match
 *  - `actionListMatches(patterns, action)`     — OR over a statement's Action list
 *  - `arnMatches(pattern, arn)`                — case-sensitive wildcard match
 *  - `arnSegments(arn)`                        — `arn:aws:s3:::bucket` → 6 segments
 *  - `arnMatchesSegments(pattern, arn)`        — segment-by-segment matching, so a
 *    wildcard cannot jump across partitions or services
 *  - `resourceMatches(patterns, resource)`     — case-sensitive OR over Resource
 *  - `anyWildcardMatch(patterns, value, options?)`
 *
 * Compiling a pattern to a RegExp is memoised: policy evaluation reuses the same
 * few patterns across every statement and rule, and the cache is capped so a
 * hostile document cannot grow it without bound.
 */

const CACHE_LIMIT = 512;
const regexCache = new Map<string, RegExp>();

const SPECIAL_CHARACTERS = new Set([
  '\\',
  '^',
  '$',
  '.',
  '*',
  '+',
  '?',
  '(',
  ')',
  '[',
  ']',
  '{',
  '}',
  '|',
  '/',
]);

function escapeCharacter(character: string): string {
  // Only the ECMAScript "syntax characters" may be backslash-escaped in unicode
  // mode; escaping anything else (e.g. `-`) throws at RegExp construction.
  return SPECIAL_CHARACTERS.has(character) ? `\\${character}` : character;
}

function compile(pattern: string, caseInsensitive: boolean): RegExp {
  const cacheKey = `${caseInsensitive ? 'i' : 's'}:${pattern}`;
  const cached = regexCache.get(cacheKey);
  if (cached) return cached;

  let source = '';
  for (const character of pattern) {
    if (character === '*') source += '[\\s\\S]*';
    else if (character === '?') source += '[\\s\\S]';
    else source += escapeCharacter(character);
  }

  const regex = new RegExp(`^${source}$`, caseInsensitive ? 'iu' : 'u');
  if (regexCache.size >= CACHE_LIMIT) regexCache.clear();
  regexCache.set(cacheKey, regex);
  return regex;
}

export interface WildcardOptions {
  /** Match regardless of letter case. IAM actions are case-insensitive; ARNs are not. */
  readonly caseInsensitive?: boolean;
}

/** `*` matches any run of characters (including none); `?` matches exactly one. */
export function wildcardMatch(
  pattern: string,
  value: string,
  options: WildcardOptions = {},
): boolean {
  if (pattern === '*') return true;
  if (pattern.length === 0) return value.length === 0;
  return compile(pattern, options.caseInsensitive === true).test(value);
}

/** OR over a pattern list. An empty list matches nothing. */
export function anyWildcardMatch(
  patterns: readonly string[],
  value: string,
  options: WildcardOptions = {},
): boolean {
  return patterns.some((pattern) => wildcardMatch(pattern, value, options));
}

/** IAM action names are case-insensitive: `s3:GetObject` and `s3:getobject` are the same. */
export function actionMatches(pattern: string, action: string): boolean {
  return wildcardMatch(pattern, action, { caseInsensitive: true });
}

export function actionListMatches(patterns: readonly string[], action: string): boolean {
  return patterns.some((pattern) => actionMatches(pattern, action));
}

/** ARN matching is case-sensitive, like the ARNs themselves. */
export function arnMatches(pattern: string, arn: string): boolean {
  return wildcardMatch(pattern, arn);
}

/** Splits an ARN on `:`, keeping the resource part (which may contain colons) intact. */
export function arnSegments(arn: string): readonly string[] {
  const parts: string[] = [];
  let cursor = 0;
  for (let index = 0; index < 6 && cursor <= arn.length; index += 1) {
    const next = arn.indexOf(':', cursor);
    if (next === -1 || index === 5) {
      parts.push(arn.slice(cursor));
      break;
    }
    parts.push(arn.slice(cursor, next));
    cursor = next + 1;
  }
  return parts;
}

/**
 * Segment-by-segment ARN matching. The pattern must have the same number of
 * segments as the ARN, and each segment is matched as a wildcard, so
 * `arn:aws:iam::*:role/*` cannot match an ARN in the `aws-cn` partition.
 */
export function arnMatchesSegments(pattern: string, arn: string): boolean {
  const patternSegments = arnSegments(pattern);
  const arnParts = arnSegments(arn);
  if (patternSegments.length !== arnParts.length) return false;
  return patternSegments.every((segment, index) => {
    const candidate = arnParts[index] ?? '';
    return wildcardMatch(segment, candidate);
  });
}

/**
 * Resource matching: case-sensitive, OR over the statement's Resource list.
 * `*` matches any resource, which is why a `Resource: "*"` statement is the
 * broadest grant a policy can make.
 */
export function resourceMatches(patterns: readonly string[], resource: string): boolean {
  return patterns.some((pattern) => wildcardMatch(pattern, resource));
}
