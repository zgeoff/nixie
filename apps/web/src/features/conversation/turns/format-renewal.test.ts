import { expect, test } from 'bun:test';
import { formatRenewal } from './format-renewal.ts';

test.each([
  ['forget', ', after a forget'],
  ['model', ', as its model changed'],
  ['compaction-failed', ', because the assistant could not summarize the conversation'],
  ['output-cap', ', because the model reached its output limit before replying'],
  ['something-newer', ''],
])('it says why the context was built again for %s', (reason, expected) => {
  expect(formatRenewal(reason)).toBe(
    `The assistant’s context was built again from the recent messages${expected}`,
  );
});
