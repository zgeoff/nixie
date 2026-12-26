import { expect, test } from 'bun:test';
import { mandateNews } from './mandate-news.ts';

test.each([
  [
    { event: 'started', title: 'Evening notes' },
    'Mandate man_4k2 started: Evening notes, until 2031-03-04 00:00.',
  ],
  [{ event: 'started', title: null }, 'Mandate man_4k2 started, until 2031-03-04 00:00.'],
  [{ event: 'ended', title: 'Evening notes' }, 'Mandate man_4k2 ended (ended): Evening notes.'],
  [{ event: 'expired', title: null }, 'Mandate man_4k2 ended (expired).'],
] as const)('it says %o in one line', (told, words) => {
  const value = mandateNews.value.parse({ mandate: 'man_4k2', expiresAtMs: 0, ...told });

  // A model reads the time in words.
  expect(mandateNews.formatWords?.({ ...value, expiresAtMs: '2031-03-04 00:00' })).toBe(words);
});
