import { expect, test } from 'bun:test';
import { renderHeadsUp } from './render-heads-up.ts';

test.each([
  {
    tokensLeft: 12_400,
    text: 'Compaction in about 12k tokens (at 80% of the window). Save anything worth keeping now.',
  },
  {
    tokensLeft: 640,
    text: 'Compaction in about 640 tokens (at 80% of the window). Save anything worth keeping now.',
  },
])('it says compaction is $tokensLeft tokens away', (row) => {
  expect(renderHeadsUp(row.tokensLeft, 0.8)).toBe(row.text);
});
