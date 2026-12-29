import { expect, test } from 'bun:test';
import { formatLinkReason } from './format-link-reason.ts';

test.each([
  ['a reason', { reason: 'the frost dates' }, 'the frost dates'],
  ['no reason', { reason: null }, null],
  ['a damaged reason', { reason: null, isReasonDamaged: true }, "its reason can't be read"],
] as const)('it words %s', (_what, link, words) => {
  expect(formatLinkReason(link)).toBe(words);
});
