import { expect, test } from 'bun:test';
import { pageIDSchema } from '../pages/page-id-schema.ts';
import { describeFetchRefusal } from './describe-fetch-refusal.ts';

test.each([
  [
    { kind: 'failed', reason: 'https://tides.test/spring answered 500' },
    'https://tides.test/spring answered 500.',
  ],
  [
    { kind: 'failed', reason: 'the page redirected more than 5 times' },
    'The page redirected more than 5 times.',
  ],
  [{ kind: 'refused', reason: 'a rule says no.' }, 'A rule says no.'],
  [
    { kind: 'no-part', pageID: pageIDSchema.parse('page-1'), parts: 1 },
    'The page has 1 part, so it has no such part.',
  ],
  [
    { kind: 'no-match', pageID: pageIDSchema.parse('page-1'), parts: 3 },
    "Nothing in the page's 3 parts matches.",
  ],
  [
    { kind: 'no-match', pageID: pageIDSchema.parse('page-1'), parts: 1 },
    'Nothing in the page matches.',
  ],
  [
    { kind: 'paused', host: 'tides.test', untilMs: 60_000 },
    'tides.test asked to be left alone for a while. Fetch it again later.',
  ],
] as const)('it words the refusal %p', (refusal, sentence) => {
  expect(describeFetchRefusal(refusal)).toBe(sentence);
});
