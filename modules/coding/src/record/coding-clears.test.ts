import { expect, test } from 'bun:test';
import { CODING_KINDS } from '../constants.ts';
import { CODING_CLEARS } from './coding-clears.ts';

test('it refuses a receipt for your own message without a link to the words', () => {
  const receipt = { actionID: 'ask-to-review', threadID: null, wordsID: null };
  const parsed = CODING_CLEARS[CODING_KINDS.answerDue].safeParse(receipt);

  expect(parsed.success).toBe(false);
});
