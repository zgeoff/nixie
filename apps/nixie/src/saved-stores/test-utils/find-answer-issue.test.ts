import { expect, test } from 'bun:test';
import { findAnswerIssue } from './find-answer-issue.ts';

test.each([
  { name: 'the same answer', saved: [{ bed: 'north' }], now: [{ bed: 'north' }], issue: null },
  { name: 'an added field', saved: { bed: 'north' }, now: { bed: 'north', cm: 4 }, issue: null },
  {
    name: 'a missing field',
    saved: { bed: 'north' },
    now: {},
    issue: 'answer.bed is missing, and was "north"',
  },
  {
    name: 'a changed value',
    saved: { beds: [{ cm: 4 }] },
    now: { beds: [{ cm: 5 }] },
    issue: 'answer.beds[0].cm is 5, and was 4',
  },
  {
    name: 'a null field that went',
    saved: { cm: null },
    now: {},
    issue: 'answer.cm is missing, and was null',
  },
  { name: 'an added item', saved: [1], now: [1, 2], issue: 'answer is [1,2], and was [1]' },
  { name: 'an object in place of a list', saved: [], now: {}, issue: 'answer is {}, and was []' },
])('it judges $name', (row) => {
  expect(findAnswerIssue(row.saved, row.now, 'answer')).toStrictEqual(row.issue);
});
