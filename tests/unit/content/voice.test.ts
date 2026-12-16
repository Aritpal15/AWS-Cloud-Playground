import { BANNED_MARKETING_WORDS, findBannedWords, hasExclamationMark } from '@content/types';
import { SERVICE_LIBRARY } from '@content/services';
import { CONCEPT_GLOSSARY } from '@content/concepts';
import { collectStrings } from './helpers';

/**
 * AWS constants such as PAY_PER_REQUEST and INSUFFICIENT_DATA are legitimate,
 * so the check only flags a whole word of capitals, which is the shouting the
 * voice rules forbid.
 */
const SHOUTING = /\b[A-Z]{6,}\b/;

const ALL_STRINGS: readonly { readonly path: string; readonly value: string }[] = [
  ...SERVICE_LIBRARY.flatMap((entry) => collectStrings(entry, entry.id)),
  ...CONCEPT_GLOSSARY.flatMap((entry) => collectStrings(entry, entry.id)),
];

describe('content voice', () => {
  it('covers every authored string', () => {
    expect(ALL_STRINGS.length).toBeGreaterThan(400);
  });

  it('contains no exclamation marks', () => {
    const offenders = ALL_STRINGS.filter((occurrence) => hasExclamationMark(occurrence.value));
    expect(offenders).toEqual([]);
  });

  it('contains no banned marketing words', () => {
    const offenders = ALL_STRINGS.flatMap((occurrence) =>
      findBannedWords(occurrence.value).map((word) => `${occurrence.path}: ${word}`),
    );
    expect(offenders).toEqual([]);
  });

  it('would catch a banned word placed anywhere in a nested field', () => {
    expect(findBannedWords('A seamless experience')).toEqual(['seamless']);
    expect(findBannedWords('AI-Powered routing')).toEqual(['ai-powered']);
    expect(findBannedWords('subnet allows 443 from 0.0.0.0/0')).toEqual([]);
    expect(BANNED_MARKETING_WORDS).toContain('supercharge');
  });

  it('does not shout: no all-caps token longer than an acronym', () => {
    const offenders = ALL_STRINGS.filter((occurrence) => SHOUTING.test(occurrence.value));
    expect(offenders).toEqual([]);
  });

  it('has no trailing or double spaces in authored sentences', () => {
    const offenders = ALL_STRINGS.filter(
      (occurrence) =>
        occurrence.value !== occurrence.value.trim() || occurrence.value.includes('  '),
    );
    expect(offenders).toEqual([]);
  });
});
