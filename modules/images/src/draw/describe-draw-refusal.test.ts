import { expect, test } from 'bun:test';
import { describeDrawRefusal } from './describe-draw-refusal.ts';

test.each([
  ['day', '2026-11-04', 'budget reached: images.draw-day. Resets at midnight.'],
  ['week', '2026-11-09', 'budget reached: images.draw-week. Resets on Monday.'],
  ['month', '2026-12-01', 'budget reached: images.draw-month. Resets on December 1.'],
  [
    'day',
    null,
    "nixie can't read the allowance of images.draw. The Spending page says what to do.",
  ],
] as const)('it says when a full %s that ends on %p starts again', (period, resetsOn, sentence) => {
  expect(describeDrawRefusal({ kind: 'no-room', period, resetsOn })).toBe(sentence);
});
