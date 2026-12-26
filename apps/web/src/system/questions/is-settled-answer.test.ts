import { expect, test } from 'bun:test';
import { isSettledAnswer } from './is-settled-answer.ts';
import type { AnswerResult } from './types.ts';

test.each<[string, AnswerResult, boolean]>([
  [
    'an answer that ran',
    { kind: 'answered', result: { kind: 'done', actionID: 'action-1', value: null } },
    true,
  ],
  ['a stale one', { kind: 'stale', current: { sentence: 'Water', fields: [] } }, false],
  [
    'a stop before it began',
    { kind: 'not-run', result: { kind: 'stopped', hasBegun: false } },
    false,
  ],
  ['a stop partway', { kind: 'not-run', result: { kind: 'stopped', hasBegun: true } }, true],
])('it says whether %s closed the card', (_name, answer, expected) => {
  expect(isSettledAnswer(answer)).toBe(expected);
});
