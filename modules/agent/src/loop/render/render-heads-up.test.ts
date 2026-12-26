import { expect, test } from 'bun:test';
import { renderHeadsUp } from './render-heads-up.ts';

test.each([
  {
    tokensLeft: 12_400,
    text: 'nixie will replace this conversation with a summary in about 12k tokens. Save anything worth keeping now.',
  },
  {
    tokensLeft: 640,
    text: 'nixie will replace this conversation with a summary in about 640 tokens. Save anything worth keeping now.',
  },
])('it says compaction is $tokensLeft tokens away', (row) => {
  expect(renderHeadsUp(row.tokensLeft)).toBe(row.text);
});
