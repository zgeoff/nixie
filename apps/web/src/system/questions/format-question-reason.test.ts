import { expect, test } from 'bun:test';
import { formatQuestionReason } from './format-question-reason.ts';

test.each([
  ['watering waits for the owner', 'watering waits for the owner'],
  ['', 'A rule asks you first'],
])('it gives the reason of a rule that said %p', (text, expected) => {
  expect(
    formatQuestionReason({ kind: 'ruling', reason: { text, credits: [] }, sendID: null }),
  ).toBe(expected);
});

test.each([
  [1, 'Whether this went through is unknown after 1 try. Check before you send it again'],
  [3, 'Whether this went through is unknown after 3 tries. Check before you send it again'],
])('it says a send is unknown, never sent, after %p tries', (attempts, expected) => {
  expect(formatQuestionReason({ kind: 'unknown-send', sendID: 'send-1', attempts })).toBe(expected);
});
